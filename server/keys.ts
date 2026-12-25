// Saves keys typed in Settings to the .env.local file. Keys go in, but this never sends one back out.
import Anthropic from '@anthropic-ai/sdk'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { AppError, config, ENV_FILE, ROOT, setOutside } from './config.ts'
import { checkBufferKey } from './buffer.ts'
import { checkGoogleClient } from './google.ts'
import { checkTikTokClient } from './tiktok.ts'
import { checkYouTubeKey } from './youtube.ts'

const LABELS = { YOUTUBE_API_KEY: 'YouTube API key', GOOGLE_CLIENT_ID: 'Google client ID', GOOGLE_CLIENT_SECRET: 'Google client secret', ANTHROPIC_API_KEY: 'Claude key', TIKTOK_CLIENT_KEY: 'TikTok client key', TIKTOK_CLIENT_SECRET: 'TikTok client secret', BUFFER_API_KEY: 'Buffer key' }
type KeyName = keyof typeof LABELS

/** Forgives stray spaces, quotes, and a pasted "NAME=" in front. An empty value removes the key. */
const key = (name: KeyName) => z.string().max(1000)
  .transform((v) => v.trim().replace(new RegExp(`^${name}\\s*=\\s*`), '').replace(/^(["'])(.*)\1$/, '$2').trim())
  .refine((v) => v === '' || /^[\w.\-~+/=]{8,400}$/.test(v), `That does not look like a ${LABELS[name]}. Copy it again and paste only the key.`)
/** Buffer does not say what its keys look like, so only text that cannot be a key is stopped here. Buffer decides the rest. */
const bufferKey = z.string().max(5000, 'That is too long for a Buffer key. Copy only the key.')
  .transform((v) => v.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim().replace(/^BUFFER_API_KEY\s*=\s*/, '').replace(/^(["'])(.*)\1$/, '$2').replace(/^(Authorization:\s*)?Bearer\s+/i, '').trim())
  .superRefine((v, c) => {
    const no = (message: string) => c.addIssue({ code: 'custom', message })
    if (!v) return
    if (/^https?:/i.test(v)) no('That is a web address, not the key. On Buffer’s API page, create a key and copy the key itself.')
    else if (/[•●∙·…*]|\.{3}/.test(v)) no('That is the hidden version of the key, with dots or stars in it. Buffer’s copy button gives the full key. If there is none, make a new key and copy it right away.')
    else if (/\s/.test(v)) no('There is a space or a line break in that, so it is more than the key. Copy only the key.')
    else if (!/^[!-~]+$/.test(v) || /["'`#\\]/.test(v)) no('There is a character in that which Swellmark cannot save in a key. Copy it again with Buffer’s copy button.')
    else if (v.length < 8) no('That is too short for a Buffer key. Copy the whole key.')
  })
const input = z.strictObject({
  YOUTUBE_API_KEY: key('YOUTUBE_API_KEY'),
  GOOGLE_CLIENT_ID: key('GOOGLE_CLIENT_ID').refine((v) => v === '' || v.endsWith('.apps.googleusercontent.com'), 'A Google client ID ends in .apps.googleusercontent.com. Check that the ID and secret are not swapped.'),
  GOOGLE_CLIENT_SECRET: key('GOOGLE_CLIENT_SECRET'),
  ANTHROPIC_API_KEY: key('ANTHROPIC_API_KEY'),
  TIKTOK_CLIENT_KEY: key('TIKTOK_CLIENT_KEY'),
  TIKTOK_CLIENT_SECRET: key('TIKTOK_CLIENT_SECRET'),
  BUFFER_API_KEY: bufferKey,
  CLAUDE_MONTHLY_LIMIT_USD: z.string().trim().regex(/^\d{1,5}(\.\d{1,2})?$/, 'Enter the monthly limit as a number of dollars, such as 5.'),
  SCORES_IN_LIVE_MODE: z.enum(['on', 'off']),
  WORKSHOP_AI: z.enum(['qwen', 'claude']),
}).partial()

export const savedKeys = (): Record<KeyName, boolean> => ({
  YOUTUBE_API_KEY: Boolean(config.youtubeKey), GOOGLE_CLIENT_ID: Boolean(config.googleClientId),
  GOOGLE_CLIENT_SECRET: Boolean(config.googleClientSecret), ANTHROPIC_API_KEY: Boolean(config.anthropicKey),
  TIKTOK_CLIENT_KEY: Boolean(config.tiktokKey), TIKTOK_CLIENT_SECRET: Boolean(config.tiktokSecret), BUFFER_API_KEY: Boolean(config.bufferKey),
})

async function checkClaudeKey(apiKey: string) {
  try { await new Anthropic({ apiKey, maxRetries: 1, timeout: 20_000 }).models.list({ limit: 1 }) } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AppError('key_refused', 'Claude does not accept that key. Copy it again from the Claude Console.')
    throw new AppError('offline', 'Could not reach Claude to check the key, so it was not saved. Check your internet connection and try again.', 502)
  }
}

/** Checks new keys with Google, Claude, TikTok or Buffer, then writes them. Other lines in the file stay as they are. */
export async function saveKeys(raw: unknown) {
  const v = input.parse(raw)
  const names = Object.keys(v) as (keyof typeof v)[]
  if (!names.length) throw new AppError('empty', 'Paste a key first.')
  for (const n of names) if (setOutside(n)) throw new AppError('set_outside', `${n} is already set in Windows, and that wins over a value saved here. Remove it from Windows' environment variables, then restart Swellmark.`, 409)
  if (v.GOOGLE_CLIENT_ID !== undefined || v.GOOGLE_CLIENT_SECRET !== undefined) {
    const id = v.GOOGLE_CLIENT_ID ?? config.googleClientId
    const secret = v.GOOGLE_CLIENT_SECRET ?? config.googleClientSecret
    if (Boolean(id) !== Boolean(secret)) throw new AppError('bad_input', 'Google sign-in needs both the client ID and the client secret.')
    if (id) await checkGoogleClient(id, secret)
  }
  if (v.TIKTOK_CLIENT_KEY !== undefined || v.TIKTOK_CLIENT_SECRET !== undefined) {
    const id = v.TIKTOK_CLIENT_KEY ?? config.tiktokKey
    const secret = v.TIKTOK_CLIENT_SECRET ?? config.tiktokSecret
    if (Boolean(id) !== Boolean(secret)) throw new AppError('bad_input', 'TikTok needs both the client key and the client secret.')
    if (id) await checkTikTokClient(id, secret)
  }
  if (v.YOUTUBE_API_KEY) await checkYouTubeKey(v.YOUTUBE_API_KEY)
  if (v.BUFFER_API_KEY) await checkBufferKey(v.BUFFER_API_KEY)
  if (v.ANTHROPIC_API_KEY) await checkClaudeKey(v.ANTHROPIC_API_KEY)

  const lines: Record<string, string> = { ...v }
  if (v.YOUTUBE_API_KEY || v.GOOGLE_CLIENT_ID) lines.DEMO_MODE = 'off' // a new key is for real data
  const example = path.join(ROOT, '.env.example')
  let text = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8') : existsSync(example) ? readFileSync(example, 'utf8') : ''
  for (const [name, value] of Object.entries(lines)) {
    const old = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=.*$`, 'gm')
    let done = false
    text = text.replace(old, () => { const first = !done; done = true; return first ? `${name}=${value}` : '' })
    if (!done) text += `${text && !text.endsWith('\n') ? '\n' : ''}${name}=${value}\n`
  }
  // Written beside the old file, then swapped in, so a crash cannot leave half a file.
  writeFileSync(`${ENV_FILE}.tmp`, text, { mode: 0o600 })
  renameSync(`${ENV_FILE}.tmp`, ENV_FILE)
}
