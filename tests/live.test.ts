// Runs the real-data code against stand-ins for Google and Claude. Nothing leaves this computer.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { fake, json, temp } from './helpers.ts'

const seen: { path: string; key?: string; auth?: string; body: string }[] = []
const uploadLog: string[] = []
let stored = 0, total = 0, dropNext = false, expired = false, lastMeta: any = null, claudeBody: any = null

const google = await fake((req, body, res) => {
  const url = new URL(req.url!, 'http://x')
  seen.push({ path: url.pathname + url.search, key: req.headers['x-goog-api-key'] as string, auth: req.headers.authorization, body: body.length < 5000 ? body.toString() : '' })
  const p = url.pathname
  if (p === '/token') return json(res, { access_token: 'fresh', refresh_token: 'r', expires_in: 3600 })
  if (p === '/upload/youtube/v3/videos') { lastMeta = { ...JSON.parse(body.toString()), q: url.search }; total = Number(req.headers['x-upload-content-length']); stored = 0; res.writeHead(200, { Location: `${google.base}/session` }); return res.end() }
  if (p === '/session') {
    const range = req.headers['content-range']!
    uploadLog.push(range)
    if (expired) { res.writeHead(404); return res.end() }
    if (dropNext && !range.includes('*')) { dropNext = false; stored += 256 * 1024; return req.socket.destroy() } // took part of it, then the line dropped
    if (!range.includes('*')) { const [a, b] = /(\d+)-(\d+)/.exec(range)!.slice(1).map(Number); assert.equal(a, stored); assert.equal(b - a + 1, body.length); stored = b + 1 }
    if (stored === total) return json(res, { id: 'newvideo123' }, 201)
    res.writeHead(308, stored ? { Range: `bytes=0-${stored - 1}` } : {}); return res.end()
  }
  if (p === '/youtube/v3/search') {
    if (url.searchParams.get('q') === 'nokey') return json(res, { error: { message: 'bad', errors: [{ reason: 'badRequest' }], details: [{ reason: 'API_KEY_INVALID' }] } }, 400)
    return json(res, { items: ['aaaaaaaaaaa', 'bbbbbbbbbbb'].map((videoId) => ({ id: { videoId } })) })
  }
  if (p === '/youtube/v3/videos' && req.method === 'PUT') return json(res, {})
  if (p === '/youtube/v3/videos' && url.searchParams.get('part') === 'status') return json(res, { items: [{ status: { privacyStatus: 'private', embeddable: true, selfDeclaredMadeForKids: false } }] })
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

const folder = temp()
Object.assign(process.env, { WORKSHOP_AI: 'claude', SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: folder, VOICE_FOLDER: temp(), YOUTUBE_API_KEY: 'k', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'sec', ANTHROPIC_API_KEY: 'a', ANTHROPIC_BASE_URL: claude.base, TEST_GOOGLE_BASE: google.base, CLAUDE_MONTHLY_LIMIT_USD: '0.03' })
const { app } = await import('../server/app.ts')
const { setSetting, usedOn, pacificDay, addUsage } = await import('../server/db.ts')
const { config } = await import('../server/config.ts')
const uploads = await import('../server/uploads.ts')

const req = (p: string, init: RequestInit = {}, headers: Record<string, string> = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310', ...headers, ...(init.headers as Record<string, string>) } })
const post = (p: string, b: unknown) => req(p, { method: 'POST', body: JSON.stringify(b) })
const get = async (p: string) => (await req(p)).json() as Promise<any>
const good = { title: 'My video', madeForKids: false, syntheticMedia: true, tags: ['a'], privacy: 'public' }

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
test('upload needs a sign-in and complete answers', async () => {
  assert.equal((await (await post('/api/uploads', { details: good, name: 'a.mp4', size: 5 })).json() as any).error.code, 'not_connected')
  setSetting('google', JSON.stringify({ access: 'old', refresh: 'r', expires: 0 }))
  for (const bad of [{ ...good, madeForKids: undefined }, { ...good, title: '' }, { ...good, title: 'a<b' }, { ...good, publishAt: '2020-01-01T00:00:00Z' }]) assert.equal((await post('/api/uploads', { details: bad, name: 'a.mp4', size: 5 })).status, 400)
  assert.equal((await post('/api/uploads', { details: good, name: 'a.exe', size: 5 })).status, 400)
})
test('upload: refreshes the sign-in, survives a dropped connection, never resends or skips bytes', async () => {
  const size = uploads.CHUNK + 1000
  const publishAt = new Date(Date.now() + 86_400_000).toISOString()
  let rec = await (await post('/api/uploads', { details: { ...good, publishAt }, name: 'a.mp4', size })).json() as any
  assert.equal(lastMeta.status.privacyStatus, 'private'); assert.equal(lastMeta.status.publishAt, publishAt); assert.equal(lastMeta.status.containsSyntheticMedia, true); assert.equal(lastMeta.paidProductPlacementDetails.hasPaidProductPlacement, false)
  assert.ok(seen.some((s) => s.auth === 'Bearer fresh'))
  const bytes = new Uint8Array(size)
  const send = async (at: number, end: number) => (await req(`/api/uploads/${rec.id}?start=${at}`, { method: 'PUT', body: bytes.slice(at, end) })).json() as any
  dropNext = true
  rec = await send(0, uploads.CHUNK)
  assert.equal(rec.received, 256 * 1024); assert.equal(rec.status, 'uploading')
  assert.equal((await send(0, uploads.CHUNK)).received, 256 * 1024) // out of step: nothing sent
  while (rec.status === 'uploading') rec = await send(rec.received, Math.min(size, rec.received + uploads.CHUNK))
  assert.equal(rec.videoId, 'newvideo123'); assert.equal(stored, size)
  assert.equal((await req(`/api/uploads/${rec.id}?start=0`, { method: 'PUT', body: bytes.slice(0, 10) })).status, 200)
})
test('visibility keeps the AI-content answer and refuses other videos', async () => {
  assert.equal((await post('/api/videos/newvideo123/visibility', { privacy: 'public' })).status, 200)
  const sent = JSON.parse(seen.findLast((s) => s.path.startsWith('/youtube/v3/videos?part=status') && s.body)!.body)
  assert.deepEqual(sent.status, { embeddable: true, selfDeclaredMadeForKids: false, containsSyntheticMedia: true, privacyStatus: 'public' })
  assert.equal((await post('/api/videos/aaaaaaaaaaa/visibility', { privacy: 'public' })).status, 404)
})
test('an upload Google closed is marked failed', async () => {
  const rec = await (await post('/api/uploads', { details: good, name: 'a.mp4', size: 10 })).json() as any
  expired = true
  assert.equal((await get(`/api/uploads/${rec.id}`)).status, 'failed')
  expired = false
})
test('Claude’s uploads stay inside the upload folder and finish', async () => {
  const d = uploads.parseDetails({ ...good, privacy: 'private' })
  await assert.rejects(uploads.uploadFromFolder('../secret.mp4', d)); await assert.rejects(uploads.uploadFromFolder('missing.mp4', d))
  writeFileSync(path.join(folder, 'clip.mp4'), Buffer.alloc(300_000, 1))
  const rec = await uploads.uploadFromFolder('clip.mp4', d)
  for (let i = 0; i < 100 && uploads.listUploads().find((u) => u.id === rec.id)!.status === 'uploading'; i++) await new Promise((r) => setTimeout(r, 20))
  assert.equal(uploads.listUploads().find((u) => u.id === rec.id)!.status, 'done')
})
test('Claude: request shape, answer, and the monthly stop', async () => {
  const ask = () => post('/api/ai/helper', { kind: 'tags', topic: 'slow cooker stew' })
  const r = await (await ask()).json() as any
  assert.deepEqual(r.tags, ['one', 'two']); assert.equal(r.sample, false)
  assert.equal(claudeBody.model, 'claude-opus-5-6'); assert.equal(claudeBody.fallbacks, 'default'); assert.equal(claudeBody.output_config.format.type, 'json_schema'); assert.equal(claudeBody.thinking, undefined)
  await ask()
  assert.equal((await (await ask()).json() as any).error.code, 'claude_limit')
})
