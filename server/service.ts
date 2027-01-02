// What the app can do. The web app, the extension and Claude all call these same functions.
import { audit, bestTime, checklist, postTotals, relatedTerms, scoreKeyword, scoreVideo, STANDOUT, tiktokAudit, words } from '../shared/metrics.ts'
import type { Analytics, Channel, KeywordReport, ScoredVideo, Status, Video } from '../shared/types.ts'
import { spentUsd } from './ai.ts'
import { bufferConfigured, wipePosts } from './buffer.ts'
import { AppError, config } from './config.ts'
import { db, getSetting, LIMITS, pacificDay, recentPerHour, setSetting, snapshot, usedOn } from './db.ts'
import { demoAnalytics } from './demo.ts'
import { newer } from './fresh.ts'
import { googleConfigured, googleConnected } from './google.ts'
import { savedKeys } from './keys.ts'
import { source } from './source.ts'
import { myTikTok, savedTikToks, tiktokStatus, wipeTikTok } from './tiktok.ts'
import { liveAnalytics, signedInChannel } from './youtube.ts'

const DAY = 86_400_000

export function needScores() {
  if (!config.scores) throw new AppError('scores_off', "This screen uses Swellmark's own scores. Google allows them on real YouTube data only after it approves your app. See Settings.", 403)
}

export async function status(): Promise<Status> {
  const day = pacificDay()
  const use = (b: keyof typeof LIMITS) => ({ used: usedOn(day, b), limit: LIMITS[b] })
  return {
    demo: config.demo, scores: config.scores, youtubeKey: Boolean(config.youtubeKey), savedKeys: savedKeys(),
    google: { configured: googleConfigured(), connected: googleConnected(), channelTitle: getSetting('my_title'), project: /^(\d+)-/.exec(config.googleClientId)?.[1] ?? null },
    tiktok: tiktokStatus(), buffer: { configured: bufferConfigured() },
    ai: config.ai,
    claude: { connected: config.claude, model: config.claudeModel, spentUsd: spentUsd(), limitUsd: config.claudeLimitUsd },
    quota: { search: use('search'), general: use('general'), upload: use('upload') },
    myChannelId: myChannelId(), uploadFolder: config.uploadFolder,
    desktop: config.desktop, listening: config.listening, port: config.port, claudeCommand: config.claudeCommand,
  }
}

// --- Keywords ---
export async function keyword(q: string): Promise<KeywordReport> {
  const query = q.trim().replace(/\s+/g, ' ').slice(0, 100)
  if (!words(query).length) throw new AppError('empty', 'Type a keyword first.')
  const videos = await source.search(query)
  const subs = config.scores ? new Map((await source.channels(videos.slice(0, 20).map((v) => v.channelId))).map((c) => [c.id, c.subs])) : new Map()
  return {
    query, videos, scores: config.scores ? scoreKeyword(query, videos, subs) : null,
    related: relatedTerms(query, videos).map((t) => (config.scores ? t : { ...t, medianViews: null })),
    fetchedAt: new Date().toISOString(), saved: savedKeywords().includes(query.toLowerCase()),
  }
}
export const savedKeywords = () => (db.prepare('SELECT query FROM keywords ORDER BY at DESC').all() as { query: string }[]).map((r) => r.query)
export const saveKeyword = (q: string) => { db.prepare('INSERT OR REPLACE INTO keywords VALUES (?, ?)').run(q.trim().toLowerCase().slice(0, 100), Date.now()) }
export const dropKeyword = (q: string) => { db.prepare('DELETE FROM keywords WHERE query = ?').run(q.toLowerCase()) }

// --- Videos and channels ---
export function parseVideoId(ref: string): string | null {
  const t = ref.trim()
  if (/^(demo-[\w-]+|[\w-]{11})$/u.test(t)) return t
  if (/^demo-q-\d+-[\p{L}\p{N}_'’+#-]+$/u.test(t)) return t
  return /(?:v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/.exec(t)?.[1] ?? null
}
const withScores = (vs: Video[], uploads: Video[]): ScoredVideo[] => vs.map((v) => ({ ...v, scores: config.scores ? scoreVideo(v, uploads, Date.now(), recentPerHour(v.id, v.views)) : null }))

export async function video(ref: string, keywordText = '') {
  const id = parseVideoId(ref)
  if (!id) throw new AppError('bad_link', 'That does not look like a YouTube video link or ID.')
  const [v] = await source.videos([id])
  if (!v) throw new AppError('no_video', 'YouTube has no public video with that ID.', 404)
  const [uploads, [channel]] = await Promise.all([config.scores ? source.uploads(v.channelId) : [], source.channels([v.channelId])])
  snapshot([v])
  return { video: withScores([v], uploads)[0], channel: channel ?? null, checklist: checklist({ ...v, keyword: keywordText }), tracked: trackedIds().includes(v.channelId) }
}

export const trackedIds = () => (db.prepare('SELECT channel_id FROM tracked ORDER BY at').all() as { channel_id: string }[]).map((r) => r.channel_id)
export async function findChannel(ref: string): Promise<Channel> {
  const vid = /watch\?|youtu\.be|\/shorts\//.test(ref) ? parseVideoId(ref) : null
  const c = vid ? (await source.channels([(await source.videos([vid]))[0]?.channelId ?? '']))[0] : await source.findChannel(ref)
  if (!c) throw new AppError('no_channel', 'No channel found. Use its @handle or a link to it.', 404)
  return c
}
export async function track(ref: string) {
  const c = await findChannel(ref)
  if (trackedIds().length >= 50) throw new AppError('too_many', 'You can track up to 50 channels. Remove one first.')
  db.prepare('INSERT OR IGNORE INTO tracked VALUES (?, ?)').run(c.id, Date.now())
  return c
}
export const untrack = (id: string) => { db.prepare('DELETE FROM tracked WHERE channel_id = ?').run(id) }

async function uploadsFor(id: string) {
  const uploads = await source.uploads(id)
  snapshot(uploads.slice(0, 15))
  return uploads
}
export async function channelReport(id: string) {
  const [[channel], uploads] = await Promise.all([source.channels([id]), uploadsFor(id)])
  if (!channel) throw new AppError('no_channel', 'That channel was not found.', 404)
  return { channel, uploads: withScores(uploads, uploads), tracked: trackedIds().includes(id) }
}
export async function trackedChannels() {
  const ids = trackedIds()
  if (!ids.length) return []
  const [chans, lists] = await Promise.all([source.channels(ids), Promise.all(ids.map(uploadsFor))])
  return ids.flatMap((id, i) => {
    const channel = chans.find((c) => c.id === id)
    if (!channel) return []
    const recent = withScores(lists[i], lists[i])
    return [{ channel, last30: recent.filter((v) => Date.now() - Date.parse(v.publishedAt) < 30 * DAY).length, usual: recent.find((v) => !v.isShort)?.scores?.usualViews ?? null, recent: recent.slice(0, 12) }]
  })
}

export async function standouts(days = 90, min = STANDOUT) {
  needScores()
  const lists = await Promise.all(trackedIds().map(uploadsFor))
  return lists.flatMap((l) => withScores(l, l)).filter((v) => (v.scores?.multiple ?? 0) >= min && Date.now() - Date.parse(v.publishedAt) < days * DAY).sort((a, b) => b.scores!.multiple! - a.scores!.multiple!)
}
export async function alerts() {
  if (!config.scores) return []
  const seen = new Set((db.prepare('SELECT id FROM seen_alerts').all() as { id: string }[]).map((r) => r.id))
  return (await standouts(14)).map((v) => ({ ...v, seen: seen.has(v.id) }))
}
export const markSeen = (ids: string[]) => { for (const id of ids) db.prepare('INSERT OR IGNORE INTO seen_alerts VALUES (?, ?)').run(id, Date.now()) }

export async function trending(topic: string, days: number, category: string, region = 'US') {
  return topic.trim() ? source.search(topic.trim(), { order: 'viewCount', publishedAfter: new Date(Date.now() - days * DAY).toISOString() }) : source.chart(category, region)
}

// --- My channel ---
export const myChannelId = () => getSetting('my_channel') ?? (config.demo ? 'demo-you' : null)
export function setMyChannel(c: Channel | null) { setSetting('my_channel', c?.id ?? null); setSetting('my_title', c?.title ?? null) }
export async function linkSignedInChannel() {
  const c = await signedInChannel()
  if (c) setMyChannel(c)
  return c
}
const mine = () => {
  const id = myChannelId()
  if (!id) throw new AppError('no_my_channel', 'Tell Swellmark which channel is yours first.', 409)
  return id
}
/** The user's own channel is kept newer, until most of the day's lookups are gone. Its saved name follows a rename on YouTube. */
async function reportFor(id: string) {
  if (id !== myChannelId()) return channelReport(id)
  const r = await (usedOn(pacificDay(), 'general') < LIMITS.general * 0.8 ? newer(() => channelReport(id)) : channelReport(id))
  if (!config.demo && r.channel.title !== getSetting('my_title')) setMyChannel(r.channel)
  return r
}
export async function dashboard() {
  const id = mine()
  const report = await reportFor(id)
  let analytics: Analytics | null = null
  let analyticsNote = ''
  if (config.demo) analytics = demoAnalytics()
  else if (googleConnected()) await liveAnalytics().then((a) => { analytics = a }, (e: Error) => { analyticsNote = e.message })
  else analyticsNote = 'Sign in with Google to see watch time, subscribers and traffic.'
  return { ...report, analytics, analyticsNote }
}
export async function auditOf(id = mine()) {
  needScores()
  const { channel, uploads } = await reportFor(id)
  return { channel, audit: audit(channel, uploads) }
}
const checkZone = (timeZone: string) => { try { new Intl.DateTimeFormat('en', { timeZone }) } catch { throw new AppError('bad_zone', 'Unknown time zone.') } }
export async function timing(timeZone: string, id = mine()) {
  needScores()
  checkZone(timeZone)
  const { channel, uploads } = await reportFor(id)
  return { channel, timing: bestTime(uploads, timeZone) }
}

// --- My TikTok ---
export async function tiktokDashboard() { const account = await myTikTok(); return { ...account, last28: postTotals(account.videos) } }
export async function tiktokAuditOf() {
  needScores()
  const t = await myTikTok()
  return { channel: { title: t.name }, audit: tiktokAudit(t.videos) }
}
export async function tiktokTiming(timeZone: string) {
  needScores()
  checkZone(timeZone)
  const t = await myTikTok()
  return { channel: { title: t.name }, timing: bestTime(t.videos, timeZone) }
}

/** A short text summary for Claude: your channel, what beat normal, and the channels you track. */
export async function aiContext(keywordText = ''): Promise<string> {
  const out: unknown[] = []
  const line = (v: ScoredVideo) => ({ title: v.title, published: v.publishedAt.slice(0, 10), views: v.views, short: v.isShort, ...(v.scores?.multiple ? { multiple: Number(v.scores.multiple.toFixed(1)) } : {}) })
  const id = myChannelId()
  if (id) {
    const { channel, uploads } = await channelReport(id)
    out.push({ my_channel: { title: channel.title, about: channel.description.slice(0, 400), subscribers: channel.subs, recent: uploads.slice(0, 15).map(line) } })
    if (config.scores) out.push({ audit: audit(channel, uploads).findings.map((f) => ({ check: f.title, ok: f.ok, evidence: f.evidence })) })
  }
  // The coach still works when TikTok cannot be reached.
  const t = tiktokStatus().stats ? await myTikTok().catch(() => null) : null
  if (t) {
    if (config.demo) out.push({ note: 'my_tiktok is real. Everything about YouTube here is made-up sample data.' })
    out.push({ my_tiktok: { name: t.name, followers: t.followers, recent: t.videos.slice(0, 15).map((v) => ({ caption: v.title, published: v.publishedAt.slice(0, 10), views: v.views, likes: v.likes, shares: v.shares, ...(v.scores?.multiple ? { multiple: Number(v.scores.multiple.toFixed(1)) } : {}) })) } })
    if (config.scores) out.push({ tiktok_audit: tiktokAudit(t.videos).findings.map((f) => ({ check: f.title, ok: f.ok, evidence: f.evidence })) })
  }
  const others = trackedIds().filter((x) => x !== id)
  if (others.length) {
    if (config.scores) out.push({ standouts_from_tracked_channels: (await standouts(60)).slice(0, 12).map((v) => ({ channel: v.channelTitle, ...line(v) })) })
    else out.push({ recent_from_tracked_channels: (await Promise.all(others.slice(0, 8).map((x) => source.uploads(x, 5)))).flat().map((v) => ({ channel: v.channelTitle, title: v.title, views: v.views })) })
  }
  if (keywordText) {
    const k = await keyword(keywordText)
    out.push({ search_results_for: k.query, ranking_titles: k.videos.slice(0, 12).map((v) => v.title), related_terms: k.related.slice(0, 12).map((t) => t.term) })
  }
  return JSON.stringify(out)
}

export const exportData = () => ({ app: 'Swellmark', version: 1, sample: config.demo, exportedAt: new Date().toISOString(), myChannel: myChannelId(), trackedChannels: trackedIds(), savedKeywords: savedKeywords(), savedTikToks: savedTikToks() })
export function wipe() { for (const t of ['cache', 'settings', 'tracked', 'keywords', 'snapshots', 'seen_alerts', 'uploads']) db.exec(`DELETE FROM ${t}`); wipeTikTok(); wipePosts() }

if (config.demo && getSetting('seeded') === null) {
  for (const k of ['pantry', 'nightshift', 'lowtide']) db.prepare('INSERT OR IGNORE INTO tracked VALUES (?, ?)').run(`demo-${k}`, Date.now())
  for (const q of ['tycoon map', 'horror game']) saveKeyword(q)
  setSetting('seeded', '1')
}
