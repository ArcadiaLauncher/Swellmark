// The workshop, coach and thumbnail review with Qwen, against a stand-in for Ollama.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fake, json, temp } from './helpers.ts'

let hang = false, dropped = false
let asked: any = null, models: { name: string; size: number }[] = [], reply: string[] = []
const ollama = await fake((req, body, res) => {
  if (req.url === '/api/tags') return json(res, { models })
  if (req.url === '/api/ps') return json(res, { models: [] })
  asked = JSON.parse(body.toString())
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' }); reply.forEach((r) => res.write(r)); res.on('close', () => { dropped = !res.writableEnded }); if (!hang) res.end()
})
after(() => ollama.close())
for (const k of ['ANTHROPIC_API_KEY', 'WORKSHOP_AI', 'QWEN_MODEL', 'YOUTUBE_API_KEY', 'GOOGLE_CLIENT_ID']) delete process.env[k]
Object.assign(process.env, { SWELLMARK_NO_ENV_FILE: '1', DATA_DIR: temp(), UPLOAD_FOLDER: temp(), VOICE_FOLDER: temp(), TEST_OLLAMA_BASE: ollama.base, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' })
const { app } = await import('../server/app.ts')
const { tidyCaption, tidyTags } = await import('../server/ai.ts')
const { pickEyes, pickQwen } = await import('../server/qwen.ts')
const post = (p: string, body: unknown, x: RequestInit = {}) => app.request(`http://localhost:4310${p}`, { method: 'POST', headers: { host: 'localhost:4310', 'content-type': 'application/json' }, body: JSON.stringify(body), ...x })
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
test('the coach answers in pieces, with the channel data', async () => {
  reply = [line('Make '), line('a follow-up.'), line('', { done: true, done_reason: 'stop' })]
  const r = await post('/api/ai/coach', { messages: [{ role: 'user', text: 'old '.repeat(4900) }, { role: 'assistant', text: 'older answer '.repeat(100) }, { role: 'user', text: 'What next?' }] })
  assert.equal(await r.text(), 'Make a follow-up.')
  assert.equal(asked.model, 'qwen3:14b'); assert.equal(asked.format, undefined); assert.match(asked.messages[0].content, /Never invent/)
  assert.equal(asked.messages.at(-1).content, 'What next?'); assert.ok(!asked.messages.some((m: any) => m.content.startsWith('old ')), 'the oldest message no longer fits')
})
test('leaving the coach stops the model', async () => {
  hang = true; dropped = false; reply = [line('Thinking')]
  const reader = (await post('/api/ai/coach', { messages: [{ role: 'user', text: 'Hi' }] })).body!.getReader()
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'Thinking')
  await reader.cancel(); for (let i = 0; i < 40 && !dropped; i++) await new Promise((r) => setTimeout(r, 25))
  hang = false; assert.ok(dropped)
})
test('thumbnails go to a Qwen that can see', async () => {
  const body = { image: Buffer.from('fake').toString('base64'), type: 'image/png', title: 'Stew' }
  assert.equal(((await (await post('/api/ai/thumbnail', body)).json()) as any).error.code, 'qwen_missing')
  models = [{ name: 'qwen3:14b', size: 9 }, { name: 'qwen3-vl:8b', size: 6 }]; assert.equal(pickEyes(models), 'qwen3-vl:8b')
  reply = [line('Too many words.'), line('', { done: true, done_reason: 'stop' })]
  assert.equal(((await (await post('/api/ai/thumbnail', body)).json()) as any).text, 'Too many words.')
  assert.equal(asked.model, 'qwen3-vl:8b'); assert.equal(asked.messages[1].images.length, 1)
})
test('a change is sent with the last answer, and captions work', async () => {
  reply = [line('{"text":"Shorter #stew"}'), line('', { done: true, done_reason: 'stop' })]
  const r = (await (await post('/api/ai/helper', { kind: 'caption', topic: 'stew', previous: 'A long one', change: 'Shorter' })).json()) as any
  assert.equal(r.text, 'Shorter #stew'); assert.match(asked.messages[1].content, /A long one/); assert.match(asked.messages[1].content, /this change: Shorter/)
})
test('a Short is written without chapters, and its script is timed in seconds', async () => {
  reply = [line('{"text":"Fine"}'), line('', { done: true, done_reason: 'stop' })]
  const wants = async (x: object) => { await post('/api/ai/helper', { topic: 'stew', ...x }); return asked.messages[1].content as string }
  assert.match(await wants({ kind: 'description' }), /"Chapters" block/); assert.match(await wants({ kind: 'script', minutes: 8 }), /about 8 minutes[^]*THE RESULT/)
  assert.match(await wants({ kind: 'description', short: true }), /No chapters or timestamps/); assert.doesNotMatch(asked.messages[1].content, /"Chapters" block|before the chapters/)
  assert.match(await wants({ kind: 'script', short: true, minutes: 70 / 60 }), /about 70 seconds[^]*about 175 of them/); assert.doesNotMatch(asked.messages[1].content, /THE RESULT|section headings in capitals/)
})
test('captions lose hashtags that are whole phrases', () => {
  assert.equal(tidyCaption('Wait for it. #roblox #robloxtycoonmaptutorial #gamedev'), 'Wait for it. #roblox #gamedev')
})
test('tags lose repeats and stay under the limit', () => {
  assert.deepEqual(tidyTags(['#Stew', 'stew', ' ', 'beef <b>']), ['Stew', 'beef b'])
  assert.ok(tidyTags(Array.from({ length: 80 }, (_, i) => `long tag number ${i}`)).join(',').length <= 500)
})
