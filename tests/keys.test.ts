// Saving keys from Settings, against stand-ins for Google and Claude.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { fake, json, temp } from './helpers.ts'

const srv = await fake((req, body, res) => {
  if (req.url!.startsWith('/youtube')) return req.headers['x-goog-api-key'] === 'good-youtube-key' ? json(res, { items: [] }) : json(res, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }, 400)
  if (req.url === '/token') return json(res, { error: body.toString().includes('good-secret') ? 'invalid_grant' : 'invalid_client' }, 400)
  if (req.url === '/v2/oauth/token/' && req.headers['content-type'] !== 'application/x-www-form-urlencoded') return json(res, { error: 'invalid_request' })
  if (req.url === '/v2/oauth/token/') return body.toString().includes('good-tiktok') ? json(res, { access_token: 'x' }) : body.toString().includes('login-only') ? json(res, { error: 'unauthorized_client' }) : body.toString().includes('odd-answer') ? json(res, { error: 'invalid_request' }) : body.toString().includes('no-answer') ? json(res, {}, 500) : json(res, { error: 'invalid_client' })
  if (req.url === '/') return req.headers.authorization === 'Bearer good-buffer-key' ? json(res, { data: { account: { organizations: [{ id: 'o1' }] } } }) : json(res, { data: null, errors: [{ message: 'no', extensions: { code: 'UNAUTHORIZED' } }] })
  if (req.url!.startsWith('/v1/models')) return req.headers.authorization === 'Bearer good-claude-key' ? json(res, { data: [], has_more: false }) : json(res, { type: 'error', error: { type: 'authentication_error', message: 'no' } }, 401)
  json(res, {}, 404)
})
after(() => srv.close())
const home = temp()
const file = path.join(home, '.env.local')
for (const k of ['YOUTUBE_API_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'ANTHROPIC_API_KEY', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'BUFFER_API_KEY', 'SCORES_IN_LIVE_MODE', 'DEMO_MODE', 'SWELLMARK_NO_ENV_FILE']) delete process.env[k]
Object.assign(process.env, { SWELLMARK_HOME: home, TEST_GOOGLE_BASE: srv.base, TEST_TIKTOK_BASE: srv.base, TEST_BUFFER_BASE: srv.base, ANTHROPIC_BASE_URL: srv.base, CLAUDE_MONTHLY_LIMIT_USD: '7' })
const { app } = await import('../server/app.ts')
const req = (p: string, init: RequestInit = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310', ...init.headers as Record<string, string> } })
const save = async (v: unknown, headers = {}) => { const r = await req('/api/keys', { method: 'POST', body: JSON.stringify(v), headers }); return { status: r.status, text: await r.text() } }
const ID = '123-abc.apps.googleusercontent.com'

test('a refused key is not saved', async () => {
  for (const bad of [{ YOUTUBE_API_KEY: 'wrong-key' }, { ANTHROPIC_API_KEY: 'wrong-key' }, { BUFFER_API_KEY: 'wrong-key' }, { GOOGLE_CLIENT_ID: ID, GOOGLE_CLIENT_SECRET: 'wrong-secret' }, { GOOGLE_CLIENT_ID: ID }, { TIKTOK_CLIENT_KEY: 'only-the-key' }, { TIKTOK_CLIENT_KEY: 'some-key', TIKTOK_CLIENT_SECRET: 'wrong-secret' }, { GOOGLE_CLIENT_ID: 'good-secret', GOOGLE_CLIENT_SECRET: ID }, {}, { PORT: '1' }, { YOUTUBE_API_KEY: 'good-youtube-key\nPORT=1' }])
    assert.equal((await save(bad)).status, 400, JSON.stringify(bad))
  assert.equal(existsSync(file), false)
})
test('good keys are saved, tidied, and never sent back', async () => {
  for (const secret of ['odd-answer', 'no-answer']) assert.equal((await save({ TIKTOK_CLIENT_KEY: 'some-key', TIKTOK_CLIENT_SECRET: secret })).status, 200, 'only a clear refusal stops a save')
  assert.equal((await save({ TIKTOK_CLIENT_KEY: 'some-key', TIKTOK_CLIENT_SECRET: 'login-only' })).status, 200) // right key, but TikTok gives app-only tokens to research apps alone
  const r = await save({ YOUTUBE_API_KEY: ' YOUTUBE_API_KEY="good-youtube-key" ', GOOGLE_CLIENT_ID: ID, GOOGLE_CLIENT_SECRET: 'good-secret', ANTHROPIC_API_KEY: 'good-claude-key', TIKTOK_CLIENT_KEY: 'some-key', TIKTOK_CLIENT_SECRET: 'good-tiktok', BUFFER_API_KEY: 'good-buffer-key' })
  assert.equal(r.status, 200, r.text)
  const text = readFileSync(file, 'utf8')
  for (const l of ['YOUTUBE_API_KEY=good-youtube-key', `GOOGLE_CLIENT_ID=${ID}`, 'GOOGLE_CLIENT_SECRET=good-secret', 'ANTHROPIC_API_KEY=good-claude-key', 'TIKTOK_CLIENT_SECRET=good-tiktok', 'BUFFER_API_KEY=good-buffer-key', 'PORT=4310']) assert.equal(text.split(/\r?\n/).filter((x) => x === l).length, 1, l)
  assert.doesNotMatch(r.text + await (await req('/api/status')).text(), /good-/)
})
test('Buffer decides about its own keys, and text that is clearly no key says why', async () => {
  for (const [bad, why] of [['https://publish.buffer.com/settings/api', /web address/], ['buf_12••••••9f', /hidden version/], ['buf_abc123...', /hidden version/], ['my key abcdef', /more than the key/], ['abc', /too short/], ['key#with-hash', /cannot save/]] as const) {
    const r = await save({ BUFFER_API_KEY: bad }); assert.equal(r.status, 400); assert.match(r.text, why)
  }
  for (const odd of ['1/abc:def|ghi@jkl', 'x'.repeat(1500)]) assert.match((await save({ BUFFER_API_KEY: odd })).text, /Buffer does not accept/) // reached Buffer
  assert.equal((await save({ BUFFER_API_KEY: ' Bearer good-buffer-key\n' })).status, 200)
  assert.match(readFileSync(file, 'utf8'), /^BUFFER_API_KEY=good-buffer-key$/m)
})
test('other lines stay, doubles go, and an empty value removes a key', async () => {
  writeFileSync(file, '# mine\r\nPORT=4000\r\nANTHROPIC_API_KEY=a\r\nANTHROPIC_API_KEY=b\r\nDEMO_MODE=on')
  assert.equal((await save({ ANTHROPIC_API_KEY: '' })).status, 200)
  assert.equal((await save({ YOUTUBE_API_KEY: 'good-youtube-key' })).status, 200)
  assert.deepEqual(readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean), ['# mine', 'PORT=4000', 'ANTHROPIC_API_KEY=', 'DEMO_MODE=off', 'YOUTUBE_API_KEY=good-youtube-key'])
})
test('says so when Windows already sets a value, and refuses other websites', async () => {
  assert.equal((await save({ CLAUDE_MONTHLY_LIMIT_USD: '9' })).status, 409)
  assert.equal((await save({ ANTHROPIC_API_KEY: '' }, { origin: 'https://evil.example' })).status, 403)
})
