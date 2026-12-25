// Posting to YouTube and TikTok through Buffer, against a stand-in for Buffer.
import assert from 'node:assert/strict'
import { truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { nextPiece, POST_PIECE } from '../shared/metrics.ts'
import { fake, json, temp } from './helpers.ts'

const MB = 1024 * 1024
const TIKTOK = { id: 'c1', name: 'inthistown', displayName: 'In This Town', service: 'tiktok', isDisconnected: false, isLocked: false }
let channels: any[] = [], posts: any[] = [], offset = 0, size = 0, meta = '', location = '/uploads/u1', lose = false, lateAnswer = false, answer: 'ok' | 'refuse' | 'drop' | 'busy' | 'scope' = 'ok', remote: any = { status: 'sending', externalLink: null, error: null }, asList = false
const srv = await fake((req, body, res) => {
  assert.equal(req.headers.authorization, 'Bearer good-buffer-key')
  if (req.url === '/') {
    const { query, variables } = JSON.parse(body.toString())
    if (query.includes('organizations')) return json(res, { data: { account: { organizations: [{ id: 'o1' }] } } })
    if (query.includes('channels(')) { assert.deepEqual(variables, { input: { organizationId: 'o1' } }); return json(res, { data: { channels } }) }
    if (query.includes('createPost')) {
      posts.push(variables.input)
      if (answer === 'drop') return req.socket.destroy()
      if (answer === 'busy') { res.writeHead(429, { 'Retry-After': '120' }); return res.end() }
      if (answer === 'scope') return json(res, { error: 'insufficient_scope' }, 403)
      return json(res, { data: { createPost: answer === 'refuse' ? { message: 'Video is too long' } : { post: { id: 'p1' } } } })
    }
    assert.deepEqual(variables, { input: { id: 'p1' } })
    return json(res, { data: { post: asList ? [remote] : remote } })
  }
  assert.equal(req.headers['tus-resumable'], '1.0.0')
  if (req.method === 'POST') { offset = 0; size = Number(req.headers['upload-length']); meta = String(req.headers['upload-metadata']); res.writeHead(201, { Location: location }); return res.end() }
  if (req.method === 'HEAD') { res.writeHead(200, { 'Upload-Offset': String(offset) }); return res.end() }
  if (lose) { lose = false; return req.socket.destroy() }
  if (Number(req.headers['upload-offset']) !== offset) { res.writeHead(409); return res.end() }
  offset += body.length
  if (lateAnswer) { lateAnswer = false; return req.socket.destroy() }
  if (offset < size) { res.writeHead(204, { 'Upload-Offset': String(offset) }); return res.end() }
  json(res, { id: 'asset1', type: 'video', status: 'ready' })
})
after(() => srv.close())
const folder = temp()
Object.assign(process.env, { SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: folder, VOICE_FOLDER: temp(), YOUTUBE_API_KEY: '', TIKTOK_CLIENT_KEY: '', TIKTOK_CLIENT_SECRET: '', BUFFER_API_KEY: 'good-buffer-key', TEST_BUFFER_BASE: srv.base })
const { app } = await import('../server/app.ts')
const buffer = await import('../server/buffer.ts')
const req = (p: string, init: RequestInit = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310', ...init.headers as Record<string, string> } })
const post = (b: object) => req('/api/posts', { method: 'POST', body: JSON.stringify({ site: 'tiktok', name: 'clip.mp4', size: 5, text: 'Hi #roblox', ...b }) })
const put = (id: string, from: number, length: number) => req(`/api/posts/${id}?start=${from}`, { method: 'PUT', body: new Uint8Array(length) })
const get = async (p: string) => (await req(p)).json() as Promise<any>
const small = async (b = {}) => { const r = await (await post(b)).json() as any; return (await put(r.id, 0, 5)).json() as Promise<any> }

test('says what is missing before anything is sent', async () => {
  const none = await post({}); assert.equal(none.status, 409); assert.match(await none.text(), /no TikTok account/)
  channels = [{ ...TIKTOK, isDisconnected: true }, { ...TIKTOK, id: 'yt', service: 'youtube' }]
  assert.deepEqual((await get('/api/post-accounts?site=tiktok&fresh=1')).map((a: any) => [a.id, a.ready]), [['c1', false]])
  assert.match(await (await post({})).text(), /lost its connection/)
  channels = [TIKTOK, { ...TIKTOK, id: 'c2', displayName: 'Other' }]; await get('/api/post-accounts?site=tiktok&fresh=1')
  assert.match(await (await post({})).text(), /Choose the TikTok account: In This Town, Other/)
  channels = [TIKTOK]; await get('/api/post-accounts?site=tiktok&fresh=1')
  for (const bad of [{ name: 'a.txt' }, { size: 0 }, { size: 2e9 }, { text: 'x'.repeat(2201) }]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad).slice(0, 60))
  assert.equal((await post({ account: 'nope' })).status, 404)
  location = 'https://evil.example/uploads/u1'; assert.match(await (await post({})).text(), /unknown address/); location = '/uploads/u1'
  assert.equal(posts.length, 0); assert.equal((await get('/api/posts?site=tiktok')).length, 0)
})
test('a video goes up in pieces, is posted once, and shows its link', async () => {
  const total = 25 * MB
  let r = await (await post({ name: 'my clip.mov', size: total, text: ' Hi #roblox ' })).json() as any
  assert.equal(meta, `filename ${Buffer.from('my clip.mov').toString('base64')},organizationId ${Buffer.from('o1').toString('base64')}`)
  assert.equal((await put(r.id, 0, 3)).status, 400)
  lose = true; assert.equal((await put(r.id, 0, POST_PIECE)).status, 502)
  lateAnswer = true; assert.equal((await put(r.id, 0, POST_PIECE)).status, 502) // arrived, but the answer got lost
  while (r.status === 'uploading') { const [a, b] = nextPiece(r); r = await (await put(r.id, a, b - a)).json() }
  assert.equal(offset, total); assert.equal(r.status, 'publishing')
  assert.deepEqual(posts, [{ channelId: 'c1', text: 'Hi #roblox', schedulingType: 'automatic', mode: 'shareNow', needsApproval: false, assets: [{ video: { id: 'asset1' } }]}])
  await put(r.id, 2 * POST_PIECE, 5 * MB); assert.equal(posts.length, 1, 'a repeated last piece does not post again')
  assert.equal((await get(`/api/posts/${r.id}`)).status, 'publishing')
  remote = { status: 'sent', externalLink: 'https://www.tiktok.com/@t/video/1', error: null }; asList = true
  const done = await get(`/api/posts/${r.id}`)
  assert.equal(done.status, 'posted'); assert.equal(done.link, remote.externalLink); asList = false
  assert.doesNotMatch(JSON.stringify([done, await get('/api/status'), await get('/api/export')]), /good-buffer-key/)
})
test('an unclear answer is never tried again, and a clear one is explained', async () => {
  for (const [a, says, n] of [['drop', /may or may not be posted/, 1], ['refuse', /Video is too long/, 1], ['busy', /2 minutes.*Nothing was posted/, 1], ['scope', /may not do that.*Nothing was posted/, 1]] as const) {
    answer = a; posts = []
    const r = await small()
    assert.equal(r.status, 'failed', a); assert.match(r.error, says)
    await put(r.id, 0, 5); await get(`/api/posts/${r.id}`); assert.equal(posts.length, n, a)
  }
  answer = 'ok'; remote = { status: 'error', externalLink: null, error: { message: 'Bad video' } }
  const r = await small(); assert.match((await get(`/api/posts/${r.id}`)).error, /TikTok did not take it: Bad video/)
})
test('YouTube gets its own details, a time, and no answer about AI', async () => {
  channels = [TIKTOK, { ...TIKTOK, id: 'y1', displayName: 'My Channel', service: 'youtube' }]
  assert.deepEqual((await get('/api/post-accounts?site=youtube&fresh=1')).map((a: any) => a.name), ['My Channel'])
  const youtube = { title: ' The Balloon ', categoryId: '24', privacy: 'public', madeForKids: false, short: true, notify: false }
  for (const bad of [{ youtube: undefined }, { youtube: { ...youtube, title: 'a<b' } }, { youtube: { ...youtube, madeForKids: undefined } }, { youtube: { ...youtube, short: undefined } }, { youtube, text: 'a<b' }, { youtube, text: 'é'.repeat(2501) }, { youtube, at: '2020-01-01T00:00:00Z' }, { youtube, at: 'soon' }]) assert.equal((await post({ site: 'youtube', ...bad })).status, 400, JSON.stringify(bad).slice(0, 90))
  posts = []; const metadata = { youtube: { title: 'The Balloon', categoryId: '24', privacy: 'public', madeForKids: false, notifySubscribers: false, type: 'short' } }
  assert.equal((await small({ site: 'youtube', youtube })).status, 'publishing')
  assert.deepEqual(posts, [{ channelId: 'y1', text: 'Hi #roblox', schedulingType: 'automatic', mode: 'shareNow', needsApproval: false, assets: [{ video: { id: 'asset1' } }], metadata }])
  const at = new Date(Date.now() + 86_400_000).toISOString(); posts = []
  const r = await small({ site: 'youtube', at, youtube: { ...youtube, short: false } })
  assert.equal(r.at, at); assert.equal(posts[0].mode, 'customScheduled'); assert.equal(posts[0].dueAt, at); assert.equal(posts[0].metadata.youtube.type, 'regularVideo')
  assert.ok((await get('/api/posts?site=youtube')).every((x: any) => x.site === 'youtube')); assert.ok((await get('/api/posts?site=tiktok')).every((x: any) => x.site === 'tiktok'))
})
test('a time that passes during the upload posts nothing', async (t) => {
  posts = []; const r = await (await post({ at: new Date(Date.now() + 600_000).toISOString() })).json() as any
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 700_000 })
  assert.match((await (await put(r.id, 0, 5)).json() as any).error, /time you picked passed/); assert.equal(posts.length, 0)
})
test('Claude can post only from the videos folder', async () => {
  writeFileSync(path.join(folder, 'a.mp4'), ''); truncateSync(path.join(folder, 'a.mp4'), 21 * MB)
  const about = { site: 'tiktok' as const, text: 'x' }; posts = []
  await assert.rejects(buffer.postFromFolder({ name: '../a.mp4', ...about }), /file name/)
  const { id } = await buffer.postFromFolder({ name: 'a.mp4', ...about })
  const now = () => buffer.listPosts('tiktok').find((x) => x.id === id)!
  for (let i = 0; i < 100 && now().status !== 'publishing'; i++) await new Promise((ok) => setTimeout(ok, 50))
  assert.equal(now().status, 'publishing'); assert.equal(offset, 21 * MB)
})
test('the old ways are gone, and deleting everything forgets posts', async () => {
  for (const p of ['/api/tiktok/drafts', '/api/uploads']) assert.equal((await req(p)).status, 404)
  await req('/api/wipe', { method: 'POST', body: '{}' }); assert.equal((await get('/api/posts?site=tiktok')).length, 0)
})
