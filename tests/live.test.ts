// Runs the real-data code against stand-ins for Google and Claude. Nothing leaves this computer.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fake, json, temp } from './helpers.ts'

const seen: { path: string; key?: string; auth?: string; body: string }[] = []
let claudeBody: any = null

const google = await fake((req, body, res) => {
  const url = new URL(req.url!, 'http://x')
  seen.push({ path: url.pathname + url.search, key: req.headers['x-goog-api-key'] as string, auth: req.headers.authorization, body: body.length < 5000 ? body.toString() : '' })
  const p = url.pathname
  if (p === '/token') return json(res, { access_token: 'fresh', refresh_token: 'r', expires_in: 3600 })
  if (p === '/youtube/v3/search') {
    if (url.searchParams.get('q') === 'nokey') return json(res, { error: { message: 'bad', errors: [{ reason: 'badRequest' }], details: [{ reason: 'API_KEY_INVALID' }] } }, 400)
    return json(res, { items: ['aaaaaaaaaaa', 'bbbbbbbbbbb'].map((videoId) => ({ id: { videoId } })) })
  }
  if (p === '/youtube/v3/videos') return json(res, { items: (url.searchParams.get('id') ?? '').split(',').map((id) => ({ id, snippet: { title: `T ${id}`, channelId: 'UCxxxxxxxxxxxxxxxxxxxxxx', channelTitle: 'Chan', publishedAt: '2026-12-01T00:00:00Z', thumbnails: { medium: { url: 'https://i.ytimg.com/x.jpg' } } }, contentDetails: { duration: 'PT1H2M3S', definition: 'hd', caption: 'false' }, statistics: { viewCount: '1000' } })) })
  if (p === '/youtube/v3/channels') return json(res, { items: [{ id: 'UCxxxxxxxxxxxxxxxxxxxxxx', snippet: { title: 'Chan', publishedAt: '2020-01-01T00:00:00Z' }, statistics: { hiddenSubscriberCount: true }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] })
  if (p === '/youtube/v3/playlistItems') return json(res, { items: [{ contentDetails: { videoId: 'aaaaaaaaaaa' } }] })
  json(res, {}, 404)
})
const claude = await fake((_req, body, res) => {
  claudeBody = JSON.parse(body.toString())
  json(res, { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', content: [{ type: 'text', text: '{"tags":["one","two"]}' }], usage: { input_tokens: 1000, output_tokens: 1000 } })
})
after(() => { google.close(); claude.close() })

Object.assign(process.env, { WORKSHOP_AI: 'claude', SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: temp(), VOICE_FOLDER: temp(), YOUTUBE_API_KEY: 'k', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'sec', ANTHROPIC_API_KEY: 'a', ANTHROPIC_BASE_URL: claude.base, TEST_GOOGLE_BASE: google.base, CLAUDE_MONTHLY_LIMIT_USD: '0.03' })
const { app } = await import('../server/app.ts')
const { setSetting, usedOn, pacificDay, addUsage } = await import('../server/db.ts')
const { config } = await import('../server/config.ts')

const req = (p: string, init: RequestInit = {}, headers: Record<string, string> = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310', ...headers, ...(init.headers as Record<string, string>) } })
const post = (p: string, b: unknown) => req(p, { method: 'POST', body: JSON.stringify(b) })
const get = async (p: string) => (await req(p)).json() as Promise<any>

test('search: key goes in a header, results are cached and counted, scores stay off', async () => {
  const r = await get('/api/keyword?q=stew')
  assert.equal(r.videos.length, 2); assert.equal(r.scores, null); assert.equal(r.videos[0].durationSec, 3723); assert.equal(r.videos[0].likes, null)
  assert.ok(seen.every((s) => !s.path.includes('key=')) && seen[0].key === 'k')
  const n = seen.length
  await get('/api/keyword?q=stew')
  assert.equal(seen.length, n); assert.equal(usedOn(pacificDay(), 'search'), 1)
})
test('custom scores are refused with real data until switched on', async () => {
  const v = await get('/api/video?id=https://youtu.be/aaaaaaaaaaa')
  assert.equal(v.video.scores, null); assert.equal(v.channel.subs, null)
  for (const p of ['/api/standouts', '/api/audit?id=UCxxxxxxxxxxxxxxxxxxxxxx', '/api/timing?tz=UTC&id=UCxxxxxxxxxxxxxxxxxxxxxx']) assert.equal((await req(p)).status, 403)
  config.scores = true
  assert.notEqual((await get('/api/video?id=aaaaaaaaaaa')).video.scores, null)
  config.scores = false
})
test('errors from Google become plain messages', async () => { assert.equal((await get('/api/keyword?q=nokey')).error.code, 'bad_key') })
test('the daily search limit stops new searches but not saved ones', async () => {
  addUsage(pacificDay(), 'search', 100)
  assert.equal((await get('/api/keyword?q=other')).error.code, 'quota')
  assert.equal((await get('/api/keyword?q=stew')).videos.length, 2)
})
test('other websites cannot use the app', async () => {
  assert.equal((await req('/api/status', {}, { host: 'evil.example' })).status, 403)
  assert.equal((await req('/api/status', {}, { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await req('/api/wipe', { method: 'POST' }, { origin: 'https://www.youtube.com' })).status, 403)
  assert.equal((await req('/api/ext/video?id=aaaaaaaaaaa')).status, 403)
  assert.equal((await req('/api/ext/video?id=aaaaaaaaaaa', {}, { 'x-swellmark-extension': '1', origin: 'https://www.youtube.com' })).status, 403)
  assert.equal((await req('/api/ext/video?id=aaaaaaaaaaa', {}, { 'x-swellmark-extension': '1', origin: 'chrome-extension://abc', 'sec-fetch-site': 'cross-site' })).status, 200)
  assert.equal((await req('/api/wipe', { method: 'POST' }, { 'x-swellmark-extension': '1' })).status, 200)
})
test('an old sign-in is refreshed before it is used', async () => {
  setSetting('google', JSON.stringify({ access: 'old', refresh: 'r', expires: 0 })); config.youtubeKey = ''
  assert.equal((await req('/api/video?id=ccccccccccc')).status, 200)
  assert.ok(seen.some((s) => s.auth === 'Bearer fresh') && !seen.some((s) => s.auth === 'Bearer old'))
  config.youtubeKey = 'k'
})
test('Claude: request shape, answer, and the monthly stop', async () => {
  const ask = () => post('/api/ai/helper', { kind: 'tags', topic: 'slow cooker stew' })
  const r = await (await ask()).json() as any
  assert.deepEqual(r.tags, ['one', 'two']); assert.equal(r.sample, false)
  assert.equal(claudeBody.model, 'claude-opus-5-6'); assert.equal(claudeBody.fallbacks, 'default'); assert.equal(claudeBody.output_config.format.type, 'json_schema'); assert.equal(claudeBody.thinking, undefined)
  await ask()
  assert.equal((await (await ask()).json() as any).error.code, 'claude_limit')
})
