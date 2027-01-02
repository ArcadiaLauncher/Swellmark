// TikTok, through its official APIs only. TikTok has no public search for apps, so searching opens TikTok itself
// and the videos worth keeping are saved here by link. The user's own followers and video numbers come from its Display API. Posting goes through Buffer (buffer.ts).
import { createHash, randomBytes } from 'node:crypto'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { hashtagsIn, scoreVideo } from '../shared/metrics.ts'
import type { GrowthDay, SavedTikTok, TikTokAccount, TikTokVideo } from '../shared/types.ts'
import { AppError, config } from './config.ts'
import { maxAge, noteAge, noteProblem, OWN } from './fresh.ts'

// Its own file, because nothing here is sample data: it must survive the switch from sample to real YouTube data.
const db = new DatabaseSync(path.join(config.dataDir, 'tiktok.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 4000;
  CREATE TABLE IF NOT EXISTS sign_in (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS saved (id TEXT PRIMARY KEY, record TEXT NOT NULL, at INTEGER NOT NULL);
  DROP TABLE IF EXISTS drafts;
  CREATE TABLE IF NOT EXISTS mine (id INTEGER PRIMARY KEY CHECK (id = 1), owner TEXT NOT NULL, value TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS totals (owner TEXT NOT NULL, day TEXT NOT NULL, likes INTEGER, views INTEGER, PRIMARY KEY (owner, day));
  CREATE TABLE IF NOT EXISTS followers (owner TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (owner, day));
`)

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
interface Tokens { access: string; refresh: string; expires: number; name: string | null; /** What the user allowed. Missing in sign-ins from before 0.9, which did not ask for numbers. */ scope?: string }
const STATS = ['user.info.stats', 'video.list']
const showsStats = (t: Tokens | null) => { const has = (t?.scope ?? '').split(/[,\s]+/); return STATS.every((s) => has.includes(s)) }
const redirect = () => `http://127.0.0.1:${config.port}/auth/tiktok/callback`
/** Goes up with every sign-in and sign-out, so numbers still loading for the old account are dropped. */
let account = 0
const pending = new Map<string, { verifier: string; at: number }>()
const tokens = () => { const r = db.prepare('SELECT value FROM sign_in').get() as { value: string } | undefined; return r ? JSON.parse(r.value) as Tokens : null }
const keep = (t: Tokens | null) => { if (t) db.prepare('INSERT OR REPLACE INTO sign_in VALUES (1, ?)').run(JSON.stringify(t)); else db.exec('DELETE FROM sign_in') }

export const tiktokConfigured = () => Boolean(config.tiktokKey && config.tiktokSecret)
export const tiktokStatus = () => { const t = tokens(); return { configured: tiktokConfigured(), connected: tiktokConfigured() && t !== null, name: t?.name ?? null, stats: tiktokConfigured() && showsStats(t) } }

export function tiktokSignInUrl() {
  if (!tiktokConfigured()) throw new AppError('tiktok_not_set_up', 'Add your TikTok client key and client secret in Settings first.')
  const verifier = randomBytes(48).toString('base64url')
  const state = randomBytes(16).toString('hex')
  for (const [k, v] of pending) if (Date.now() - v.at > 600_000) pending.delete(k)
  pending.set(state, { verifier, at: Date.now() })
  // TikTok's desktop sign-in wants the challenge in hex, unlike the base64url everyone else uses.
  return `https://www.tiktok.com/v2/auth/authorize/?${new URLSearchParams({
    client_key: config.tiktokKey, scope: ['user.info.basic', ...STATS].join(','), response_type: 'code', redirect_uri: redirect(), state,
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
  account++; loading = null; db.exec('DELETE FROM mine; DELETE FROM followers; DELETE FROM totals')
  if (t && tiktokConfigured()) await oauth('revoke', { client_key: config.tiktokKey, client_secret: config.tiktokSecret, token: t.access }).catch(() => {})
}

const REASONS: Record<string, string> = {
  access_token_invalid: 'Your TikTok sign-in has ended. Connect again in Settings.',
  rate_limit_exceeded: 'TikTok is getting too many requests. Wait a minute and try again.',
}
async function call<T>(where: string, token: string, body?: unknown): Promise<T> {
  const res = await fetch(`${config.tiktokBase}${where}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000) })
    .catch(() => { throw new AppError('offline', 'Could not reach TikTok. Check your internet connection and try again.', 502) })
  const r = await res.json().catch(() => null) as { data?: T; error?: { code?: string; message?: string } } | null
  const code = r?.error?.code ?? (res.ok ? 'ok' : String(res.status))
  if (code === 'scope_not_authorized') throw new AppError('tiktok_stats_off', STATS_OFF, 403)
  if (code !== 'ok' || !r?.data) throw new AppError('tiktok', REASONS[code] ?? `TikTok answered: ${r?.error?.message || code}`, res.status === 401 ? 401 : res.status === 429 ? 429 : 502)
  return r.data
}

// --- The user's own account ---
const STATS_OFF = 'TikTok has not shared your numbers yet. Add user.info.stats and video.list on the TikTok developer site, then sign in again in Settings.'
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
    thumb: web(v.cover_image_url), hd: true, captions: false, url: web(v.share_url).split('?')[0], scores: null, // without TikTok's tracking words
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
  db.prepare('INSERT OR REPLACE INTO totals VALUES (?, ?, ?, ?)').run(user.open_id, today(), mine.likes, mine.videos.reduce((n, v) => n + (v.views ?? 0), 0))
}
let loading: Promise<void> | null = null
/** Real data, also while YouTube shows sample data. Asks TikTok about every 5 minutes at most, or once a minute when Refresh is pressed. */
export async function myTikTok(): Promise<TikTokAccount> {
  const s = tiktokStatus()
  if (!s.connected) throw new AppError('tiktok_not_connected', 'Connect TikTok in Settings first.', 401)
  if (!s.stats) throw new AppError('tiktok_stats_off', STATS_OFF, 403)
  const age = Date.now() - (cached()?.at ?? 0)
  if (age > Math.min(OWN, maxAge())) {
    const mine = loading ??= fetchMine()
    try { await mine } catch (e) {
      // A short outage should not empty the page. A sign-in problem has to be shown.
      if (!(e instanceof AppError && ['offline', 'tiktok'].includes(e.code) && e.status !== 401 && e.status !== 409) || age > 3 * 3_600_000) throw e
      noteProblem(e)
    } finally { if (loading === mine) loading = null }
  }
  const c = cached()
  if (!c) throw new AppError('tiktok_not_connected', 'Connect TikTok in Settings first.', 401)
  noteAge(c.at)
  const mine = JSON.parse(c.value) as Mine
  const days = db.prepare('SELECT f.day AS date, f.count AS followers, t.likes, t.views FROM followers f LEFT JOIN totals t ON t.owner = f.owner AND t.day = f.day WHERE f.owner = ? ORDER BY f.day DESC LIMIT 366').all(c.owner).reverse().map((d) => ({ ...d })) as unknown as GrowthDay[]
  return { ...mine, videos: mine.videos.map((v) => ({ ...v, scores: config.scores ? scoreVideo(v, mine.videos) : null })), days }
}

/** Notes the day's numbers while the app is open, so the growth chart has no gap on days nobody opens Overview. */
export function noteTikTokDaily() {
  const note = () => { if (tiktokStatus().stats) void myTikTok().catch(() => { /* tried again in 3 hours */ }) }
  setTimeout(note, 20_000).unref(); setInterval(note, 3 * 3_600_000).unref()
}

export function wipeTikTok() { for (const t of ['sign_in', 'saved', 'mine', 'followers', 'totals']) db.exec(`DELETE FROM ${t}`) }
