// TikTok sign-in, own numbers and saved links, against a stand-in for TikTok.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { fake, json, temp } from './helpers.ts'

let scope: string | undefined = 'user.info.basic,video.upload', noScope = false, down = false, lists = 0, followers = 1200, form = new URLSearchParams(), refreshes = 0
const srv = await fake((req, body, res) => {
  const p = req.url!.split('?')[0]
  if (p.startsWith('/v2/oauth/') && req.headers['content-type'] !== 'application/x-www-form-urlencoded') return json(res, { error: 'invalid_request', error_description: 'The request parameters are malformed.' }) // as the real one does
  if (p === '/v2/oauth/token/') {
    form = new URLSearchParams(body.toString())
    if (form.get('client_secret') !== 'good-secret' || form.get('refresh_token') === 'used') return json(res, { error: 'invalid_client', error_description: 'no' }, 400)
    if (form.get('grant_type') === 'refresh_token') refreshes++
    return json(res, { access_token: `access-${refreshes}`, refresh_token: `refresh-${refreshes}`, expires_in: 30, scope })
  }
  if (down && !p.startsWith('/v2/oauth/')) return json(res, { error: { code: 'internal_error', message: 'busy' } }, 500)
  if (p === '/v2/video/list/') {
    if (noScope) return json(res, { data: {}, error: { code: 'scope_not_authorized', message: 'x' } }, 401)
    lists++
    const { max_count, cursor = 0 } = JSON.parse(body.toString())
    assert.equal(max_count, 20)
    const videos = Array.from({ length: cursor ? 5 : 20 }, (_, i) => { const k = cursor ? 20 + i : i; return { id: `v${k}`, video_description: k === 3 ? '' : `The boss was not supposed to do that ${k} #roblox`, create_time: Math.floor(Date.now() / 1000) - (4 + k * 3) * 86400, duration: k === 1 ? 400 : 30, view_count: k === 0 ? 5000 : 1000, like_count: 100, comment_count: 5, share_count: 7, share_url: k === 2 ? 'javascript:alert(1)' : `https://www.tiktok.com/@t/video/${k}?utm_campaign=tt4d_open_api&utm_source=key`, cover_image_url: 'https://p16-sign.tiktokcdn-us.com/x.jpg' } })
    return json(res, { data: { videos, cursor: 77, has_more: !cursor }, error: { code: 'ok' } })
  }
  if (p === '/v2/user/info/') return json(res, { data: { user: { open_id: 'o', display_name: 'Test Name', follower_count: followers, likes_count: 9000, video_count: 25 } }, error: { code: 'ok' } })
  if (p === '/ZShort1/') { res.writeHead(301, { Location: 'https://www.tiktok.com/@some.one/video/7106594312292453675?_r=1' }); return res.end() }
  if (p === '/ZElse99/') { res.writeHead(301, { Location: 'https://evil.example/@a/video/7106594312292453675' }); return res.end() }
  json(res, {}, 404)
})
after(() => srv.close())
Object.assign(process.env, { SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: temp(), VOICE_FOLDER: temp(), YOUTUBE_API_KEY: '', TIKTOK_CLIENT_KEY: 'good-key', TIKTOK_CLIENT_SECRET: 'good-secret', TEST_TIKTOK_BASE: srv.base })
const { app } = await import('../server/app.ts')
const { sentBefore, uploadableFiles } = await import('../server/buffer.ts')
const req = (p: string, init: RequestInit = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310', ...init.headers as Record<string, string> } })
const post = (p: string, b: unknown) => req(p, { method: 'POST', body: JSON.stringify(b) })
const get = async (p: string) => (await req(p)).json() as Promise<any>

test('sign-in uses a hex challenge, checks the state, and never shows tokens', async () => {
  const to = new URL((await req('/auth/tiktok')).headers.get('location')!)
  assert.equal(to.origin + to.pathname, 'https://www.tiktok.com/v2/auth/authorize/')
  assert.equal(to.searchParams.get('redirect_uri'), 'http://127.0.0.1:4310/auth/tiktok/callback')
  assert.match((await req('/auth/tiktok/callback?code=c&state=wrong')).headers.get('location')!, /tiktok_error=/)
  assert.equal((await req(`/auth/tiktok/callback?code=c%2A1&state=${to.searchParams.get('state')}`)).headers.get('location'), '/settings?tiktok=connected')
  assert.equal(form.get('code'), 'c*1')
  assert.equal(createHash('sha256').update(form.get('code_verifier')!).digest('hex'), to.searchParams.get('code_challenge'))
  const s = await get('/api/status')
  assert.deepEqual(s.tiktok, { configured: true, connected: true, name: 'Test Name', stats: false })
  assert.doesNotMatch(JSON.stringify([s, await get('/api/export')]), /access-|refresh-|good-/)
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
const signIn = async () => {
  const to = new URL((await req('/auth/tiktok')).headers.get('location')!)
  assert.equal((await req(`/auth/tiktok/callback?code=c&state=${to.searchParams.get('state')}`)).headers.get('location'), '/settings?tiktok=connected')
  return to.searchParams.get('scope')
}
test('an old sign-in for drafts shows no numbers and says why', async () => {
  const r = await req('/api/tiktok/me')
  assert.equal(r.status, 403); assert.match(await r.text(), /user\.info\.stats and video\.list/); assert.equal(lists, 0)
})
test('own numbers: every page is read once, then kept for a while', async () => {
  scope = 'user.info.basic,user.info.stats,video.list'
  assert.equal(await signIn(), scope, 'never asks to upload or post')
  const [a] = await Promise.all([get('/api/tiktok/me'), get('/api/tiktok/me')])
  assert.equal(lists, 2, 'two pages, asked for once'); await get('/api/tiktok/audit'); assert.equal(lists, 2)
  assert.equal(a.followers, 1200); assert.equal(a.videos.length, 25); assert.equal(a.days.length, 1)
  assert.equal(a.days[0].likes, 9000); assert.equal(a.days[0].views, a.videos.reduce((x: number, v: any) => x + (v.views ?? 0), 0))
  assert.deepEqual(a.last28, { posts: 8, views: 12_000, likes: 800, comments: 40, shares: 56 })
  assert.equal(a.videos[0].scores.multiple, 5); assert.deepEqual(a.videos[0].tags, ['roblox'])
  assert.equal(a.videos[1].scores.multiple, 1, 'a long TikTok is compared with the rest')
  assert.equal(a.videos[2].url, '', 'only web links are kept'); assert.equal(a.videos[3].title, 'No caption')
})
test('a TikTok refused as spam and then posted by hand is found on the profile', async () => {
  const db = new DatabaseSync(path.join(process.env.DATA_DIR!, 'tiktok.db'))
  const add = (id: string, text: string, days: number) => db.prepare('INSERT INTO posts VALUES (?, ?, ?, NULL, ?, 0)').run(id, 'x', 'failed', JSON.stringify({ id, site: 'tiktok', text, at: null, status: 'failed', error: 'TikTok flagged this post as potential spam.', link: null, createdAt: new Date(Date.now() - days * 864e5).toISOString() }))
  add('first', 'The boss was not supposed to do that 0 #roblox', 5); add('again', 'The boss was not supposed to do that 0 #roblox', 4.5); add('other', 'This one was never posted #roblox', 5); add('early', 'The boss was not supposed to do that 1 #roblox', 5); db.close()
  const by = Object.fromEntries((await get('/api/posts?site=tiktok')).map((p: any) => [p.id, p]))
  for (const id of ['first', 'again']) { assert.equal(by[id].status, 'posted'); assert.equal(by[id].byHand, true); assert.equal(by[id].error, null); assert.equal(by[id].link, 'https://www.tiktok.com/@t/video/0') }
  assert.equal(by.other.status, 'failed'); assert.equal(by.early.status, 'failed', 'that TikTok is older than the try')
})
test('the profile shows what went out, without asking Buffer', async () => {
  const db = new DatabaseSync(path.join(process.env.DATA_DIR!, 'tiktok.db')), ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString()
  const add = (id: string, k: number, made: number, more: object) => { const r = { id, site: 'tiktok', text: `The boss was not supposed to do that ${k} #roblox`, at: null, status: 'failed', error: null, link: null, createdAt: ago(made), ...more }; db.prepare('INSERT INTO posts VALUES (?, ?, ?, ?, ?, 0)').run(id, 'x', r.status, `buffer-${id}`, JSON.stringify(r)) }
  // The stand-in's videos went up 4 + 3k days ago.
  add('sent', 4, 20, { status: 'publishing', at: ago(16) })
  add('lost', 5, 20, { error: 'Buffer no longer has this post.', fileName: 'lost.mp4', size: 3 }); writeFileSync(path.join(process.env.UPLOAD_FOLDER!, 'lost.mp4'), 'abc')
  assert.match((await sentBefore('tiktok', 'lost.mp4'))!, /already sent to TikTok .*video\/5/, 'Claude looks before it posts a file again'); assert.deepEqual(await uploadableFiles(), [{ name: 'lost.mp4', size: 3, tiktok: 'posted' }])
  add('deleted', 6, 23, { status: 'cancelled', at: ago(10), error: 'It was deleted in Buffer.' })
  add('twin', 7, 26, { status: 'publishing', at: ago(1) }) // its caption was used before, for a video that is older than its time
  add('tried', 8, 29, { error: 'Something broke.' }); add('worked', 8, 28.5, { status: 'posted', link: 'https://tiktok.com/@t/video/8' })
  add('later', 0, 5, { status: 'publishing', at: ago(-2) })
  const list = await get('/api/posts?site=tiktok'), by = Object.fromEntries(list.map((p: any) => [p.id, p]))
  assert.deepEqual([by.sent.status, by.sent.byHand, by.sent.link], ['posted', undefined, 'https://www.tiktok.com/@t/video/4'])
  for (const [id, k] of [['lost', 5], ['deleted', 6]] as const) assert.deepEqual([by[id].status, by[id].byHand, by[id].error, by[id].link], ['posted', true, null, `https://www.tiktok.com/@t/video/${k}`])
  assert.notEqual(by.twin.status, 'posted'); assert.equal(by.later.status, 'publishing')
  assert.equal(by.tried.status, 'failed', 'that video is from the second try'); assert.equal(by.worked.link, 'https://tiktok.com/@t/video/8')
  const times = list.map((p: any) => Date.parse(p.at ?? p.createdAt)); assert.deepEqual(times, [...times].sort((a, b) => b - a), 'by when they go out, not by when they were set up')
  db.exec('DELETE FROM posts'); db.close()
})
test('numbers are asked for again after 5 minutes, and stay when TikTok is down', async () => {
  const db = new DatabaseSync(path.join(process.env.DATA_DIR!, 'tiktok.db')), older = (min: number) => db.prepare('UPDATE mine SET at = at - ?').run(min * 60_000), before = lists
  older(3); await get('/api/tiktok/me'); assert.equal(lists, before)
  await req('/api/tiktok/me', { headers: { 'x-refresh': '1' } }); assert.equal(lists, before + 2, 'Refresh does not wait')
  older(6); await get('/api/tiktok/me'); assert.equal(lists, before + 4)
  older(6); down = true
  const r = await req('/api/tiktok/me')
  assert.equal(r.status, 200); assert.match(decodeURIComponent(r.headers.get('x-data-problem')!), /TikTok answered/)
  older(240); assert.equal((await req('/api/tiktok/me')).status, 502, 'too old to show as current')
  down = false; await get('/api/tiktok/me'); lists = before; db.close()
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
  assert.equal((await get('/api/status')).tiktok.stats, true)
  scope = 'user.info.basic,user.info.stats,video.list'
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
  assert.equal((await get('/api/status')).tiktok.connected, false)
})
