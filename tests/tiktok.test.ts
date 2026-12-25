// TikTok sign-in, drafts and saved links, against a stand-in for TikTok.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { nextPiece, tiktokPieces } from '../shared/metrics.ts'
import { fake, json, temp } from './helpers.ts'

const MB = 1024 * 1024
let init: any = null, ranges: string[] = [], got = 0, lose = false, state = 'PROCESSING_UPLOAD', fail = '', limit = false, scope: string | undefined = 'user.info.basic,video.upload', noScope = false, lists = 0, followers = 1200, form = new URLSearchParams(), refreshes = 0
const srv = await fake((req, body, res) => {
  const p = req.url!.split('?')[0]
  if (p.startsWith('/v2/oauth/') && req.headers['content-type'] !== 'application/x-www-form-urlencoded') return json(res, { error: 'invalid_request', error_description: 'The request parameters are malformed.' }) // as the real one does
  if (p === '/v2/oauth/token/') {
    form = new URLSearchParams(body.toString())
    if (form.get('client_secret') !== 'good-secret' || form.get('refresh_token') === 'used') return json(res, { error: 'invalid_client', error_description: 'no' }, 400)
    if (form.get('grant_type') === 'refresh_token') refreshes++
    return json(res, { access_token: `access-${refreshes}`, refresh_token: `refresh-${refreshes}`, expires_in: 30, scope })
  }
  if (p === '/v2/video/list/') {
    if (noScope) return json(res, { data: {}, error: { code: 'scope_not_authorized', message: 'x' } }, 401)
    lists++
    const { max_count, cursor = 0 } = JSON.parse(body.toString())
    assert.equal(max_count, 20)
    const videos = Array.from({ length: cursor ? 5 : 20 }, (_, i) => { const k = cursor ? 20 + i : i; return { id: `v${k}`, video_description: k === 3 ? '' : `The boss was not supposed to do that ${k} #roblox`, create_time: Math.floor(Date.now() / 1000) - (4 + k * 3) * 86400, duration: k === 1 ? 400 : 30, view_count: k === 0 ? 5000 : 1000, like_count: 100, comment_count: 5, share_count: 7, share_url: k === 2 ? 'javascript:alert(1)' : `https://www.tiktok.com/@t/video/${k}`, cover_image_url: 'https://p16-sign.tiktokcdn-us.com/x.jpg' } })
    return json(res, { data: { videos, cursor: 77, has_more: !cursor }, error: { code: 'ok' } })
  }
  if (p === '/v2/user/info/') return json(res, { data: { user: { open_id: 'o', display_name: 'Test Name', follower_count: followers, likes_count: 9000, video_count: 25 } }, error: { code: 'ok' } })
  if (p === '/v2/post/publish/inbox/video/init/') {
    if (limit) return json(res, { data: {}, error: { code: 'spam_risk_too_many_pending_share', message: 'x' } }, 403)
    init = JSON.parse(body.toString()).source_info; ranges = []; got = 0
    return json(res, { data: { publish_id: 'p1', upload_url: `${srv.base}/put` }, error: { code: 'ok' } })
  }
  if (p === '/put') {
    if (lose) { lose = false; return req.socket.destroy() }
    assert.equal(req.headers.authorization, undefined)
    ranges.push(req.headers['content-range']!); got += body.length
    res.writeHead(got === init.video_size ? 201 : 206); return res.end()
  }
  if (p === '/v2/post/publish/status/fetch/') return json(res, { data: { status: state, ...(fail ? { fail_reason: fail } : {}) }, error: { code: 'ok' } })
  if (p === '/ZShort1/') { res.writeHead(301, { Location: 'https://www.tiktok.com/@some.one/video/7106594312292453675?_r=1' }); return res.end() }
  if (p === '/ZElse99/') { res.writeHead(301, { Location: 'https://evil.example/@a/video/7106594312292453675' }); return res.end() }
  json(res, {}, 404)
})
after(() => srv.close())
const folder = temp()
Object.assign(process.env, { SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: folder, VOICE_FOLDER: temp(), YOUTUBE_API_KEY: '', TIKTOK_CLIENT_KEY: 'good-key', TIKTOK_CLIENT_SECRET: 'good-secret', TEST_TIKTOK_BASE: srv.base })
const { app } = await import('../server/app.ts')
const tiktok = await import('../server/tiktok.ts')
const req = (p: string, init: RequestInit = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310', ...init.headers as Record<string, string> } })
const post = (p: string, b: unknown) => req(p, { method: 'POST', body: JSON.stringify(b) })
const get = async (p: string) => (await req(p)).json() as Promise<any>
const until = async (id: string, done: (r: any) => boolean) => { for (let i = 0; i < 100; i++) { const r = tiktok.tiktokDrafts().find((x) => x.id === id); if (done(r)) return r!; await new Promise((ok) => setTimeout(ok, 100)) } throw new Error('too slow') }

test('pieces follow TikTok’s rules at every size', () => {
  for (const size of [1, 4 * MB, 10 * MB, 20 * MB - 1, 20 * MB, 50_000_123, 4096 * MB]) {
    const { piece, count } = tiktokPieces(size)
    let received = 0
    const sent: number[] = []
    while (received < size) { const [a, b] = nextPiece({ received, piece, count, size }); assert.equal(a, received); sent.push(b - a); received = b }
    assert.equal(received, size); assert.equal(sent.length, count); assert.ok(count <= 1000)
    assert.ok(sent.slice(0, -1).every((n) => n === piece)); if (count > 1) assert.ok(piece >= 5 * MB && sent.at(-1)! < 64 * MB)
  }
})
test('drafts need a sign-in first', async () => { assert.equal((await post('/api/tiktok/drafts', { name: 'a.mp4', size: 5 })).status, 401) })
test('sign-in uses a hex challenge, checks the state, and never shows tokens', async () => {
  const to = new URL((await req('/auth/tiktok')).headers.get('location')!)
  assert.equal(to.origin + to.pathname, 'https://www.tiktok.com/v2/auth/authorize/')
  assert.equal(to.searchParams.get('redirect_uri'), 'http://127.0.0.1:4310/auth/tiktok/callback')
  assert.match((await req('/auth/tiktok/callback?code=c&state=wrong')).headers.get('location')!, /tiktok_error=/)
  assert.equal((await req(`/auth/tiktok/callback?code=c%2A1&state=${to.searchParams.get('state')}`)).headers.get('location'), '/settings?tiktok=connected')
  assert.equal(form.get('code'), 'c*1')
  assert.equal(createHash('sha256').update(form.get('code_verifier')!).digest('hex'), to.searchParams.get('code_challenge'))
  const s = await get('/api/status')
  assert.deepEqual(s.tiktok, { configured: true, connected: true, name: 'Test Name', stats: false, drafts: true })
  assert.doesNotMatch(JSON.stringify([s, await get('/api/export')]), /access-|refresh-|good-/)
})
test('a draft from the page goes up in pieces, then reaches the inbox', async () => {
  const size = 25 * MB
  let r = await (await post('/api/tiktok/drafts', { name: 'clip.mov', size })).json() as any
  assert.deepEqual(init, { source: 'FILE_UPLOAD', video_size: size, chunk_size: 10 * MB, total_chunk_count: 2 })
  assert.equal((await req(`/api/tiktok/drafts/${r.id}?start=0`, { method: 'PUT', body: new Uint8Array(3) })).status, 400)
  lose = true
  assert.equal((await req(`/api/tiktok/drafts/${r.id}?start=0`, { method: 'PUT', body: new Uint8Array(10 * MB) })).status, 502)
  while (r.status === 'uploading') { const [a, b] = nextPiece(r); r = await (await req(`/api/tiktok/drafts/${r.id}?start=${a}`, { method: 'PUT', body: new Uint8Array(b - a) })).json() }
  assert.deepEqual(ranges, [`bytes 0-${10 * MB - 1}/${size}`, `bytes ${10 * MB}-${size - 1}/${size}`])
  assert.equal(r.status, 'processing')
  assert.equal((await get(`/api/tiktok/drafts/${r.id}`)).status, 'processing')
  state = 'SEND_TO_USER_INBOX'
  assert.equal((await get(`/api/tiktok/drafts/${r.id}`)).status, 'in_inbox')
  assert.ok(refreshes > 0, 'a short-lived token is refreshed')
})
test('Claude can send only from the videos folder, and refusals are explained', async () => {
  const f = path.join(folder, 'a.mp4'); writeFileSync(f, ''); truncateSync(f, 21 * MB)
  await assert.rejects(tiktok.draftFromFolder('../a.mp4'), /file name/)
  await assert.rejects(tiktok.draftFromFolder('nope.mp4'), /no "nope/)
  const r = await tiktok.draftFromFolder('a.mp4')
  await until(r.id, (x) => x.status === 'processing'); assert.equal(got, 21 * MB)
  state = 'FAILED'; fail = 'duration_check_failed'
  assert.match((await tiktok.checkDraft(r.id)).error!, /too long or too short/)
  limit = true
  assert.match(await (await post('/api/tiktok/drafts', { name: 'a.mp4', size: 5 })).text(), /5 unposted drafts/)
  assert.equal((await post('/api/tiktok/drafts', { name: 'a.avi', size: 5 })).status, 400)
})
test('saved links: full and short work, others are refused', async () => {
  const ok = await (await post('/api/tiktok/saved', { link: 'https://www.tiktok.com/@some.one/video/7106594312292453675?is_from=x', note: ' hook ' })).json() as any
  assert.equal(ok.author, 'some.one'); assert.equal(ok.note, 'hook')
  assert.equal((await post('/api/tiktok/saved', { link: 'https://vm.tiktok.com/ZShort1/' })).status, 200)
  for (const link of ['https://vm.tiktok.com/ZElse99/', 'https://evil.example/@a/video/7106594312292453675', 'https://tiktok.com.evil.example/@a/video/7106594312292453675', 'https://www.tiktok.com/@some.one', 'hello']) assert.equal((await post('/api/tiktok/saved', { link })).status, 400, link)
  assert.equal((await get('/api/tiktok/saved')).length, 1)
  await req('/api/tiktok/saved?id=7106594312292453675', { method: 'DELETE' })
  assert.equal((await get('/api/tiktok/saved')).length, 0)
})
const signIn = async (want = '') => {
  const to = new URL((await req(`/auth/tiktok${want && `?for=${want}`}`)).headers.get('location')!)
  assert.equal((await req(`/auth/tiktok/callback?code=c&state=${to.searchParams.get('state')}`)).headers.get('location'), '/settings?tiktok=connected')
  return to.searchParams.get('scope')
}
test('a sign-in for drafts only shows no numbers and says why', async () => {
  const r = await req('/api/tiktok/me')
  assert.equal(r.status, 403); assert.match(await r.text(), /user\.info\.stats and video\.list/); assert.equal(lists, 0)
})
test('own numbers: every page is read once, then kept for a while', async () => {
  scope = 'user.info.basic,user.info.stats,video.list'
  assert.equal(await signIn('stats'), scope)
  assert.equal(await signIn('drafts'), 'user.info.basic,video.upload')
  scope = 'user.info.basic,user.info.stats,video.list,video.upload'
  assert.equal(await signIn(), scope)
  const [a] = await Promise.all([get('/api/tiktok/me'), get('/api/tiktok/me')])
  assert.equal(lists, 2, 'two pages, asked for once'); await get('/api/tiktok/audit'); assert.equal(lists, 2)
  assert.equal(a.followers, 1200); assert.equal(a.videos.length, 25); assert.equal(a.days.length, 1)
  assert.deepEqual(a.last28, { posts: 8, views: 12_000, likes: 800, comments: 40, shares: 56 })
  assert.equal(a.videos[0].scores.multiple, 5); assert.deepEqual(a.videos[0].tags, ['roblox'])
  assert.equal(a.videos[1].scores.multiple, 1, 'a long TikTok is compared with the rest')
  assert.equal(a.videos[2].url, '', 'only web links are kept'); assert.equal(a.videos[3].title, 'No caption')
})
test('audit, best time and the coach use the same numbers', async () => {
  assert.equal((await get('/api/tiktok/audit')).audit.sample, 25)
  assert.equal((await get('/api/tiktok/timing?tz=America/New_York')).timing.sample, 25)
  assert.equal((await req('/api/tiktok/timing?tz=Nowhere')).status, 400)
  const { aiContext } = await import('../server/service.ts')
  const about = JSON.parse(await aiContext())
  assert.equal(about.find((x: any) => x.my_tiktok).my_tiktok.recent.length, 15)
  assert.ok(about.some((x: any) => /my_tiktok is real/.test(x.note ?? '')), 'sample and real data are told apart')
  assert.doesNotMatch(JSON.stringify(about), /access-|refresh-/)
})
test('a refresh keeps what was allowed, and a new sign-in reads fresh numbers', async () => {
  scope = undefined; followers = 1300
  await get('/api/tiktok/me')
  assert.deepEqual((({ stats, drafts }) => ({ stats, drafts }))((await get('/api/status')).tiktok), { stats: true, drafts: true })
  scope = 'user.info.basic,user.info.stats,video.list,video.upload'
  await signIn(); assert.equal((await get('/api/tiktok/me')).followers, 1300)
  await signIn(); noScope = true
  assert.equal((await req('/api/tiktok/me')).status, 403)
  const { aiContext } = await import('../server/service.ts')
  assert.doesNotMatch(await aiContext(), /my_tiktok"/, 'the coach still works without TikTok')
  noScope = false
})
test('disconnecting deletes the numbers', async () => {
  await get('/api/tiktok/me'); await post('/api/tiktok/disconnect', {})
  assert.equal((await req('/api/tiktok/me')).status, 401)
  await signIn(); assert.equal((await get('/api/tiktok/me')).days.length, 1)
})
test('deleting everything forgets TikTok too', async () => {
  await post('/api/wipe', {})
  assert.equal((await get('/api/status')).tiktok.connected, false); assert.equal((await get('/api/tiktok/drafts')).length, 0)
})
