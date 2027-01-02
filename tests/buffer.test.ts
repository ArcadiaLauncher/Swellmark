// Posting to TikTok through Buffer, against a stand-in for Buffer.
import assert from 'node:assert/strict'
import { truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { nextPiece, POST_PIECE } from '../shared/metrics.ts'
import { fake, json, temp } from './helpers.ts'

const MB = 1024 * 1024
const TIKTOK = { id: 'c1', name: 'inthistown', displayName: 'In This Town', service: 'tiktok', isDisconnected: false, isLocked: false }
let channels: any[] = [], posts: any[] = [], changes: any[] = [], missing = false, offset = 0, size = 0, meta = '', location = '/uploads/u1', lose = false, lateAnswer = false, answer: 'ok' | 'refuse' | 'drop' | 'busy' | 'scope' = 'ok', remote: any = { status: 'sending', externalLink: null, error: null }, asList = false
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
    if (missing) return json(res, { data: null, errors: [{ message: 'Post not found', extensions: { code: 'NOT_FOUND' } }] })
    const change = /deletePost|editPost/.exec(query)?.[0]
    if (change) {
      changes.push([change, variables.input])
      if (answer === 'refuse') return json(res, { data: { [change]: { message: 'Post is already being sent' } } })
      return json(res, { data: { [change]: change === 'deletePost' ? { id: 'p1' } : { post: { id: 'p1', dueAt: variables.input.dueAt } } } })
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
test('the list of posts finds out that a post went out', async () => {
  remote = { status: 'sending', externalLink: null, error: null }
  const r = await small(); assert.equal(r.status, 'publishing')
  remote = { status: 'sent', externalLink: 'https://www.tiktok.com/@x/video/1', error: null }
  const now = (await get('/api/posts?site=tiktok') as any).find((p: any) => p.id === r.id)
  assert.equal(now.status, 'posted'); assert.equal(now.link, 'https://www.tiktok.com/@x/video/1')
  remote = { status: 'sending', externalLink: null, error: null }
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
test('a TikTok can wait for its time, and YouTube never goes through Buffer', async () => {
  const at = new Date(Date.now() + 86_400_000).toISOString(); posts = []
  const r = await small({ at }); assert.equal(r.at, at); assert.equal(posts[0].mode, 'customScheduled'); assert.equal(posts[0].dueAt, at)
  channels = [TIKTOK, { ...TIKTOK, id: 'y1', service: 'youtube' }]
  assert.deepEqual((await get('/api/post-accounts?site=tiktok&fresh=1')).map((a: any) => a.id), ['c1'])
  posts = []; const y = await post({ site: 'youtube', youtube: { title: 'x', privacy: 'public', madeForKids: false } })
  assert.equal(y.status, 401); assert.equal(posts.length, 0)
  assert.ok((await get('/api/posts?site=tiktok')).every((x: any) => x.site === 'tiktok'))
})
const later = (ms: number) => new Date(Date.now() + ms).toISOString()
const change = async (id: string, what: string, b: object = {}) => { const r = await req(`/api/posts/${id}/${what}`, { method: 'POST', body: JSON.stringify(b) }); return { code: r.status, ...await r.json() as any } }
test('a waiting TikTok can be moved, and cancelled so it never goes out', async () => {
  const r = await small({ at: later(864e5) }), to = later(2 * 864e5); changes = []
  for (const at of [later(60_000), 'tomorrow', undefined]) assert.equal((await change(r.id, 'move', { at })).code, 400)
  assert.equal(changes.length, 0)
  assert.equal((await change(r.id, 'move', { at: to })).at, to)
  assert.deepEqual(changes, [['editPost', { id: 'p1', mode: 'customScheduled', dueAt: to }]]) // the video and caption are left out, so Buffer keeps them
  answer = 'refuse'
  for (const [what, says] of [['move', /did not change the time.*already being sent/], ['cancel', /still goes out.*already being sent/]] as const) { const no = await change(r.id, what, { at: to }); assert.equal(no.code, 502); assert.match(no.error.message, says) }
  answer = 'ok'; assert.equal((await get(`/api/posts?site=tiktok`))[0].status, 'publishing')
  assert.equal((await change(r.id, 'cancel')).status, 'cancelled'); assert.deepEqual(changes.at(-1), ['deletePost', { id: 'p1' }])
  for (const what of ['cancel', 'move']) assert.equal((await change(r.id, what, { at: to })).code, 409)
  assert.equal((await get('/api/posts?site=tiktok'))[0].status, 'cancelled')
  const now = await small(); assert.match((await change(now.id, 'cancel')).error.message, /too late/)
  const lost = await small({ at: later(864e5) }); missing = true; assert.equal((await change(lost.id, 'cancel')).status, 'cancelled'); missing = false // an earlier try got through
})
test('only a video that is really on TikTok is called posted', async () => {
  remote = { status: 'sent', schedulingType: 'notification', dueAt: null, externalLink: null, error: null }
  const r = await small(), x = await get(`/api/posts/${r.id}`); assert.equal(x.status, 'failed'); assert.match(x.error, /reminder.*not on your TikTok/)
})
test('notices what was changed in Buffer itself', async () => {
  const at = later(864e5), moved = later(3 * 864e5), a = await small({ at }), b = await small({ at }), c = await small()
  remote = { status: 'scheduled', schedulingType: 'automatic', dueAt: moved, externalLink: null, error: null }
  assert.equal((await get(`/api/posts/${a.id}`)).at, moved)
  missing = true
  const x = await get(`/api/posts/${b.id}`); assert.equal(x.status, 'cancelled'); assert.match(x.error, /deleted in Buffer/)
  const y = await get(`/api/posts/${c.id}`); assert.equal(y.status, 'failed'); assert.match(y.error, /cannot see whether it went out/)
  missing = false
})
test('a TikTok refused as spam can be marked as posted by hand', async () => {
  remote = { status: 'error', externalLink: null, error: { message: 'TikTok flagged this post as potential spam.' } }
  const r = await small(); assert.equal((await change(r.id, 'posted')).code, 409, 'not while it is still going')
  assert.equal((await get(`/api/posts/${r.id}`)).status, 'failed')
  const done = await change(r.id, 'posted'); assert.equal(done.status, 'posted'); assert.equal(done.byHand, true); assert.equal(done.error, null)
})
test('names a clear time when another TikTok is close', async () => {
  assert.match((await buffer.crowded())!, /less than an hour from this one.*spam.*first time/)
  const free = later(9 * 864e5), near = new Date(Date.parse(free) + 40 * 60_000).toISOString()
  assert.equal(await buffer.crowded(free), null)
  await small({ at: free }); assert.ok((await get('/api/tiktok/times')).includes(Date.parse(free)))
  const clear = Date.parse(/\((.+)\)/.exec((await buffer.crowded(near))!)![1])
  assert.ok(clear >= Date.parse(free) + 3_600_000 && clear < Date.parse(free) + 3_600_000 + 300_000)
})
test('a time that passes during the upload posts nothing', async (t) => {
  posts = []; const r = await (await post({ at: new Date(Date.now() + 600_000).toISOString() })).json() as any
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 700_000 })
  assert.match((await (await put(r.id, 0, 5)).json() as any).error, /time you picked passed/); assert.equal(posts.length, 0)
})
test('an upload that was cut off is told after ten minutes, and never posted', async (t) => {
  posts = []; const r = await (await post({ size: 11 * MB })).json() as any; await put(r.id, 0, POST_PIECE)
  const db = new DatabaseSync(path.join(process.env.DATA_DIR!, 'tiktok.db')); t.after(() => db.close())
  db.prepare('INSERT INTO posts VALUES (?, ?, ?, NULL, ?, ?)').run('half', 'x', 'posting', JSON.stringify({ ...r, id: 'half', status: 'posting' }), Date.now())
  const see = async () => Object.fromEntries((await get('/api/posts?site=tiktok')).map((p: any) => [p.id, p])), start = Date.now()
  let now = await see(); assert.deepEqual([now[r.id].status, now[r.id].stopped, now.half.status], ['uploading', undefined, 'posting'])
  t.mock.timers.enable({ apis: ['Date'], now: start + 200_000 })
  now = await see(); assert.deepEqual([now[r.id].status, now[r.id].stopped, now.half.status], ['uploading', true, 'posting'])
  t.mock.timers.setTime(start + 601_000); now = await see()
  assert.equal(now[r.id].status, 'failed'); assert.match(now[r.id].error, /stopped before it finished\. Nothing was posted/)
  assert.equal(now.half.status, 'failed'); assert.match(now.half.error, /may or may not be posted/, 'Buffer was being asked when it stopped')
  assert.equal((await (await put(r.id, POST_PIECE, MB)).json() as any).status, 'failed', 'a last piece that comes too late'); assert.equal(posts.length, 0)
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
test('the same file is not sent to the same site twice by accident', async (t) => {
  const a = path.join(folder, 'a.mp4'), clip = path.join(folder, 'clip.mp4'), at = later(20 * 864e5)
  remote = { status: 'sending', externalLink: null, error: null }
  assert.match((await buffer.sentBefore('tiktok', 'a.mp4'))!, /already sent to TikTok on .*spam/); assert.equal(await buffer.sentBefore('youtube', 'a.mp4'), null)
  writeFileSync(clip, '12345'); await small({ at })
  assert.match((await buffer.sentBefore('tiktok', 'clip.mp4'))!, /already set to go out on TikTok/)
  assert.deepEqual((await buffer.uploadableFiles()).sort((x, y) => x.name.localeCompare(y.name)), [{ name: 'a.mp4', size: 21 * MB, tiktok: 'on its way' }, { name: 'clip.mp4', size: 5, tiktok: `set for ${at}` }])
  // Claude's own tool, over the real connection.
  const claude = new Client({ name: 'test', version: '1' }); posts = []; t.after(() => claude.close())
  await claude.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', 'server/mcp.ts'], env: process.env as Record<string, string> }))
  const say = async (b = {}) => { const r = await claude.callTool({ name: 'post_tiktok', arguments: { file: 'clip.mp4', caption: 'Hi', ...b } }) as any; assert.ok(r.isError); return r.content[0].text as string }
  assert.match(await say(), /^Nothing was posted\. This same file is already set to go out on TikTok at .* Ask the user/)
  assert.match(await say({ even_if_posted: true, publish_at: at }), /less than an hour from this one/, 'the next check still runs')
  assert.equal(posts.length, 0)
  truncateSync(a, 22 * MB); assert.equal(await buffer.sentBefore('tiktok', 'a.mp4'), null, 'a changed file is another video')
})
test('the old ways are gone, and deleting everything forgets posts', async () => {
  for (const p of ['/api/tiktok/drafts', '/api/uploads']) assert.equal((await req(p)).status, 404)
  await req('/api/wipe', { method: 'POST', body: '{}' }); assert.equal((await get('/api/posts?site=tiktok')).length, 0)
})
