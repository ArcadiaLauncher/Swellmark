// Real YouTube data, through the official API only. Every call is cached and counted.
import type { Analytics, Channel, Video } from '../shared/types.ts'
import { SHORT_MAX_SEC } from '../shared/metrics.ts'
import { AppError, config } from './config.ts'
import { addUsage, cached, LIMITS, pacificDay, usedOn, type Bucket } from './db.ts'
import { accessToken, googleError } from './google.ts'
import type { Source } from './source.ts'

const HOUR = 3_600_000
const NAMES: Record<Bucket, string> = { search: 'searches', general: 'YouTube lookups', upload: 'YouTube uploads' }

export function spend(bucket: Bucket, units = 1) {
  const day = pacificDay()
  if (usedOn(day, bucket) + units > LIMITS[bucket]) throw new AppError('quota', `Today's ${LIMITS[bucket].toLocaleString('en-US')} ${NAMES[bucket]} are used up. The limit resets at midnight Pacific time. Saved results still open.`, 429)
  addUsage(day, bucket, units)
}

async function call<T>(path: string, params: Record<string, string>, bucket: Bucket = 'general', signedIn = false): Promise<T> {
  // Without a key, the sign-in reads public data too.
  const headers: Record<string, string> = signedIn || !config.youtubeKey ? { Authorization: `Bearer ${await accessToken()}` } : { 'X-Goog-Api-Key': config.youtubeKey }
  spend(bucket)
  const url = new URL(`${config.apiBase}/youtube/v3/${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  let res: Response
  try { res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) }) } catch { throw new AppError('offline', 'Could not reach YouTube. Check your internet connection.', 502) }
  if (!res.ok) throw await googleError(res)
  return res.json() as Promise<T>
}

/** Tries a key that is not saved yet, with the cheapest lookup there is (1 unit). */
export async function checkYouTubeKey(key: string) {
  spend('general')
  let res: Response
  try { res = await fetch(`${config.apiBase}/youtube/v3/videos?part=id&chart=mostPopular&maxResults=1`, { headers: { 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(20_000) }) } catch { throw new AppError('offline', 'Could not reach YouTube to check the key, so it was not saved. Check your internet connection and try again.', 502) }
  if (res.ok) return
  const e = await googleError(res)
  if (e.code === 'quota') return // the key works, today's limit is just used up
  if (e.code === 'bad_key') throw new AppError('key_refused', 'Google does not accept that YouTube API key. Copy it again from Google Cloud Console.')
  if (e.code === 'api_off') throw new AppError('key_refused', 'That key is real, but YouTube Data API v3 is not switched on for it. Switch it on in Google Cloud Console, wait a minute, then save again.')
  throw e
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const num = (x: unknown) => (x === undefined || x === null ? null : Number(x))
export function seconds(iso = 'PT0S') {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso)
  return m ? Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) : 0
}
const pic = (t: any) => (t?.medium ?? t?.high ?? t?.default)?.url ?? ''
const toVideo = (v: any): Video => {
  const durationSec = seconds(v.contentDetails?.duration)
  return {
    id: v.id, title: v.snippet.title, description: v.snippet.description ?? '', tags: v.snippet.tags ?? [], channelId: v.snippet.channelId, channelTitle: v.snippet.channelTitle,
    publishedAt: v.snippet.publishedAt, durationSec, isShort: durationSec > 0 && durationSec <= SHORT_MAX_SEC,
    views: num(v.statistics?.viewCount), likes: num(v.statistics?.likeCount), comments: num(v.statistics?.commentCount),
    thumb: pic(v.snippet.thumbnails), hd: v.contentDetails?.definition === 'hd', captions: v.contentDetails?.caption === 'true',
  }
}
const toChannel = (c: any): Channel => ({
  id: c.id, title: c.snippet.title, handle: c.snippet.customUrl ?? '', description: c.snippet.description ?? '', thumb: pic(c.snippet.thumbnails),
  subs: c.statistics?.hiddenSubscriberCount ? null : num(c.statistics?.subscriberCount), views: num(c.statistics?.viewCount), videoCount: num(c.statistics?.videoCount),
  createdAt: c.snippet.publishedAt, uploads: c.contentDetails?.relatedPlaylists?.uploads ?? '',
})
const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))
const VIDEO_PARTS = 'snippet,contentDetails,statistics'
const CHANNEL_PARTS = 'snippet,contentDetails,statistics'

async function videos(ids: string[]): Promise<Video[]> {
  const uniq = [...new Set(ids)]
  const parts = await Promise.all(chunks(uniq, 50).map((c) =>
    cached(`videos:${c.join(',')}`, HOUR, async () => (await call<any>('videos', { part: VIDEO_PARTS, id: c.join(','), maxResults: '50' })).items.map(toVideo) as Video[])))
  const byId = new Map(parts.flat().map((v) => [v.id, v]))
  return uniq.flatMap((id) => byId.get(id) ?? [])
}
async function channels(ids: string[]): Promise<Channel[]> {
  const uniq = [...new Set(ids)].sort()
  return (await Promise.all(chunks(uniq, 50).map((c) =>
    cached(`channels:${c.join(',')}`, 6 * HOUR, async () => ((await call<any>('channels', { part: CHANNEL_PARTS, id: c.join(','), maxResults: '50' })).items ?? []).map(toChannel) as Channel[])))).flat()
}

export const liveSource: Source = {
  async search(q, o = {}) {
    const after = o.publishedAfter ? `${o.publishedAfter.slice(0, 10)}T00:00:00Z` : ''
    const ids = await cached(`search:${q.toLowerCase().trim()}:${o.order ?? 'relevance'}:${after}`, 24 * HOUR, async () => {
      const r = await call<any>('search', { part: 'id', type: 'video', q, maxResults: '50', order: o.order ?? 'relevance', ...(after ? { publishedAfter: after } : {}) }, 'search')
      return (r.items ?? []).map((i: any) => i.id.videoId).filter(Boolean) as string[]
    }, 24 * HOUR) // only 100 searches a day, so a refresh never uses one
    return videos(ids)
  },
  videos, channels,
  async findChannel(ref) {
    const t = decodeURIComponent(ref.trim()).replace(/[?#].*$/, '').replace(/\/(videos|shorts|streams|featured|about|community)\/?$/, '').replace(/\/$/, '')
    const id = /(UC[\w-]{22})/.exec(t)?.[1]
    if (id) return (await channels([id]))[0] ?? null
    const handle = /@[^\s/]+/.exec(t)?.[0] ?? `@${t.split('/').pop()!.replace(/\s+/g, '')}`
    return cached(`handle:${handle.toLowerCase()}`, 6 * HOUR, async () => {
      const item = (await call<any>('channels', { part: CHANNEL_PARTS, forHandle: handle })).items?.[0]
      return item ? toChannel(item) : null
    })
  },
  async uploads(channelId, max = 50) {
    const [c] = await channels([channelId])
    if (!c?.uploads) return []
    const ids = await cached(`uploads:${c.uploads}`, HOUR, async () => {
      try {
        const r = await call<any>('playlistItems', { part: 'contentDetails', playlistId: c.uploads, maxResults: '50' })
        return (r.items ?? []).map((i: any) => i.contentDetails.videoId) as string[]
      } catch (e) {
        if (e instanceof AppError && e.status === 404) return [] // a channel with no public uploads
        throw e
      }
    })
    return (await videos(ids)).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, max)
  },
  async chart(category, region = 'US') {
    return cached(`chart:${category}:${region}`, 3 * HOUR, async () =>
      ((await call<any>('videos', { part: VIDEO_PARTS, chart: 'mostPopular', regionCode: region, maxResults: '30', ...(category ? { videoCategoryId: category } : {}) })).items ?? []).map(toVideo) as Video[])
  },
}

export async function signedInChannel(): Promise<Channel | null> {
  const item = (await call<any>('channels', { part: CHANNEL_PARTS, mine: 'true' }, 'general', true)).items?.[0]
  return item ? toChannel(item) : null
}

export interface VideoState { uploadStatus: string; privacyStatus: string; publishAt?: string; failureReason?: string; rejectionReason?: string }
/** How the user's own videos are doing right now, up to 50 for one lookup. A video YouTube no longer has is left out. Not cached, because it is asked to see a change. */
export async function videoStates(ids: string[]): Promise<Map<string, VideoState>> {
  const parts = await Promise.all(chunks([...new Set(ids)], 50).map(async (c) => (await call<any>('videos', { part: 'status', id: c.join(','), maxResults: '50' }, 'general', true)).items ?? []))
  return new Map(parts.flat().map((v: any) => [v.id as string, v.status as VideoState]))
}

const SOURCES: Record<string, string> = {
  ADVERTISING: 'Ads', ANNOTATION: 'Annotations', CAMPAIGN_CARD: 'Campaign cards', END_SCREEN: 'End screens', EXT_URL: 'External', HASHTAGS: 'Hashtags', NO_LINK_EMBEDDED: 'Embedded players',
  NO_LINK_OTHER: 'Direct or unknown', NOTIFICATION: 'Notifications', PLAYLIST: 'Playlists', PROMOTED: 'YouTube promotions', RELATED_VIDEO: 'Suggested videos', SHORTS: 'Shorts feed',
  SUBSCRIBER: 'Browse features', YT_CHANNEL: 'Channel pages', YT_OTHER_PAGE: 'Other YouTube pages', YT_SEARCH: 'YouTube search',
}
export async function liveAnalytics(now = Date.now()): Promise<Analytics> {
  return cached('analytics', 3 * HOUR, async () => {
    const day = (n: number) => new Date(now - n * 24 * HOUR).toISOString().slice(0, 10)
    const report = async (params: Record<string, string>) => {
      const res = await fetch(`${config.analyticsBase}/v2/reports?${new URLSearchParams({ ids: 'channel==MINE', startDate: day(28), endDate: day(1), ...params })}`, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(20_000) })
      if (!res.ok) throw await googleError(res)
      return ((await res.json()) as { rows?: (string | number)[][] }).rows ?? []
    }
    const [days, traffic, total] = await Promise.all([
      report({ metrics: 'views,estimatedMinutesWatched,subscribersGained,subscribersLost', dimensions: 'day', sort: 'day' }),
      report({ metrics: 'views', dimensions: 'insightTrafficSourceType', sort: '-views' }),
      report({ metrics: 'averageViewPercentage,averageViewDuration' }),
    ])
    return {
      days: days.map((r) => ({ date: String(r[0]), views: Number(r[1]), minutes: Number(r[2]), subsGained: Number(r[3]), subsLost: Number(r[4]) })),
      traffic: traffic.map((r) => ({ source: SOURCES[String(r[0])] ?? String(r[0]), views: Number(r[1]) })).slice(0, 8),
      avgViewPct: Number(total[0]?.[0] ?? 0), avgViewSec: Number(total[0]?.[1] ?? 0),
    }
  }, HOUR) // YouTube adds these once a day
}
