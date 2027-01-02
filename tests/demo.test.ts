import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { temp } from './helpers.ts'

const env = { SWELLMARK_NO_ENV_FILE: '1', DEMO_MODE: 'on', DATA_DIR: temp(), UPLOAD_FOLDER: temp(), VOICE_FOLDER: temp() }
Object.assign(process.env, env, { TEST_OLLAMA_BASE: 'http://127.0.0.1:9' }) // no Ollama: the workshop shows templates
const { app } = await import('../server/app.ts')
const req = (p: string, init: RequestInit = {}) => app.request(`http://localhost:4310${p}`, { ...init, headers: { host: 'localhost:4310' } })
const get = async (p: string) => { const r = await req(p); assert.equal(r.status, 200, p); return r.json() as Promise<any> }

test('every sample screen has data', async () => {
  const k = await get('/api/keyword?q=beef%20stew')
  assert.ok(k.scores.overall >= 0 && k.videos.length > 10 && k.related.length > 3)
  const v = await get(`/api/video?id=${encodeURIComponent(k.videos[0].id)}`)
  assert.equal(v.video.title, k.videos[0].title); assert.ok(v.video.scores.multiple > 0)
  assert.ok((await get('/api/standouts')).length > 0)
  assert.equal((await get('/api/tracked')).length, 3)
  assert.equal((await get('/api/dashboard')).analytics.days.length, 28)
  assert.ok((await get('/api/audit')).audit.findings.length >= 8)
  assert.ok((await get('/api/timing?tz=Europe/London')).timing.best.length > 0)
  assert.ok((await get('/api/trending')).length > 0 && (await get('/api/trending?topic=obby')).length > 0)
  assert.match(await (await req(`/demo/thumb/${encodeURIComponent(k.videos[0].id)}.svg`)).text(), /^<svg/)
})
test('the extension gets a labelled sample for a real video ID', async () => {
  const r = await (await app.request('http://localhost:4310/api/ext/video?id=dQw4w9WgXcQ', { headers: { host: 'localhost:4310', 'x-swellmark-extension': '1' } })).json() as any
  assert.equal(r.demo, true); assert.match(r.video.id, /^demo-/)
})
test('no two sample searches crash on odd input', async () => {
  for (const q of ['日本 料理', 'c++', "don't", '#shorts', 'a'.repeat(300)]) await get(`/api/keyword?q=${encodeURIComponent(q)}`)
  assert.equal((await req('/api/keyword?q=%20')).status, 400)
  assert.equal((await req('/api/video?id=nonsense')).status, 400)
})

test('Claude can use the tools over the real connection', async () => {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', 'server/mcp.ts'], env: { ...process.env as Record<string, string>, ...env, DATA_DIR: temp() } }))
  after(() => client.close())
  const { tools } = await client.listTools()
  assert.equal(tools.length, 25)
  assert.equal(tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name).sort().join(), 'change_scheduled_tiktok,make_voiceover,post_tiktok,save_tiktok,track_channel,upload_video,voiceover_status')
  assert.equal(client.getServerVersion()?.version, JSON.parse(readFileSync('package.json', 'utf8')).version)
  for (const [name, args] of [['swellmark_status', {}], ['research_keyword', { keyword: 'obby' }], ['my_channel', {}], ['audit_channel', {}], ['best_time_to_post', {}], ['find_standouts', {}], ['list_tracked_channels', {}], ['trending_videos', { topic: 'obby' }], ['list_upload_files', {}], ['post_status', {}]] as const) {
    const r = await client.callTool({ name, arguments: args }) as any
    assert.ok(!r.isError, `${name}: ${r.content[0].text}`); assert.match(r.content[0].text, /SAMPLE DATA/)
  }
  const data = async (name: string) => JSON.parse((await client.callTool({ name, arguments: {} }) as any).content[0].text).data
  const time = (await data('best_time_to_post')).best[0]; assert.match(time.when, /^\w+day, /); assert.ok(time.swellmark_estimates.times_usual_views >= 1.1)
  const check = await data('audit_channel'); assert.ok(check.swellmark_estimates.audit_score > 0 && check.to_do.every((f: any) => f.next) && !('thumb' in check))
  const missing = await client.callTool({ name: 'upload_video', arguments: { file: 'x.mp4', title: 'x', made_for_kids: false, short: true } }) as any
  assert.ok(missing.isError)
})
