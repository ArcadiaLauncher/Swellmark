// TikTok, through its official APIs only. TikTok has no public search for apps, so searching opens TikTok itself
// and the videos worth keeping are saved here by link. The user's own followers and video numbers come from its Display API. Uploads go to the user's TikTok inbox as drafts.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { open, stat } from 'node:fs/promises'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { hashtagsIn, nextPiece, scoreVideo, tiktokPieces } from '../shared/metrics.ts'
import type { SavedTikTok, TikTokAccount, TikTokDraft, TikTokVideo } from '../shared/types.ts'
import { AppError, config } from './config.ts'
import { fileInFolder } from './files.ts'

// Its own file, because nothing here is sample data: it must survive the switch from sample to real YouTube data.
const db = new DatabaseSync(path.join(config.dataDir, 'tiktok.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 4000;
  CREATE TABLE IF NOT EXISTS sign_in (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS saved (id TEXT PRIMARY KEY, record TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, publish_id TEXT NOT NULL, url TEXT NOT NULL, record TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS mine (id INTEGER PRIMARY KEY CHECK (id = 1), owner TEXT NOT NULL, value TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS followers (owner TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (owner, day));
`)
db.prepare('DELETE FROM drafts WHERE at < ?').run(Date.now() - 29 * 86_400_000)

// --- Search and saved videos ---
export const searchUrl = (q: string) => `https://www.tiktok.com/search/video?${new URLSearchParams({ q: q.trim().slice(0, 100) })}`

const parse = (link: string) => {
  const m = /^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([\w.-]{1,40})\/(?:video|photo)\/(\d{8,25})(?:[/?#]|$)/i.exec(link.trim())
  return m && { author: m[1], id: m[2] }
}
/** Share links such as vm.tiktok.com/abc only point at the real address, so ask TikTok where they lead. */
async function resolve(link: string) {
  const short = /^(?:https?:\/\/)?((?:vm|vt)\.tiktok\.com|(?:www\.)?tiktok\.com\/t)\/([\w-]{4,30})\/?(?:[?#].*)?$/i.exec(link.trim())
  if (!short) return parse(link)
  const res = await fetch(`${config.tiktokShortBase || `https://${short[1].toLowerCase()}`}/${short[2]}/`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
    .catch(() => { throw new AppError('offline', 'Could not reach TikTok to open that short link. Paste the full link instead.', 502) })
  return parse(res.headers.get('location') ?? '')
}
export const savedTikToks = () => (db.prepare('SELECT record FROM saved ORDER BY at DESC').all() as { record: string }[]).map((r) => JSON.parse(r.record) as SavedTikTok)
export async function saveTikTok(link: string, note = ''): Promise<SavedTikTok> {
  const v = await resolve(link)
  if (!v) throw new AppError('bad_link', 'That does not look like a link to one TikTok video. In TikTok, press Share, then Copy link.')
  const rec: SavedTikTok = { ...v, url: `https://www.tiktok.com/@${v.author}/video/${v.id}`, note: note.trim().slice(0, 500), savedAt: new Date().toISOString() }
  db.prepare('INSERT OR REPLACE INTO saved VALUES (?, ?, ?)').run(rec.id, JSON.stringify(rec), Date.now())
  return rec
}
export const dropTikTok = (id: string) => { db.prepare('DELETE FROM saved WHERE id = ?').run(id) }

// --- Sign-in ---
interface Tokens { access: string; refresh: string; expires: number; name: string | null; /** What the user allowed. Missing in sign-ins from before 0.9, which could only send drafts. */ scope?: string }
const STATS = ['user.info.stats', 'video.list'], DRAFTS = ['video.upload']
/** TikTok refuses the whole sign-in when the developer app lacks one of these, so each half can also be asked for alone. */
const SCOPES = { all: [...STATS, ...DRAFTS], stats: STATS, drafts: DRAFTS }
export type TikTokWant = keyof typeof SCOPES
export const tiktokWant = (s: string | null | undefined): TikTokWant => (s === 'stats' || s === 'drafts' ? s : 'all')
const allows = (t: Tokens | null, need: string[]) => { const has = (t?.scope ?? 'video.upload').split(/[,\s]+/); return t !== null && need.every((s) => has.includes(s)) }
const redirect = () => `http://127.0.0.1:${config.port}/auth/tiktok/callback`
/** Goes up with every sign-in and sign-out, so numbers still loading for the old account are dropped. */
let account = 0
const pending = new Map<string, { verifier: string; at: number }>()
const tokens = () => { const r = db.prepare('SELECT value FROM sign_in').get() as { value: string } | undefined; return r ? JSON.parse(r.value) as Tokens : null }
const keep = (t: Tokens | null) => { if (t) db.prepare('INSERT OR REPLACE INTO sign_in VALUES (1, ?)').run(JSON.stringify(t)); else db.exec('DELETE FROM sign_in') }

export const tiktokConfigured = () => Boolean(config.tiktokKey && config.tiktokSecret)
export const tiktokStatus = () => { const t = tokens(); return { configured: tiktokConfigured(), connected: tiktokConfigured() && t !== null, name: t?.name ?? null, stats: tiktokConfigured() && allows(t, STATS), drafts: tiktokConfigured() && allows(t, DRAFTS) } }

export function tiktokSignInUrl(want: TikTokWant = 'all') {
  if (!tiktokConfigured()) throw new AppError('tiktok_not_set_up', 'Add your TikTok client key and client secret in Settings first.')
  const verifier = randomBytes(48).toString('base64url')
  const state = randomBytes(16).toString('hex')
  for (const [k, v] of pending) if (Date.now() - v.at > 600_000) pending.delete(k)
  pending.set(state, { verifier, at: Date.now() })
  // TikTok's desktop sign-in wants the challenge in hex, unlike the base64url everyone else uses.
  return `https://www.tiktok.com/v2/auth/authorize/?${new URLSearchParams({
    client_key: config.tiktokKey, scope: ['user.info.basic', ...SCOPES[want]].join(','), response_type: 'code', redirect_uri: redirect(), state,
    code_challenge: createHash('sha256').update(verifier).digest('hex'), code_challenge_method: 'S256',
  })}`
}

type TokenReply = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string }
async function oauth(where: 'token' | 'revoke', body: Record<string, string>): Promise<TokenReply> {
  // The type is set by hand: fetch would add ";charset=UTF-8", and TikTok then calls every request malformed.
  const res = await fetch(`${config.tiktokBase}/v2/oauth/${where}/`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(20_000) })
    .catch(() => { throw new AppError('offline', 'Could not reach TikTok. Check your internet connection and try again.', 502) })
  return await res.json().catch(() => ({})) as TokenReply
}
/** Asks TikTok for an app-only token. TikTok gives those only to some apps and refuses the rest in several ways, so only `invalid_client` proves the key or secret is wrong. Anything else is saved, and signing in is the real test. */
export async function checkTikTokClient(key: string, secret: string) {
  const r = await oauth('token', { client_key: key, client_secret: secret, grant_type: 'client_credentials' })
  if (r.error === 'invalid_client') throw new AppError('key_refused', 'TikTok does not accept that client key and secret together. On the TikTok developer site, switch the app to Sandbox, then copy both again from there. The Sandbox has its own key and secret.')
}
async function tokenCall(body: Record<string, string>, before: Tokens | null): Promise<Tokens> {
  const r = await oauth('token', { client_key: config.tiktokKey, client_secret: config.tiktokSecret, ...body })
  if (!r.access_token || !r.refresh_token) throw new AppError('tiktok_sign_in', `TikTok refused the sign-in (${r.error_description ?? r.error ?? 'no reason given'}). Connect again in Settings.`, 401)
  const t = { access: r.access_token, refresh: r.refresh_token, expires: Date.now() + (r.expires_in ?? 7200) * 1000, name: before?.name ?? null, scope: r.scope ?? before?.scope }
  keep(t)
  return t
}
export async function finishTikTokSignIn(code: string, state: string) {
  const p = pending.get(state)
  pending.delete(state)
  if (!p) throw new AppError('tiktok_sign_in', 'That sign-in link is no longer valid. Start again from Settings.')
  const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect(), code_verifier: p.verifier }, null)
  const me = await call<{ user?: { display_name?: string } }>('/v2/user/info/?fields=open_id,display_name', t.access).catch(() => null) // the name is only for show
  account++; loading = null; db.exec('DELETE FROM mine') // it may be another account now
  if (me?.user?.display_name) keep({ ...t, name: me.user.display_name })
}
let refreshing: Promise<string> | null = null
async function accessToken(): Promise<string> {
  const t = tokens()
  if (!t || !tiktokConfigured()) throw new AppError('tiktok_not_connected', 'Connect TikTok in Settings first.', 401)
  if (t.expires - Date.now() > 60_000) return t.access
  refreshing ??= tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh }, t).then((n) => n.access, (e) => {
    // TikTok swaps the refresh token each time. The app and Claude's tools share it, so the other one may have just done this.
    const now = tokens()
    if (now && now.refresh !== t.refresh) return now.access
    if (e instanceof AppError && e.code === 'tiktok_sign_in') keep(null)
    throw e
  }).finally(() => { refreshing = null })
  return refreshing
}
export async function disconnectTikTok() {
  const t = tokens()
  keep(null)
  account++; loading = null; db.exec('DELETE FROM mine; DELETE FROM followers')
  if (t && tiktokConfigured()) await oauth('revoke', { client_key: config.tiktokKey, client_secret: config.tiktokSecret, token: t.access }).catch(() => {})
}

const REASONS: Record<string, string> = {
  spam_risk_too_many_pending_share: 'You have 5 unposted drafts from the last 24 hours, which is TikTok’s limit. Post or delete some in TikTok, or wait a day.',
  scope_not_authorized: 'TikTok has not allowed this app to send videos. Add the video.upload permission on the TikTok developer site, then connect again in Settings.',
  access_token_invalid: 'Your TikTok sign-in has ended. Connect again in Settings.',
  rate_limit_exceeded: 'TikTok is getting too many requests. Wait a minute and try again.',
  file_format_check_failed: 'TikTok does not accept this file type. Use MP4, MOV or WebM.',
  duration_check_failed: 'The video is too long or too short for your TikTok account.',
  frame_rate_check_failed: 'TikTok needs between 23 and 60 frames per second.',
  picture_size_check_failed: 'The picture is too small or too large for TikTok.',
  auth_removed: 'Swellmark’s access was removed in TikTok. Connect again in Settings.',
}
async function call<T>(where: string, token: string, body?: unknown): Promise<T> {
  const res = await fetch(`${config.tiktokBase}${where}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': where.startsWith('/v2/post/') ? 'application/json; charset=UTF-8' : 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000) })
    .catch(() => { throw new AppError('offline', 'Could not reach TikTok. Check your internet connection and try again.', 502) })
  const r = await res.json().catch(() => null) as { data?: T; error?: { code?: string; message?: string } } | null
  const code = r?.error?.code ?? (res.ok ? 'ok' : String(res.status))
  if (code === 'scope_not_authorized' && !where.startsWith('/v2/post/')) throw new AppError('tiktok_stats_off', STATS_OFF, 403)
  if (code !== 'ok' || !r?.data) throw new AppError('tiktok', REASONS[code] ?? `TikTok answered: ${r?.error?.message || code}`, res.status === 401 ? 401 : res.status === 429 ? 429 : 502)
  return r.data
}

// --- The user's own account ---
const STATS_OFF = 'TikTok has not shared your numbers yet. Add user.info.stats and video.list on the TikTok developer site, then sign in again in Settings.'
const FRESH = 10 * 60_000
interface RawVideo { id: string; title?: string; video_description?: string; create_time: number; cover_image_url?: string; share_url?: string; duration?: number; view_count?: number; like_count?: number; comment_count?: number; share_count?: number }
interface RawUser { open_id: string; display_name?: string; avatar_url?: string; follower_count?: number; likes_count?: number; video_count?: number }
const web = (u: string | undefined) => (u && /^https:\/\//.test(u) ? u : '')

function toVideo(v: RawVideo, name: string): TikTokVideo {
  const caption = (v.video_description || v.title || '').trim()
  return {
    id: v.id, title: caption || 'No caption', description: caption, tags: hashtagsIn(caption), channelId: '', channelTitle: name,
    // Every TikTok counts as the same kind, so long and short ones are compared with each other.
    publishedAt: new Date(v.create_time * 1000).toISOString(), durationSec: v.duration ?? 0, isShort: true,
    views: v.view_count ?? null, likes: v.like_count ?? null, comments: v.comment_count ?? null, shares: v.share_count ?? null,
    thumb: web(v.cover_image_url), hd: true, captions: false, url: web(v.share_url), scores: null,
  }
}
type Mine = Omit<TikTokAccount, 'days'>
const cached = () => db.prepare('SELECT owner, value, at FROM mine').get() as { owner: string; value: string; at: number } | undefined
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Followers, likes and the newest 100 public videos. */
async function fetchMine() {
  const from = account
  const token = await accessToken()
  const { user } = await call<{ user: RawUser }>('/v2/user/info/?fields=open_id,display_name,avatar_url,follower_count,likes_count,video_count', token)
  const name = user.display_name ?? 'Your TikTok', raw = new Map<string, RawVideo>()
  let cursor: number | undefined
  for (let page = 0; page < 5; page++) {
    const r = await call<{ videos?: RawVideo[]; cursor?: number; has_more?: boolean }>('/v2/video/list/?fields=id,title,video_description,create_time,cover_image_url,share_url,duration,view_count,like_count,comment_count,share_count', token, { max_count: 20, ...(cursor ? { cursor } : {}) })
    for (const v of r.videos ?? []) raw.set(v.id, v)
    if (!r.has_more || !r.cursor || r.cursor === cursor) break
    cursor = r.cursor
  }
  const mine: Mine = { name, avatar: web(user.avatar_url), followers: user.follower_count ?? null, likes: user.likes_count ?? null, videoCount: user.video_count ?? null, videos: [...raw.values()].map((v) => toVideo(v, name)), fetchedAt: new Date().toISOString() }
  if (from !== account) throw new AppError('tiktok', 'Your TikTok sign-in changed while the numbers were loading. Try again.', 409)
  db.prepare('INSERT OR REPLACE INTO mine VALUES (1, ?, ?, ?)').run(user.open_id, JSON.stringify(mine), Date.now())
  if (mine.followers !== null) db.prepare('INSERT OR REPLACE INTO followers VALUES (?, ?, ?)').run(user.open_id, today(), mine.followers)
}
let loading: Promise<void> | null = null
/** Real data, also while YouTube shows sample data. Asks TikTok at most every 10 minutes. */
export async function myTikTok(): Promise<TikTokAccount> {
  const s = tiktokStatus()
  if (!s.connected) throw new AppError('tiktok_not_connected', 'Connect TikTok in Settings first.', 401)
  if (!s.stats) throw new AppError('tiktok_stats_off', STATS_OFF, 403)
  if (Date.now() - (cached()?.at ?? 0) > FRESH) {
    const mine = loading ??= fetchMine()
    try { await mine } finally { if (loading === mine) loading = null }
  }
  const c = cached()
  if (!c) throw new AppError('tiktok_not_connected', 'Connect TikTok in Settings first.', 401)
  const mine = JSON.parse(c.value) as Mine
  const days = (db.prepare('SELECT day, count FROM followers WHERE owner = ? ORDER BY day DESC LIMIT 90').all(c.owner) as { day: string; count: number }[]).reverse().map((d) => ({ date: d.day, followers: d.count }))
  return { ...mine, videos: mine.videos.map((v) => ({ ...v, scores: config.scores ? scoreVideo(v, mine.videos) : null })), days }
}

// --- Drafts ---
export const TIKTOK_EXT = ['.mp4', '.mov', '.webm']
type Row = { publish_id: string; url: string; record: string }
const load = (id: string) => {
  const r = db.prepare('SELECT publish_id, url, record FROM drafts WHERE id = ?').get(id) as Row | undefined
  if (!r) throw new AppError('no_upload', 'That TikTok upload was not found.', 404)
  return { publishId: r.publish_id, url: r.url, rec: JSON.parse(r.record) as TikTokDraft }
}
const save = (rec: TikTokDraft) => { db.prepare('UPDATE drafts SET record = ? WHERE id = ?').run(JSON.stringify(rec), rec.id); return rec }
export const tiktokDrafts = () => (db.prepare('SELECT record FROM drafts ORDER BY at DESC LIMIT 50').all() as { record: string }[]).map((r) => JSON.parse(r.record) as TikTokDraft)

export async function startDraft(file: { name: string; size: number }): Promise<TikTokDraft> {
  const ext = path.extname(file.name).toLowerCase()
  if (!TIKTOK_EXT.includes(ext)) throw new AppError('not_video', 'TikTok accepts MP4, MOV and WebM files.')
  if (!file.size) throw new AppError('empty_file', 'That file is empty.')
  if (file.size > 4 * 1024 ** 3) throw new AppError('too_big', 'TikTok allows files up to 4 GB.')
  const { piece, count } = tiktokPieces(file.size)
  const d = await call<{ publish_id: string; upload_url: string }>('/v2/post/publish/inbox/video/init/', await accessToken(), { source_info: { source: 'FILE_UPLOAD', video_size: file.size, chunk_size: piece, total_chunk_count: count } })
  const rec: TikTokDraft = { id: randomUUID(), fileName: path.basename(file.name), size: file.size, received: 0, piece, count, status: 'uploading', error: null, createdAt: new Date().toISOString() }
  db.prepare('INSERT INTO drafts VALUES (?, ?, ?, ?, ?)').run(rec.id, d.publish_id, d.upload_url, JSON.stringify(rec), Date.now())
  return rec
}
export async function sendPiece(id: string, start: number, bytes: Uint8Array): Promise<TikTokDraft> {
  const { rec, url } = load(id)
  if (rec.status !== 'uploading' || start !== rec.received) return rec
  const [, end] = nextPiece(rec)
  if (start + bytes.length !== end) throw new AppError('bad_chunk', 'That piece of the file has the wrong size.')
  const type = { '.mov': 'video/quicktime', '.webm': 'video/webm' }[path.extname(rec.fileName).toLowerCase()] ?? 'video/mp4'
  const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end - 1}/${rec.size}` }, body: bytes as BodyInit, signal: AbortSignal.timeout(300_000) }).catch(() => null)
  if (!res || res.status >= 500) throw new AppError('offline', 'The connection to TikTok dropped.', 502)
  if (!res.ok) return save({ ...rec, status: 'failed', error: res.status === 403 || res.status === 404 ? 'TikTok closed this upload because it took more than an hour. Start it again.' : `TikTok did not accept the video (${res.status}). Start it again.` })
  return save({ ...rec, received: end, status: end === rec.size ? 'processing' : 'uploading' })
}
export async function checkDraft(id: string): Promise<TikTokDraft> {
  const { rec, publishId } = load(id)
  if (rec.status !== 'processing') return rec
  const s = await call<{ status: string; fail_reason?: string }>('/v2/post/publish/status/fetch/', await accessToken(), { publish_id: publishId })
  if (s.status === 'FAILED') return save({ ...rec, status: 'failed', error: REASONS[s.fail_reason ?? ''] ?? `TikTok could not use the video (${s.fail_reason ?? 'no reason given'}).` })
  return s.status === 'SEND_TO_USER_INBOX' || s.status === 'PUBLISH_COMPLETE' ? save({ ...rec, status: 'in_inbox' }) : rec
}

/** For Claude: only files in the videos folder. */
export async function draftFromFolder(name: string): Promise<TikTokDraft> {
  const file = await fileInFolder(config.uploadFolder, name)
  const rec = await startDraft({ name, size: (await stat(file)).size })
  void pump(rec, file)
  return rec
}
async function pump(rec: TikTokDraft, file: string) {
  const fh = await open(file)
  try {
    for (let misses = 0; rec.status === 'uploading';) {
      const [from, to] = nextPiece(rec)
      const buf = Buffer.alloc(to - from)
      await fh.read(buf, 0, buf.length, from)
      try { rec = await sendPiece(rec.id, from, buf); misses = 0 } catch (e) {
        if (++misses > 5) throw e
        await new Promise((r) => setTimeout(r, 1000 * 2 ** misses))
      }
    }
  } catch (e) { save({ ...rec, status: 'failed', error: (e as Error).message }) } finally { await fh.close() }
}
export function wipeTikTok() { for (const t of ['sign_in', 'saved', 'drafts', 'mine', 'followers']) db.exec(`DELETE FROM ${t}`) }
