// Voiceovers, against a stand-in for the Voicebox app.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { spokenWords } from '../shared/metrics.ts'
import { fake, json, temp } from './helpers.ts'

let ready = false, profiles: any[] = [], asked: any = null, polls = 0, broken = false
const srv = await fake((req, body, res) => {
  const p = req.url!
  if (p === '/models/status') return json(res, { models: [{ model_name: 'kokoro', downloaded: ready, downloading: false }] })
  if (p === '/models/download') { ready = true; return json(res, {}) }
  if (p === '/profiles/presets/kokoro') return json(res, { voices: [{ voice_id: 'am_adam', name: 'Adam', gender: 'male', language: 'en' }, { voice_id: 'bf_emma', name: 'Emma', gender: 'female', language: 'en' }, { voice_id: 'jf_alpha', name: 'Alpha', gender: 'female', language: 'ja' }] })
  if (p === '/profiles' && req.method === 'POST') { const v = { id: 'v1', ...JSON.parse(body.toString()) }; profiles.push(v); return json(res, v) }
  if (p === '/profiles') return json(res, profiles)
  if (p === '/generate') { asked = JSON.parse(body.toString()); polls = 0; return json(res, { id: 'abcd-1234-ef', text: asked.text, status: 'generating' }) }
  if (p === '/history/abcd-1234-ef') return json(res, { id: 'abcd-1234-ef', text: asked.text, status: broken ? 'failed' : ++polls > 1 ? 'completed' : 'generating', error: broken ? 'out of memory' : null, duration: 1 })
  if (p === '/audio/abcd-1234-ef') { res.writeHead(200, { 'Content-Type': 'audio/wav' }); return res.end('RIFFsound') }
  json(res, { detail: 'Not found' }, 404)
})
after(() => srv.close())
const folder = temp()
Object.assign(process.env, { SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: temp(), VOICE_FOLDER: folder, YOUTUBE_API_KEY: '', TEST_VOICEBOX_BASE: srv.base })
const { app } = await import('../server/app.ts')
const { config } = await import('../server/config.ts')
const req = (p: string, init: RequestInit = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310' } })
const make = (b: unknown) => req('/api/voice', { method: 'POST', body: JSON.stringify(b) })
const get = async (p: string) => (await req(p)).json() as Promise<any>

test('only the spoken words are kept from a script', () => {
  assert.equal(spokenWords('# Hook\n[Close-up of the boss]\n**Narrator:** You will *not* beat him.\n0:05 - 0:10 Watch [zoom] this.\n---\n- Then run!\n3 pigs live here.'), 'You will *not* beat him.\nWatch this.\nThen run!\n3 pigs live here.')
})
test('ready-made voices need their download first', async () => {
  const s = await get('/api/voice')
  assert.equal(s.open, true); assert.equal(s.pack, 'missing'); assert.deepEqual(s.voices.map((v: any) => v.name), ['Adam', 'Emma'])
  assert.equal((await make({ text: 'Hi', voice: 'preset:am_adam' })).status, 409); assert.equal(profiles.length, 0)
  await req('/api/voice/pack', { method: 'POST' })
  assert.equal((await get('/api/voice')).pack, 'ready')
})
test('makes a voiceover, saves the file, and adds the voice only once', async () => {
  const { id } = await (await make({ text: 'You steal: treasure!', voice: 'preset:am_adam' })).json() as any
  assert.equal(asked.engine, 'kokoro'); assert.equal(profiles[0].preset_voice_id, 'am_adam')
  assert.equal((await get(`/api/voice/jobs/${id}`)).done, false)
  const r = await get(`/api/voice/jobs/${id}`)
  assert.deepEqual(r, { done: true, file: 'you-steal-treasure-abcd1234.wav' })
  assert.equal(await (await req(`/api/voice/file?name=${r.file}`)).text(), 'RIFFsound')
  await make({ text: 'Again', voice: 'adam' }); await make({ text: 'Again', voice: 'preset:am_adam' })
  assert.equal(profiles.length, 1)
  assert.deepEqual((await get('/api/voice')).voices.map((v: any) => v.id), ['v1', 'preset:bf_emma'])
})
test('refuses empty text, unknown voices, odd IDs and files outside the folder', async () => {
  assert.equal((await make({ text: ' ', voice: 'v1' })).status, 400)
  assert.equal((await make({ text: 'x', voice: 'nobody' })).status, 404)
  assert.equal((await req('/api/voice/jobs/..%2Fprofiles')).status, 400)
  writeFileSync(path.join(folder, 'notes.txt'), 'x')
  for (const n of ['notes.txt', '../x.wav', 'none.wav']) assert.ok((await req(`/api/voice/file?name=${encodeURIComponent(n)}`, { method: 'DELETE' })).status >= 400, n)
  assert.ok(existsSync(path.join(folder, 'notes.txt')))
})
test('explains a failure, and works out when Voicebox is closed', async () => {
  broken = true
  const { id } = await (await make({ text: 'x', voice: 'v1' })).json() as any
  assert.match(await (await req(`/api/voice/jobs/${id}`)).text(), /out of memory/)
  config.voiceboxBase = 'http://127.0.0.1:1'
  const s = await get('/api/voice')
  assert.equal(s.open, false); assert.equal(s.files.length, readdirSync(folder).filter((n) => n.endsWith('.wav')).length)
  assert.match(await (await make({ text: 'x', voice: 'v1' })).text(), /Open Voicebox/)
})
