// Qwen, run by the free Ollama app on this computer. Nothing is sent to the internet and nothing costs money.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { QwenState } from '../shared/types.ts'
import { AppError, config } from './config.ts'

const get = async (p: string) => (await fetch(config.ollamaBase + p, { signal: AbortSignal.timeout(3000) })).json()

/** The largest installed Qwen that writes text. Picture, code and search versions are skipped. */
export function pickQwen(models: { name: string; size: number }[], wanted = '') {
  if (wanted) return models.find((m) => m.name === wanted || m.name === `${wanted}:latest`)?.name ?? null
  return models.filter((m) => /(^|\/)qwen/i.test(m.name) && !/vl|coder|embed|rerank|audio|omni/i.test(m.name)).sort((a, b) => b.size - a.size)[0]?.name ?? null
}
/** The largest installed Qwen that can look at pictures. */
export const pickEyes = (models: { name: string; size: number }[]) => models.filter((m) => /(^|\/)qwen[\w.]*-?vl/i.test(m.name)).sort((a, b) => b.size - a.size)[0]?.name ?? null
function program() {
  if (config.ollamaTest || process.platform !== 'win32') return null
  const dirs = [...(process.env.PATH ?? '').split(';').filter((d) => path.isAbsolute(d)), path.join(process.env.LOCALAPPDATA ?? 'C:\\', 'Programs', 'Ollama')]
  return dirs.map((d) => path.join(d, 'ollama.exe')).find((f) => existsSync(f)) ?? null
}
export async function qwenState(): Promise<QwenState> {
  try {
    const models = ((await get('/api/tags')) as { models?: { name: string; size: number }[] }).models ?? []
    const model = pickQwen(models, config.qwenModel), eyes = pickEyes(models)
    const running = ((await get('/api/ps')) as { models?: { name: string }[] }).models?.map((m) => m.name) ?? []
    return { state: model ? 'ready' : 'no_model', model, eyes, loaded: model !== null && running.includes(model), eyesLoaded: eyes !== null && running.includes(eyes) }
  } catch { return { state: program() ? 'closed' : 'missing', model: null, eyes: null, loaded: false, eyesLoaded: false } }
}

// --- Starting Ollama when it is closed ---
let ours: ChildProcess | null = null
process.on('exit', () => { if (ours?.pid) spawnSync('taskkill', ['/pid', String(ours.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }) })
let starting: Promise<QwenState> | null = null
async function start(): Promise<QwenState> {
  // Ollama has no use for the user's keys, so it does not get them.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(YOUTUBE_|GOOGLE_|ANTHROPIC_|TIKTOK_|ELECTRON_|CLAUDE)/i.test(k)))
  const child = ours = spawn(program()!, ['serve'], { env, windowsHide: true, stdio: 'ignore' })
  child.on('error', (e) => console.error('Ollama could not start:', e.message)).on('exit', () => { if (ours === child) ours = null })
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500))
    const s = await qwenState()
    if (s.state !== 'closed') return s
  }
  throw new AppError('qwen_closed', 'Ollama did not start. Open it yourself, then try again.', 502)
}

export interface QwenMessage { role: 'system' | 'user' | 'assistant'; content: string; images?: string[] }
/** Sends Qwen's answer in pieces as it is written. Ending the signal stops the model too. */
export async function* streamQwen(messages: QwenMessage[], o: { eyes?: boolean; format?: unknown; temperature?: number; signal?: AbortSignal } = {}): AsyncGenerator<string> {
  let s = await qwenState()
  if (s.state === 'closed') s = await (starting ??= start().finally(() => { starting = null }))
  if (s.state === 'missing') throw new AppError('qwen_missing', 'Qwen needs Ollama, a free app. Install it from ollama.com, or choose Claude in Settings.', 409)
  const model = o.eyes ? s.eyes : s.model
  if (!model) throw new AppError('qwen_missing', o.eyes ? 'Looking at pictures needs one more Qwen model. Run "ollama pull qwen3-vl:8b" once, or choose Claude in Settings.' : config.qwenModel ? `Ollama does not have ${config.qwenModel}. Change QWEN_MODEL in the keys file.` : 'Ollama has no Qwen model yet. Run "ollama pull qwen3:14b" once, or choose Claude in Settings.', 409)
  const stop = AbortSignal.any([AbortSignal.timeout(20 * 60_000), ...(o.signal ? [o.signal] : [])])
  let end = ''
  try {
    const res = await fetch(`${config.ollamaBase}/api/chat`, {
      method: 'POST', signal: stop,
      body: JSON.stringify({ model, stream: true, think: false, keep_alive: '10m', ...(o.format ? { format: o.format } : {}), options: { num_ctx: 16_384, temperature: o.temperature ?? 0.7 }, messages }),
    })
    if (!res.ok || !res.body) throw new AppError('qwen', `Ollama answered with an error: ${((await res.json().catch(() => null)) as { error?: string } | null)?.error?.slice(0, 200) ?? res.status}`, 502)
    let rest = ''
    const read = (line: string) => {
      if (!line.trim()) return ''
      const j = JSON.parse(line) as { message?: { content?: string }; done_reason?: string; error?: string }
      if (j.error) throw new AppError('qwen', `Ollama stopped: ${j.error.slice(0, 200)}`, 502)
      end = j.done_reason ?? end
      return j.message?.content ?? ''
    }
    for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + part).split('\n')
      rest = lines.pop()!
      const text = lines.map(read).join('')
      if (text) yield text
    }
    const last = read(rest)
    if (last) yield last
  } catch (e) {
    if (e instanceof AppError) throw e
    if (o.signal?.aborted) throw new AppError('stopped', 'Stopped.')
    console.error('Qwen:', e)
    throw new AppError('qwen', 'The connection to Ollama dropped. Try again.', 502)
  }
  if (end === 'length') throw new AppError('qwen', 'The answer got too long for Qwen. Ask for something shorter.', 502)
}

/** Asks Qwen for an answer in the given shape. */
export async function askQwen<T>(shape: z.ZodType<T>, system: string, prompt: string, signal?: AbortSignal): Promise<T> {
  let text = ''
  for await (const t of streamQwen([{ role: 'system', content: system }, { role: 'user', content: prompt }], { format: z.toJSONSchema(shape), signal })) text += t
  try { return shape.parse(JSON.parse(text)) } catch { throw new AppError('qwen', 'Qwen sent back something unreadable. Try again.', 502) }
}
