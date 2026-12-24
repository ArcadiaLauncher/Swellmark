// Real data with only a Google sign-in and no YouTube key, and recognising copied keys.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { complete, findKeys } from '../shared/keys.ts'
import { fake, json, temp } from './helpers.ts'

const seen: { path: string; key?: unknown; auth?: string }[] = []
let off = false
const google = await fake((req, _b, res) => {
  const p = new URL(req.url!, 'http://x').pathname
  seen.push({ path: p, key: req.headers['x-goog-api-key'], auth: req.headers.authorization })
  if (p === '/token') return json(res, { access_token: 'tok', refresh_token: 'r', expires_in: 3600 })
  if (off) return json(res, { error: { message: 'x', details: [{ reason: 'SERVICE_DISABLED' }] } }, 403)
  if (p.endsWith('/channels')) return json(res, { items: [{ id: 'UCxxxxxxxxxxxxxxxxxxxxxx', snippet: { title: 'Mine', publishedAt: '2020-01-01T00:00:00Z' }, statistics: {}, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] })
  json(res, { items: [] })
})
after(() => google.close())
for (const k of ['YOUTUBE_API_KEY', 'DEMO_MODE']) delete process.env[k]
Object.assign(process.env, { SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: temp(), VOICE_FOLDER: temp(), GOOGLE_CLIENT_ID: '4242-abc.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'sec', TEST_GOOGLE_BASE: google.base })
const { app } = await import('../server/app.ts')
const { usedOn, pacificDay } = await import('../server/db.ts')
const req = (p: string, init: RequestInit = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310' } })
const get = async (p: string) => (await req(p)).json() as Promise<any>

test('before signing in: real mode, a clear message, and nothing counted', async () => {
  const s = await get('/api/status')
  assert.equal(s.demo, false); assert.equal(s.google.connected, false); assert.equal(s.google.project, '4242')
  assert.equal((await get('/api/keyword?q=stew')).error.code, 'not_connected')
  assert.equal(usedOn(pacificDay(), 'search'), 0)
})
test('after signing in: public data uses the sign-in, and a switched-off API can be retried', async () => {
  off = true
  const to = new URL((await req('/auth/google')).headers.get('location')!).searchParams
  assert.match(to.get('prompt')!, /select_account/) // or Google can silently pick an account the client refuses
  const state = to.get('state')
  assert.match(decodeURIComponent((await req(`/auth/callback?code=c&state=${state}`)).headers.get('location')!), /google_error=.*step 2/)
  assert.equal((await get('/api/status')).google.connected, true)
  off = false
  assert.equal((await req('/api/google/check', { method: 'POST' })).status, 200)
  assert.equal((await get('/api/status')).google.channelTitle, 'Mine')
  assert.deepEqual((await get('/api/keyword?q=stew')).videos, [])
  const s = seen.at(-1)!
  assert.equal(s.auth, 'Bearer tok'); assert.equal(s.key, undefined)
})
test('finds only the kind of key asked for', () => {
  const id = '123-abc9.apps.googleusercontent.com', secret = `GOCSPX-${'a'.repeat(28)}`, yt = `AIza${'b'.repeat(35)}`, claude = `sk-ant-api03-${'c'.repeat(40)}`
  const file = JSON.stringify({ installed: { client_id: id, project_id: 'p', client_secret: secret, redirect_uris: ['http://localhost'] } })
  assert.deepEqual(findKeys('google', file), { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret })
  assert.equal(complete('google', findKeys('google', id)), false)
  assert.deepEqual(findKeys('youtube', ` ${yt}\n`), { YOUTUBE_API_KEY: yt }); assert.deepEqual(findKeys('claude', claude), { ANTHROPIC_API_KEY: claude })
  for (const w of ['google', 'youtube', 'claude'] as const) assert.deepEqual(findKeys(w, 'my password is hunter2'), {})
  assert.deepEqual(findKeys('claude', file + yt), {})
})
