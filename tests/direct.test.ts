// Posting straight to YouTube, against a stand-in for Google that follows its resumable upload guide.
import assert from 'node:assert/strict'
import { truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { nextPiece, POST_PIECE } from '../shared/metrics.ts'
import { fake, json, temp } from './helpers.ts'

const MB = 1024 * 1024, ALL = 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload', READ = ALL.split(' ')[0]
let scope: string | undefined = ALL, opened: any[] = [], had = 0, size = 0, made = 0, trouble = '', state: any = null, where = '', lookups = 0
const google = await fake((req, body, res) => {
  const url = new URL(req.url!, 'http://x'), p = url.pathname
  if (p === '/token') return json(res, { access_token: 'tok', refresh_token: 'r', expires_in: 3600, ...(scope === undefined ? {} : { scope }) })
  if (p === '/revoke') return json(res, {})
  assert.equal(req.headers.authorization, 'Bearer tok')
  if (p === '/youtube/v3/channels') return json(res, { items: [{ id: 'UCme', snippet: { title: 'My Channel', publishedAt: '2020-01-01T00:00:00Z' }, statistics: {}, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] })
  if (p === '/youtube/v3/videos') { lookups++; return json(res, { items: state ? [{ id: 'vid1', status: state }] : [] }) }
  if (req.method === 'POST') {
    if (trouble === 'limit') return json(res, { error: { message: 'x', errors: [{ reason: 'uploadLimitExceeded' }] } }, 400)
    opened.push({ ...JSON.parse(body.toString()), query: url.search, length: req.headers['x-upload-content-length'] })
    had = 0; size = Number(req.headers['x-upload-content-length'])
    res.writeHead(200, { Location: where || `${google.base}/upload/session` }); return res.end()
  }
  const range = String(req.headers['content-range'])
  const answer = () => { if (had === size) return json(res, { id: 'vid1' }); res.writeHead(308, had ? { Range: `bytes=0-${had - 1}` } : {}); res.end() }
  if (range.startsWith('bytes */')) return trouble === 'down' ? json(res, {}, 503) : answer()
  if (trouble === 'down') return json(res, {}, 503)
  if (trouble === 'lost') { trouble = ''; return req.socket.destroy() }
  if (trouble === 'closed') return json(res, {}, 404)
  assert.equal(Number(/bytes (\d+)-/.exec(range)![1]), had)
  had += body.length
  if (had < size) assert.equal(body.length % (256 * 1024), 0)
  if (had === size) made++
  if (trouble === 'late') { trouble = ''; return req.socket.destroy() }
  if (trouble === 'late-down') { trouble = 'down'; return req.socket.destroy() }
  answer()
})
after(() => google.close())
const folder = temp()
Object.assign(process.env, { SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: folder, VOICE_FOLDER: temp(), YOUTUBE_API_KEY: '', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'sec', TIKTOK_CLIENT_KEY: '', TIKTOK_CLIENT_SECRET: '', BUFFER_API_KEY: '', TEST_BUFFER_BASE: 'http://127.0.0.1:1', TEST_GOOGLE_BASE: google.base })
const { app } = await import('../server/app.ts')
const buffer = await import('../server/buffer.ts')
const { setSetting, usedOn, pacificDay } = await import('../server/db.ts')
const req = (p: string, init: RequestInit = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310' } })
const get = async (p: string) => (await req(p)).json() as Promise<any>
const youtube = { title: ' The Balloon ', categoryId: '24', privacy: 'public', madeForKids: false, notify: true, tags: ['town', 'balloon story'] }
const post = (b: object = {}) => req('/api/posts', { method: 'POST', body: JSON.stringify({ site: 'youtube', name: 'clip.mp4', size: 5, text: ' Hi #shorts ', youtube, ...b }) })
const put = async (id: string, from: number, n: number) => (await req(`/api/posts/${id}?start=${from}`, { method: 'PUT', body: new Uint8Array(n) })).json() as Promise<any>
const signIn = async () => { const state = new URL((await req('/auth/google')).headers.get('location')!).searchParams; assert.match(state.get('scope')!, /youtube\.upload/); await req(`/auth/callback?code=c&state=${state.get('state')}`) }
beforeEach(() => { trouble = ''; opened = []; made = 0; state = null })

test('asks for a sign-in that allows uploads, and needs no Buffer', async () => {
  assert.deepEqual(await get('/api/post-accounts?site=youtube'), [])
  assert.equal((await (await post()).json() as any).error.code, 'not_connected')
  scope = READ; await signIn()
  assert.equal((await get('/api/post-accounts?site=youtube'))[0].ready, false)
  assert.match(await (await post()).text(), /does not allow uploads yet/)
  scope = ALL; await signIn()
  assert.deepEqual(await get('/api/post-accounts?site=youtube'), [{ id: 'UCme', site: 'youtube', organization: '', name: 'My Channel', ready: true }])
  assert.deepEqual((await buffer.postAccounts()).map((a) => a.site), ['youtube'])
  for (const [allowed, ready] of [[ALL, true], [READ, false], [undefined, false]] as const) { // an older sign-in, without a list of what was allowed
    scope = allowed; setSetting('google', JSON.stringify({ access: 'tok', refresh: 'r', expires: Date.now() + 9e6 }))
    assert.equal((await get('/api/post-accounts?site=youtube'))[0].ready, ready)
  }
  scope = ALL; await signIn(); assert.equal(opened.length, 0)
})
test('wrong details stop before YouTube is asked', async () => {
  const at = new Date(Date.now() + 864e5).toISOString()
  for (const bad of [{ youtube: undefined }, { youtube: { ...youtube, title: 'a<b' } }, { youtube: { ...youtube, madeForKids: undefined } }, { youtube: { ...youtube, tags: ['x'.repeat(501)] } }, { youtube: { ...youtube, privacy: 'private' }, at }, { text: 'a<b' }, { text: 'é'.repeat(2501) }, { at: '2020-01-01T00:00:00Z' }, { name: 'a.txt' }, { size: 0 }]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad).slice(0, 80))
  assert.equal((await post({ account: 'other' })).status, 404)
  assert.equal(opened.length, 0)
  where = 'https://evil.example/u'; assert.match(await (await post()).text(), /unknown address/); where = ''
  trouble = 'limit'; assert.match(await (await post()).text(), /upload limit/)
})
test('a video goes up in pieces, survives lost answers, and is made once', async () => {
  const total = 25 * MB, before = usedOn(pacificDay(), 'upload')
  let r = await (await post({ size: total })).json() as any
  assert.equal(usedOn(pacificDay(), 'upload'), before + 1)
  const { query, length, ...sent } = opened[0]
  assert.deepEqual(sent, { snippet: { title: 'The Balloon', description: 'Hi #shorts', tags: youtube.tags, categoryId: '24' }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: false } }) // and no answer about AI
  assert.match(query, /uploadType=resumable/); assert.match(query, /notifySubscribers=true/); assert.equal(length, String(total))
  trouble = 'lost'; assert.equal((await put(r.id, 0, POST_PIECE)).error.code, 'offline')
  trouble = 'late'; assert.equal((await put(r.id, 0, POST_PIECE)).error.code, 'offline') // arrived, but the answer got lost
  for (let i = 0; r.status === 'uploading' && i < 9; i++) { const [a, b] = nextPiece(r); if (b === total) trouble ||= i < 6 && made === 0 ? 'late' : ''; const x = await put(r.id, a, b - a); if (!x.error?.code) r = x }
  assert.equal(r.status, 'publishing'); assert.equal(r.link, 'https://www.youtube.com/watch?v=vid1'); assert.equal(made, 1)
  state = { uploadStatus: 'uploaded', privacyStatus: 'public' }; assert.equal((await get(`/api/posts/${r.id}`)).status, 'publishing')
  state = { uploadStatus: 'processed', privacyStatus: 'public' }
  const done = await get(`/api/posts/${r.id}`); assert.equal(done.status, 'posted'); assert.equal(done.error, null)
  assert.doesNotMatch(JSON.stringify(await get('/api/posts?site=youtube')), /Bearer|session/)
})
const small = async (b = {}) => { const r = await (await post(b)).json() as any; return put(r.id, 0, 5) }
test('YouTube itself publishes at the chosen time', async (t) => {
  const at = new Date(Date.now() + 864e5).toISOString(), r = await small({ at })
  assert.deepEqual(opened[0].status, { privacyStatus: 'private', publishAt: at, selfDeclaredMadeForKids: false })
  state = { uploadStatus: 'processed', privacyStatus: 'private', publishAt: at }; assert.equal((await get(`/api/posts/${r.id}`)).status, 'publishing')
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 864e5 + 1000 })
  state = { uploadStatus: 'processed', privacyStatus: 'public' }; assert.equal((await get(`/api/posts/${r.id}`)).status, 'posted')
})
test('one lookup settles every video still on its way, and none is asked about twice in 10 minutes', async (t) => {
  const list = async () => (await get('/api/posts?site=youtube')).slice(0, 2).map((p: any) => [p.status, p.at])
  const at = new Date(Date.now() + 864e5).toISOString(), moved = new Date(Date.now() + 2 * 864e5).toISOString()
  await small({ at }); await small({ at }); lookups = 0
  state = { uploadStatus: 'processed', privacyStatus: 'private', publishAt: moved }
  assert.deepEqual(await list(), [['publishing', moved], ['publishing', moved]], 'a new time set in YouTube Studio is taken over'); assert.equal(lookups, 1)
  state = { uploadStatus: 'processed', privacyStatus: 'public' }
  await list(); assert.equal(lookups, 1)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 601_000 })
  assert.deepEqual((await list()).map((x: any) => x[0]), ['posted', 'posted']); assert.equal(lookups, 2)
  await list(); assert.equal(lookups, 2)
})
test('says so when YouTube refuses, hides or loses a video', async () => {
  const says = async (s: any) => { state = s; const r = await small(); return get(`/api/posts/${r.id}`) }
  let x = await says({ uploadStatus: 'rejected', rejectionReason: 'duplicate', privacyStatus: 'public' }); assert.equal(x.status, 'failed'); assert.match(x.error, /already have/)
  x = await says({ uploadStatus: 'processed', privacyStatus: 'private' }); assert.equal(x.status, 'posted'); assert.match(x.error, /set it to private/)
  x = await says(null); assert.equal(x.status, 'failed'); assert.match(x.error, /no longer has/)
  const r = await (await post()).json() as any; trouble = 'closed'; assert.match((await put(r.id, 0, 5)).error, /closed this upload/)
})
test('when the last answer is lost for good, a later check finds the video', async (t) => {
  const r = await (await post()).json() as any
  trouble = 'late-down'; for (let i = 0; i < 3; i++) assert.equal((await put(r.id, 0, 5)).error.code, 'offline')
  assert.equal((await get(`/api/posts/${r.id}`)).status, 'uploading') // too early to ask
  const cut = await (await post()).json() as any; had = size = 5; trouble = ''
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 400_000 })
  assert.equal((await get(`/api/posts/${r.id}`)).status, 'publishing'); assert.equal(made, 1)
  had = 0; const y = await get(`/api/posts/${cut.id}`); assert.equal(y.status, 'failed'); assert.match(y.error, /Nothing was posted/)
  const lost = await (await post()).json() as any; t.mock.timers.setTime(Date.now() + 601_000)
  assert.equal((await get('/api/posts?site=youtube')).find((p: any) => p.id === lost.id).status, 'failed', 'the list finds out by itself')
})
test('Claude can post from the videos folder', async () => {
  writeFileSync(path.join(folder, 'a.mp4'), ''); truncateSync(path.join(folder, 'a.mp4'), 21 * MB)
  await assert.rejects(buffer.postFromFolder({ site: 'youtube', name: '../a.mp4', text: '', youtube }), /file name/)
  const { id } = await buffer.postFromFolder({ site: 'youtube', name: 'a.mp4', text: '', youtube })
  const now = () => buffer.listPosts('youtube').find((x) => x.id === id)!
  for (let i = 0; i < 100 && now().status === 'uploading'; i++) await new Promise((ok) => setTimeout(ok, 50))
  assert.equal(now().status, 'publishing'); assert.equal(had, 21 * MB); assert.equal(made, 1)
})
