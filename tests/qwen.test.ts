// The workshop with Qwen, against a stand-in for Ollama.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fake, json, temp } from './helpers.ts'

let asked: any = null, models: { name: string; size: number }[] = [], reply: string[] = []
const ollama = await fake((req, body, res) => {
  if (req.url === '/api/tags') return json(res, { models })
  if (req.url === '/api/ps') return json(res, { models: [] })
  asked = JSON.parse(body.toString())
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' }); reply.forEach((r) => res.write(r)); res.end()
})
after(() => ollama.close())
for (const k of ['ANTHROPIC_API_KEY', 'WORKSHOP_AI', 'QWEN_MODEL', 'YOUTUBE_API_KEY', 'GOOGLE_CLIENT_ID']) delete process.env[k]
Object.assign(process.env, { SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: temp(), VOICE_FOLDER: temp(), TEST_OLLAMA_BASE: ollama.base, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' })
const { app } = await import('../server/app.ts')
const { pickQwen } = await import('../server/qwen.ts')
const ask = async (kind: string) => (await app.request('http://localhost:4310/api/ai/helper', { method: 'POST', headers: { host: 'localhost:4310' }, body: JSON.stringify({ kind, topic: 'slow cooker stew' }) })).json() as Promise<any>
const line = (content: string, x = {}) => JSON.stringify({ message: { content }, ...x }) + '\n'

test('picks the largest Qwen that writes text', () => {
  const list = [{ name: 'llama3:8b', size: 99 }, { name: 'qwen3-vl:32b', size: 50 }, { name: 'qwen3:8b', size: 5 }, { name: 'qwen3:14b', size: 9 }, { name: 'qwen2.5-coder:32b', size: 60 }]
  assert.equal(pickQwen(list), 'qwen3:14b'); assert.equal(pickQwen(list, 'qwen3:8b'), 'qwen3:8b'); assert.equal(pickQwen(list, 'gone'), null); assert.equal(pickQwen([list[0]]), null)
})
test('says so when there is no Qwen, instead of using Claude', async () => {
  assert.equal((await ask('tags')).error.code, 'qwen_missing')
})
test('reads an answer that arrives in broken pieces', async () => {
  models = [{ name: 'qwen3:14b', size: 9 }]
  const all = line('{"tags":["on') + line('e","twö"]}') + line('', { done: true, done_reason: 'stop' })
  reply = [all.slice(0, 20), all.slice(20, 71), all.slice(71)]
  const r = await ask('tags')
  assert.deepEqual(r.tags, ['one', 'twö']); assert.equal(r.sample, false)
  assert.equal(asked.model, 'qwen3:14b'); assert.equal(asked.think, false); assert.deepEqual(asked.format.required, ['tags']); assert.match(asked.messages[1].content, /slow cooker stew/)
})
test('unfinished, broken and failed answers become plain messages', async () => {
  reply = [line('{"tags":["a"', { done: true, done_reason: 'length' })]; assert.match((await ask('tags')).error.message, /too long/)
  reply = [line('nope', { done: true, done_reason: 'stop' })]; assert.match((await ask('tags')).error.message, /unreadable/)
  reply = [JSON.stringify({ error: 'out of memory' })]; assert.match((await ask('tags')).error.message, /out of memory/)
})
