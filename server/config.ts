import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
/** Where keys, data and videos live. The desktop app sets this to the Swellmark folder in the user's profile. */
export const HOME = process.env.SWELLMARK_HOME || ROOT
export const ENV_FILE = path.join(HOME, '.env.local')
const before = new Set(Object.keys(process.env))
if (!process.env.SWELLMARK_NO_ENV_FILE && existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
const fromFile = Object.keys(process.env).filter((k) => !before.has(k))
/** True when a value comes from Windows or the terminal, which wins over the file. */
export const setOutside = (k: string) => before.has(k)
/** Before a restart: a new copy inherits these values, and inherited values would win over the edited file. */
export const forgetEnvFile = () => { for (const k of fromFile) delete process.env[k] }

const env = (k: string) => process.env[k]?.trim() ?? ''
const on = (k: string) => /^(on|true|1|yes)$/i.test(env(k))

const youtubeKey = env('YOUTUBE_API_KEY')
// Either a YouTube key or a Google sign-in can read YouTube.
const demo = on('DEMO_MODE') || !(youtubeKey || (env('GOOGLE_CLIENT_ID') && env('GOOGLE_CLIENT_SECRET')))

export const config = {
  port: Number(env('PORT')) || 4310,
  youtubeKey,
  demo,
  /** Google's rules allow custom scores on real data only after approval, so they start off. */
  scores: demo || on('SCORES_IN_LIVE_MODE'),
  googleClientId: env('GOOGLE_CLIENT_ID'),
  googleClientSecret: env('GOOGLE_CLIENT_SECRET'),
  anthropicKey: env('ANTHROPIC_API_KEY'),
  tiktokKey: env('TIKTOK_CLIENT_KEY'),
  tiktokSecret: env('TIKTOK_CLIENT_SECRET'),
  bufferKey: env('BUFFER_API_KEY'),
  claude: Boolean(env('ANTHROPIC_API_KEY')) || env('CLAUDE_AUTH').toLowerCase() === 'profile',
  /** Who writes, coaches and reviews thumbnails. The setting is named after the workshop, where it began. Qwen runs on this computer and is free. */
  ai: env('WORKSHOP_AI').toLowerCase() === 'claude' ? 'claude' as const : 'qwen' as const,
  qwenModel: env('QWEN_MODEL'),
  claudeModel: 'claude-opus-5-6',
  claudeLimitUsd: env('CLAUDE_MONTHLY_LIMIT_USD') ? Number(env('CLAUDE_MONTHLY_LIMIT_USD')) || 0 : 5,
  dataDir: path.resolve(HOME, env('DATA_DIR') || 'data'),
  uploadFolder: path.resolve(HOME, env('UPLOAD_FOLDER') || 'videos'),
  voiceFolder: path.resolve(HOME, env('VOICE_FOLDER') || 'voiceovers'),
  desktop: on('SWELLMARK_DESKTOP'),
  /** Connects Claude Code to the installed app. It runs the app's own program file as plain Node, so nothing else is needed. */
  claudeCommand: on('SWELLMARK_DESKTOP') ? `claude mcp add --scope user swellmark -e ELECTRON_RUN_AS_NODE=1 -- "${process.execPath}" "${path.join(ROOT, 'desktop-dist', 'mcp.mjs')}"` : null,
  /** False when the desktop app could not open its port, so Google sign-in and the extension cannot reach it. */
  listening: true,
  // Only tests change these.
  apiBase: env('TEST_GOOGLE_BASE') || 'https://www.googleapis.com',
  oauthBase: env('TEST_GOOGLE_BASE') || 'https://oauth2.googleapis.com',
  tiktokBase: env('TEST_TIKTOK_BASE') || 'https://open.tiktokapis.com',
  tiktokShortBase: env('TEST_TIKTOK_BASE'),
  bufferBase: env('TEST_BUFFER_BASE') || 'https://api.buffer.com',
  bufferUploadBase: env('TEST_BUFFER_BASE') || 'https://uploads.buffer.com',
  voiceboxBase: env('TEST_VOICEBOX_BASE') || 'http://127.0.0.1:17493',
  ollamaBase: env('TEST_OLLAMA_BASE') || 'http://127.0.0.1:11434',
  ollamaTest: Boolean(env('TEST_OLLAMA_BASE')),
  analyticsBase: env('TEST_GOOGLE_BASE') || 'https://youtubeanalytics.googleapis.com',
}
mkdirSync(config.dataDir, { recursive: true })
mkdirSync(config.uploadFolder, { recursive: true })
mkdirSync(config.voiceFolder, { recursive: true })

export class AppError extends Error {
  constructor(public code: string, message: string, public status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502 = 400) { super(message) }
}
