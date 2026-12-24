// Voiceovers from Voicebox, a free app on this computer. Nothing is sent to the internet.
import { readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Voice, Voiceover, VoiceState } from '../shared/types.ts'
import { AppError, config } from './config.ts'
import { fileInFolder } from './files.ts'

const PACK = 'kokoro' // Voicebox's small ready-made voices
const CLOSED = 'Voicebox is not answering. Open Voicebox, wait until it has loaded, and try again.'

async function ask(where: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const { json, ...rest } = init
  const res = await fetch(config.voiceboxBase + where, { ...(json === undefined ? rest : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) }), signal: AbortSignal.timeout(30_000) })
    .catch(() => { throw new AppError('voicebox_closed', CLOSED, 502) })
  if (res.ok) return res
  const detail = (await res.json().catch(() => null) as { detail?: unknown } | null)?.detail
  throw new AppError('voicebox', `Voicebox answered: ${typeof detail === 'string' ? detail : res.status}`, res.status === 404 ? 404 : 502)
}
const get = async <T>(where: string) => await (await ask(where)).json() as T

interface Profile { id: string; name: string; language: string; voice_type: string; preset_engine: string | null; preset_voice_id: string | null; default_engine: string | null }
interface Model { model_name: string; downloaded: boolean; downloading: boolean }
interface Generation { id: string; text: string; status: string; error: string | null; duration: number | null }

const engineOf = (p: Profile) => p.default_engine ?? p.preset_engine
async function pack() {
  const m = (await get<{ models: Model[] }>('/models/status')).models.find((x) => x.model_name === PACK)
  return m?.downloaded ? 'ready' as const : m?.downloading ? 'downloading' as const : 'missing' as const
}

export async function voiceState(): Promise<VoiceState> {
  const files = await voiceovers()
  try {
    const [profiles, state, presets] = await Promise.all([get<Profile[]>('/profiles'), pack(), get<{ voices: { voice_id: string; name: string; gender: string; language: string }[] }>(`/profiles/presets/${PACK}`)])
    const mine: Voice[] = profiles.map((p) => ({ id: p.id, name: p.name, about: p.voice_type === 'preset' ? 'Ready-made voice' : 'Your own voice', needsPack: engineOf(p) === PACK }))
    const taken = new Set(profiles.map((p) => p.preset_voice_id))
    const more = presets.voices.filter((v) => v.language === 'en' && !taken.has(v.voice_id))
      .map((v): Voice => ({ id: `preset:${v.voice_id}`, name: v.name, about: `${v.voice_id.startsWith('b') ? 'British' : 'American'}, ${v.gender}`, needsPack: true }))
    return { open: true, pack: state, voices: [...mine, ...more], files, folder: config.voiceFolder }
  } catch (e) {
    if (e instanceof AppError && e.code === 'voicebox_closed') return { open: false, pack: 'missing', voices: [], files, folder: config.voiceFolder }
    throw e
  }
}
/** Only runs when the user presses the button: it is a download of a few hundred megabytes. */
export const getPack = async () => { await ask('/models/download', { json: { model_name: PACK } }) }

export async function startVoiceover(text: string, voice: string): Promise<{ id: string }> {
  const script = text.trim()
  if (!script) throw new AppError('empty', 'Write what the voice should say first.')
  if (script.length > 20_000) throw new AppError('too_long', 'Keep one voiceover under 20,000 characters.')
  const profiles = await get<Profile[]>('/profiles')
  const preset = /^preset:([a-z]{2}_[a-z]+)$/.exec(voice)?.[1]
  let p = profiles.find((x) => (preset ? x.preset_voice_id === preset : x.id === voice || x.name.toLowerCase() === voice.toLowerCase()))
  if (!p && !preset) throw new AppError('no_voice', 'That voice is not in Voicebox. Pick another one.', 404)
  if ((!p || engineOf(p) === PACK) && await pack() !== 'ready') throw new AppError('no_pack', 'The ready-made voices are not downloaded yet. Press “Download voices” on the Voiceover page first.', 409)
  if (!p) {
    const name = preset!.slice(3)
    p = await (await ask('/profiles', { json: { name: name[0].toUpperCase() + name.slice(1), language: 'en', voice_type: 'preset', preset_engine: PACK, preset_voice_id: preset, default_engine: PACK } })).json() as Profile
  }
  const g = await (await ask('/generate', { json: { profile_id: p.id, text: script, language: p.language, ...(engineOf(p) ? { engine: engineOf(p) } : {}) } })).json() as Generation
  return { id: g.id }
}

const fileName = (g: Generation) => `${g.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'voiceover'}-${g.id.replace(/\W/g, '').slice(0, 8)}.wav`
/** Voicebox works in the background. Once it is done, the sound is copied to the voiceovers folder. */
export async function checkVoiceover(id: string): Promise<{ done: boolean; file: string | null }> {
  if (!/^[\w-]{1,64}$/.test(id)) throw new AppError('bad_input', 'That is not a voiceover ID.')
  const g = await get<Generation>(`/history/${id}`)
  if (g.status === 'failed' || g.error) throw new AppError('voicebox', `Voicebox could not make this voiceover: ${g.error ?? 'no reason given'}`, 502)
  if (g.status !== 'completed') return { done: false, file: null }
  const file = fileName(g)
  const bytes = Buffer.from(await (await ask(`/audio/${id}`)).arrayBuffer())
  await writeFile(path.join(config.voiceFolder, file), bytes)
  return { done: true, file }
}

export async function voiceovers(): Promise<Voiceover[]> {
  const names = (await readdir(config.voiceFolder)).filter((n) => n.toLowerCase().endsWith('.wav'))
  const all = await Promise.all(names.map(async (name) => { const s = await stat(path.join(config.voiceFolder, name)); return { name, size: s.size, at: s.mtime.toISOString() } }))
  return all.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50)
}
const wav = (name: string) => { if (!name.toLowerCase().endsWith('.wav')) throw new AppError('bad_file', 'That is not a voiceover.'); return fileInFolder(config.voiceFolder, name) }
export const readVoiceover = async (name: string) => readFile(await wav(name))
export const deleteVoiceover = async (name: string) => unlink(await wav(name))
