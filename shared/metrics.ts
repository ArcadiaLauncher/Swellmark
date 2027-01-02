// Swellmark's own formulas. Pure functions, so every number on screen can be tested and explained.
import type {
  Audit, BestTime, Channel, Checklist, CheckItem, Finding, GrowthDay, KeywordScores, PostTotals, RelatedTerm, TikTokVideo, TimeSlot, Video, VideoScores,
} from './types.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR
export const STANDOUT = 2
export const SHORT_MAX_SEC = 180

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n))
const ageHours = (v: Video, now: number) => Math.max(1, (now - Date.parse(v.publishedAt)) / HOUR)

export const viewsPerHour = (v: Video, now = Date.now()) => (v.views === null ? null : v.views / ageHours(v, now))

export function engagementPct(v: Video): number | null {
  if (!v.views || (v.likes === null && v.comments === null)) return null
  return (((v.likes ?? 0) + (v.comments ?? 0)) / v.views) * 100
}

/**
 * A channel's usual views: the median of its other recent uploads of the same kind
 * (Shorts against Shorts), skipping anything under 3 days old because it is still collecting views.
 */
export function usualViews(v: Pick<Video, 'id' | 'isShort'>, uploads: Video[], now = Date.now()) {
  const pool = uploads
    .filter((u) => u.id !== v.id && u.isShort === v.isShort && u.views !== null && now - Date.parse(u.publishedAt) >= 3 * DAY)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, 30)
  return { usual: pool.length >= 5 ? median(pool.map((u) => u.views!)) : null, sample: pool.length }
}

export function scoreVideo(v: Video, uploads: Video[], now = Date.now(), recentPerHour: number | null = null): VideoScores {
  const { usual, sample } = usualViews(v, uploads, now)
  return {
    viewsPerHour: viewsPerHour(v, now),
    recentPerHour,
    engagementPct: engagementPct(v),
    usualViews: usual,
    multiple: usual && v.views !== null ? v.views / usual : null,
    sample,
  }
}

// --- Keywords -------------------------------------------------------------

const STOP = new Set(('a an and are as at be but by can do does for from get got had has have he her his how i if in into is it its ' +
  'just like me my no not of on or our out she so than that the their them then there these they this to too up us was we were what ' +
  'when where which who why will with you your vs ft feat video videos official new full part ep episode').split(' '))

export const words = (s: string): string[] => s.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}][\p{L}\p{N}'’+#-]*/gu) ?? []

export function hasAllWords(text: string, query: string) {
  const t = new Set(words(text))
  const q = words(query)
  return q.length > 0 && q.every((w) => t.has(w))
}

/** Demand 100 = the typical ranking video earns 10,000 views a day. */
const DEMAND_CEILING = 10_000

export function scoreKeyword(query: string, videos: Video[], subs: Map<string, number | null>, now = Date.now()): KeywordScores | null {
  const top = videos.filter((v) => v.views !== null).slice(0, 20)
  if (top.length < 5) return null
  const perDay = median(top.map((v) => viewsPerHour(v, now)! * 24))!
  const demand = clamp((Math.log10(1 + perDay) / Math.log10(1 + DEMAND_CEILING)) * 100)
  const known = top.filter((v) => typeof subs.get(v.channelId) === 'number')
  const big = known.length ? known.filter((v) => subs.get(v.channelId)! >= 100_000).length / known.length : 0.5
  const exact = top.filter((v) => hasAllWords(v.title, query)).length / top.length
  const strength = clamp((Math.log10(1 + median(top.slice(0, 10).map((v) => v.views!))!) / 6) * 100) / 100
  const competition = clamp((0.4 * big + 0.35 * exact + 0.25 * strength) * 100)
  return {
    demand: Math.round(demand),
    competition: Math.round(competition),
    overall: Math.round(0.55 * demand + 0.45 * (100 - competition)),
    medianViewsPerDay: Math.round(perDay),
    bigChannelShare: big,
    exactTitleShare: exact,
    sample: top.length,
  }
}

/** Phrases that keep turning up in the titles and tags of the videos ranking for a search. */
export function relatedTerms(query: string, videos: Video[], limit = 18): RelatedTerm[] {
  const seen = new Map<string, Set<Video>>()
  const add = (term: string, v: Video) => {
    if (term.length < 4 || term.length > 60) return
    if (!seen.has(term)) seen.set(term, new Set())
    seen.get(term)!.add(v)
  }
  for (const v of videos) {
    const t = words(v.title)
    for (const n of [2, 3]) {
      for (let i = 0; i + n <= t.length; i++) {
        const g = t.slice(i, i + n)
        if (!g.some((w) => STOP.has(w))) add(g.join(' '), v)
      }
    }
    for (const tag of v.tags) add(words(tag).join(' '), v)
  }
  const q = words(query).join(' ')
  const ranked = [...seen]
    .filter(([term, vs]) => vs.size >= 2 && term !== q && words(term).some((w) => !STOP.has(w)))
    .sort((a, b) => b[1].size - a[1].size || b[0].length - a[0].length)
  const kept: [string, Set<Video>][] = []
  for (const [term, vs] of ranked) {
    // Drop "stew recipe" when "beef stew recipe" is already listed for the same videos.
    if (kept.some(([k, kv]) => k.includes(term) && kv.size >= vs.size)) continue
    kept.push([term, vs])
    if (kept.length === limit) break
  }
  return kept.map(([term, vs]) => ({
    term,
    videos: vs.size,
    medianViews: median([...vs].flatMap((v) => (v.views === null ? [] : [v.views]))),
  }))
}

// --- Packaging checklist --------------------------------------------------

export interface Draft {
  title: string
  description: string
  tags: string[]
  isShort?: boolean
  captions?: boolean
  hd?: boolean
  keyword?: string
}

export const tagChars = (tags: string[]) => tags.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), 0) + Math.max(0, tags.length - 1)

export function checklist(d: Draft): Checklist {
  const len = [...d.title.trim()].length
  const desc = d.description.trim()
  const chapters = (desc.match(/^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}\b/gm) ?? []).length
  const hashtags = (desc.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length
  const caps = (d.title.match(/\b\p{Lu}{4,}\b/gu) ?? []).length
  const items: CheckItem[] = [
    { id: 'title-length', label: 'Title length', ok: len >= 25 && len <= 70, weight: 20,
      detail: `${len} characters`, fix: len > 70 ? 'Cut it to 70 characters or fewer so phones show the whole title.' : 'Use at least 25 characters so it says what the video is about.' },
    { id: 'title-caps', label: 'Title is not shouting', ok: caps <= 1, weight: 8,
      detail: caps ? `${caps} word${caps > 1 ? 's' : ''} in capitals` : 'No long words in capitals', fix: 'Keep capitals for one word at most.' },
    { id: 'desc-length', label: 'Description', ok: desc.length >= 200, weight: 18,
      detail: `${desc.length} characters`, fix: 'Write at least 200 characters and say what the viewer gets in the first two lines.' },
    { id: 'tags', label: 'Tags', ok: d.tags.length >= 5 && tagChars(d.tags) <= 500, weight: 10,
      detail: `${d.tags.length} tags, ${tagChars(d.tags)} of 500 characters`, fix: tagChars(d.tags) > 500 ? 'YouTube allows 500 characters of tags. Remove some.' : 'Add at least 5, including common misspellings of your topic.' },
    { id: 'hashtags', label: 'Hashtags', ok: hashtags <= 5, weight: 5,
      detail: `${hashtags} in the description`, fix: 'Keep it to 5 or fewer.' },
  ]
  if (!d.isShort) items.push({ id: 'chapters', label: 'Chapters', ok: chapters >= 3, weight: 12,
    detail: chapters ? `${chapters} timestamps` : 'No timestamps', fix: 'Add at least 3 timestamps, starting at 0:00.' })
  if (d.captions !== undefined) items.push({ id: 'captions', label: 'Captions', ok: d.captions, weight: 12,
    detail: d.captions ? 'Uploaded captions found' : 'No uploaded captions', fix: 'Upload or correct the captions. Automatic ones do not count here.' })
  if (d.hd !== undefined) items.push({ id: 'hd', label: 'HD picture', ok: d.hd, weight: 8,
    detail: d.hd ? 'HD' : 'Standard definition', fix: 'Export at 1080p or higher.' })
  if (d.keyword?.trim()) {
    const at = d.title.toLowerCase().indexOf(d.keyword.trim().toLowerCase())
    items.push({ id: 'kw-title', label: 'Keyword in the title', ok: hasAllWords(d.title, d.keyword), weight: 15,
      detail: at < 0 ? (hasAllWords(d.title, d.keyword) ? 'All its words are there' : 'Not there') : at <= 30 ? 'Near the start' : 'There, but late', fix: `Work "${d.keyword.trim()}" into the title.` })
    items.push({ id: 'kw-desc', label: 'Keyword in the first lines', ok: hasAllWords(desc.slice(0, 200), d.keyword), weight: 10,
      detail: 'Checks the first 200 characters', fix: `Mention "${d.keyword.trim()}" in the first two lines.` })
  }
  const total = items.reduce((n, i) => n + i.weight, 0)
  return { score: Math.round((items.reduce((n, i) => n + (i.ok ? i.weight : 0), 0) / total) * 100), items }
}

// --- Best time to post ----------------------------------------------------

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function localSlot(iso: string, timeZone: string) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(iso))
  return {
    day: DAYS.indexOf(p.find((x) => x.type === 'weekday')!.value),
    block: Math.floor(Number(p.find((x) => x.type === 'hour')!.value) / 4),
  }
}

export const slotName = (s: { day: number; block: number }) => `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][s.day]}, ${['midnight to 4 am', '4 to 8 am', '8 am to noon', 'noon to 4 pm', '4 to 8 pm', '8 pm to midnight'][s.block]}`
/** A time has to beat the usual views by this much before it is worth waiting for. */
export const WORTH_WAITING = 1.1
/** Whether a slot has enough uploads to say anything about it. */
export const comparable = (s: { count: number }) => s.count >= 3
/** Compares each upload with the channel's usual views, grouped by the local day and 4-hour block it went out in. Only times that did better than usual are best. */
export function bestTime(uploads: Video[], timeZone: string, now = Date.now()): BestTime {
  const cells = new Map<string, number[]>()
  let sample = 0
  for (const v of uploads) {
    if (v.views === null || now - Date.parse(v.publishedAt) < 3 * DAY) continue
    const m = scoreVideo(v, uploads, now).multiple
    if (m === null) continue
    const s = localSlot(v.publishedAt, timeZone)
    const key = `${s.day}-${s.block}`
    cells.set(key, [...(cells.get(key) ?? []), m])
    sample++
  }
  const slots: TimeSlot[] = []
  for (let day = 0; day < 7; day++) for (let block = 0; block < 6; block++) {
    const c = cells.get(`${day}-${block}`) ?? []
    slots.push({ day, block, count: c.length, index: median(c) })
  }
  const compared = slots.filter(comparable)
  const best = compared.filter((s) => s.index! >= WORTH_WAITING).sort((a, b) => b.index! - a.index!).slice(0, 3)
  return { slots, best, sample, timeZone, confident: sample >= 30 && compared.length >= 2 }
}

/** The next time a posting slot comes round, at least an hour from now, in this computer's own time. */
export function nextSlot(s: { day: number; block: number }, now = new Date()): Date {
  const d = new Date(now)
  d.setHours(s.block * 4, 0, 0, 0)
  d.setDate(d.getDate() + ((s.day - d.getDay() + 7) % 7))
  if (d.getTime() < now.getTime() + HOUR) d.setDate(d.getDate() + 7)
  return d
}
/** The change between the newer and older half of a run of days, in percent. */
export function halfChange(xs: number[]): number | null {
  const half = Math.floor(xs.length / 2), sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
  const before = sum(xs.slice(-half * 2, -half))
  return half && before > 0 ? (sum(xs.slice(-half)) / before - 1) * 100 : null
}
/** How many of the ranking videos came out in the last year. Few means the topic may be fading, or open for a fresh video. */
export const freshCount = (videos: Video[], now = Date.now()) => videos.slice(0, 20).filter((v) => now - Date.parse(v.publishedAt) < 365 * DAY).length

// --- Channel audit --------------------------------------------------------

/** What to call a check that did not pass, so a to-do reads like something to do. */
const TO_DO: Record<string, string> = { cadence: 'Post more often', rhythm: 'Even out the gaps between uploads', hits: 'Make a breakout video', trend: 'Win back falling views', titles: 'Shorten long titles', descriptions: 'Write fuller descriptions', tags: 'Fill in tags', captions: 'Upload captions', about: 'Write a channel description', captions_text: 'Write fuller captions', hashtags: 'Add a few hashtags' }
type Add = (id: string, title: string, ok: boolean, evidence: string, next: string, weight: number) => void
interface PaceRules { perMonth: number; pace: string; noHits: string; trend: string }
const YOUTUBE_PACE: PaceRules = { perMonth: 4, pace: 'Aim for one a week. A pace you can hold for three months beats a burst.', noHits: 'Look at Standouts from channels your size and try one of their formats.', trend: 'Compare the titles and thumbnails of the two groups and note what changed.' }
const TIKTOK_PACE: PaceRules = { perMonth: 8, pace: 'Aim for two a week. A pace you can hold for three months beats a burst.', noHits: 'Search your topic on TikTok, save the videos that did well, and try one of their formats.', trend: 'Compare the first seconds and captions of the two groups and note what changed.' }

/** A gap between uploads the way a person says it. Somebody who posts twice a day should not read "0.0 days". */
export function gapName(days: number) {
  const hours = Math.round(days * 24)
  if (hours < 1) return 'under an hour'
  const [n, unit] = hours < 36 ? [hours, 'hour'] : [Number(days.toFixed(days < 10 ? 1 : 0)), 'day']
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}
const newestFirst = (uploads: Video[]) => [...uploads].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 50)
/** Collects checks. A check that failed is renamed to say what to do. */
function findings() {
  const f: Finding[] = []
  const add: Add = (id, title, ok, evidence, next, weight) => f.push({ id, title: ok ? title : TO_DO[id] ?? title, ok, evidence, next, weight })
  const result = (sample: number): Audit => {
    const total = f.reduce((n, x) => n + x.weight, 0)
    return { score: Math.round((f.reduce((n, x) => n + (x.ok ? x.weight : 0), 0) / total) * 100), findings: f.sort((a, b) => Number(a.ok) - Number(b.ok) || b.weight - a.weight), sample }
  }
  return { add, result }
}
/** The checks YouTube and TikTok share: pace, rhythm, breakouts and trend. */
function paceChecks(vids: Video[], now: number, rules: PaceRules, add: Add) {
  const last30 = vids.filter((v) => now - Date.parse(v.publishedAt) < 30 * DAY).length
  add('cadence', 'Posting often enough', last30 >= rules.perMonth, `${last30} upload${last30 === 1 ? '' : 's'} in the last 30 days`,
    rules.pace, 15)

  const gaps = vids.slice(0, 13).slice(1).map((v, i) => (Date.parse(vids[i].publishedAt) - Date.parse(v.publishedAt)) / DAY)
  const mid = median(gaps)!
  const longest = Math.max(...gaps)
  add('rhythm', 'Steady rhythm', longest <= Math.max(7, mid * 3), `Usually ${gapName(mid)} apart, longest recent gap ${gapName(longest)}`,
    'Keep one finished video in reserve for busy weeks.', 10)

  const scored = vids.map((v) => ({ v, m: scoreVideo(v, vids, now).multiple })).filter((x): x is { v: Video; m: number } => x.m !== null && now - Date.parse(x.v.publishedAt) >= 3 * DAY)
  const hits = scored.filter((x) => x.m >= STANDOUT).sort((a, b) => b.m - a.m)
  add('hits', 'Videos that break out', scored.length > 0 && hits.length / scored.length >= 0.08, hits.length ? `${hits.length} of ${scored.length} reached ${STANDOUT}x your usual. Best: "${hits[0].v.title}" at ${hits[0].m.toFixed(1)}x` : `None of ${scored.length} reached ${STANDOUT}x your usual`,
    hits.length ? 'Make a follow-up to your best one: same promise, new angle.' : rules.noHits, 20)

  const half = Math.min(10, Math.floor(vids.length / 2))
  const settled = vids.filter((v) => v.views !== null && now - Date.parse(v.publishedAt) >= 3 * DAY)
  const recent = median(settled.slice(0, half).map((v) => v.views!)) ?? 0
  const before = median(settled.slice(half, half * 2).map((v) => v.views!)) ?? 0
  const change = before ? (recent / before - 1) * 100 : 0
  add('trend', 'Views are holding up', change >= -10, `Last ${half} uploads are ${Math.abs(change).toFixed(0)}% ${change >= 0 ? 'above' : 'below'} the ${half} before`,
    rules.trend, 20)
}
const shareOf = (vids: Video[], test: (v: Video) => boolean) => vids.filter(test).length / vids.length
const wholePct = (n: number) => `${Math.round(n * 100)}%`

export function audit(channel: Channel, uploads: Video[], now = Date.now()): Audit {
  const vids = newestFirst(uploads)
  if (vids.length < 5) return { score: 0, findings: [], sample: vids.length }
  const { add, result } = findings()
  paceChecks(vids, now, YOUTUBE_PACE, add)
  const share = (test: (v: Video) => boolean) => shareOf(vids, test), pct = wholePct
  const titles = share((v) => [...v.title].length <= 70)
  add('titles', 'Titles fit on a phone', titles >= 0.8, `${pct(titles)} are 70 characters or shorter`, 'Shorten the long ones, starting with your most viewed.', 10)
  const descs = share((v) => v.description.trim().length >= 200)
  add('descriptions', 'Descriptions say enough', descs >= 0.7, `${pct(descs)} have 200 characters or more`, 'Write a reusable outline and fill it in for each upload.', 10)
  const tags = share((v) => v.tags.length >= 5)
  add('tags', 'Tags are filled in', tags >= 0.7, `${pct(tags)} have 5 or more tags`, 'Low effort, small effect. Do it while uploading.', 5)
  const caps = share((v) => v.captions)
  add('captions', 'Captions uploaded', caps >= 0.5, `${pct(caps)} have uploaded captions`, 'Correct the automatic captions on your most viewed videos first.', 5)
  add('about', 'Channel description', channel.description.trim().length >= 100, `${channel.description.trim().length} characters`, 'Say who the channel is for and what they get, in two sentences.', 5)
  return result(vids.length)
}

// --- Own TikToks ---
/** TikTok hands apps at most this many characters of a caption, so hashtags at the end of a longer one cannot be seen. */
export const TIKTOK_CAPTION_SEEN = 150
export const hashtagsIn = (s: string) => (s.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.slice(1))
export function tiktokAudit(videos: Video[], now = Date.now()): Audit {
  const vids = newestFirst(videos)
  if (vids.length < 5) return { score: 0, findings: [], sample: vids.length }
  const { add, result } = findings()
  paceChecks(vids, now, TIKTOK_PACE, add)
  const said = shareOf(vids, (v) => v.description.replace(/#[\p{L}\p{N}_]+/gu, '').trim().length >= 20)
  add('captions_text', 'Captions say something', said >= 0.7, `${wholePct(said)} have 20 characters or more besides hashtags`, 'Say what happens or ask a question. The words also help TikTok search find the video.', 10)
  const whole = vids.filter((v) => [...v.description].length < TIKTOK_CAPTION_SEEN)
  if (whole.length >= 5) {
    const tagged = shareOf(whole, (v) => hashtagsIn(v.description).length > 0)
    add('hashtags', 'Hashtags are filled in', tagged >= 0.7, `${wholePct(tagged)} of ${whole.length} captions have at least one`, 'Add 3 to 5 that name the topic, not general ones.', 5)
  }
  return result(vids.length)
}
/** Adds up the posts from the last days. These are the posts' views so far, not the views received in those days. */
export function postTotals(videos: TikTokVideo[], days = 28, now = Date.now()): PostTotals {
  const vs = videos.filter((v) => now - Date.parse(v.publishedAt) < days * DAY)
  const sum = (k: 'views' | 'likes' | 'comments' | 'shares') => vs.reduce((n, v) => n + (v[k] ?? 0), 0)
  return { posts: vs.length, views: sum('views'), likes: sum('likes'), comments: sum('comments'), shares: sum('shares') }
}

/** One count over the last days, and how much it changed between the first and last note in that time. Days without a note are left out. */
export function growth(days: GrowthDay[], what: 'followers' | 'likes' | 'views', last: number, now = Date.now()) {
  const points = days.flatMap((d) => { const value = d[what]; return value === null || now - Date.parse(`${d.date}T12:00:00`) > (last + 0.5) * DAY ? [] : [{ date: d.date, value }] })
  return { points, change: points.length > 1 ? points.at(-1)!.value - points[0].value : null }
}

// --- TikTok and voiceovers ---
export const POST_PIECE = 10 * 1024 * 1024
/** The next piece of a video to send. YouTube needs every piece but the last to be a multiple of 256 KB, which POST_PIECE is. */
export const nextPiece = (r: { received: number; size: number }): [number, number] => [r.received, Math.min(r.received + POST_PIECE, r.size)]
/** TikTok can refuse a post as spam, and sending it the same way again tends to fail too. */
export const blockedAsSpam = (r: { site: string; status: string; error: string | null }) => r.site === 'tiktok' && r.status === 'failed' && /\bspam\b/i.test(r.error ?? '')
/** The earlier post of this very file to the same site, if it went out, is on its way or is set for later. Refused and cancelled ones do not count. */
export const samePost = <T extends { site: string; fileName: string; size: number; status: string }>(posts: T[], f: { site: string; fileName: string; size: number }): T | undefined =>
  posts.find((p) => p.site === f.site && p.fileName === f.fileName && p.size === f.size && ['posted', 'posting', 'publishing'].includes(p.status))
/** When a post went out or failed: its set time once that has passed, otherwise when it was sent. */
export const wentOut = (p: { at: string | null; createdAt: string }, now = Date.now()) => (p.at && Date.parse(p.at) <= now ? p.at : p.createdAt)
/** Posts of the last three days that did not go out. A scheduled one fails when nobody is looking, so Overview has to say it. Trying the same file again, with luck, clears it. */
export const missed = <T extends { site: string; fileName: string; status: string; at: string | null; createdAt: string }>(posts: T[], now = Date.now()): T[] =>
  posts.filter((p) => p.status === 'failed' && now - Date.parse(wentOut(p, now)) < 3 * DAY
    && !posts.some((o) => o.site === p.site && o.fileName === p.fileName && o.createdAt > p.createdAt && ['posted', 'posting', 'publishing'].includes(o.status)))
type Timed = { site: string; status: string; error: string | null; at: string | null; createdAt: string }
/** When the user's TikToks went out or are due: the posts made here, the ones TikTok refused as spam, and the ones already on the profile. */
export const tiktokTimes = (posts: Timed[], mine: { publishedAt: string }[] = []): number[] => [
  ...posts.filter((p) => p.site === 'tiktok' && (p.status === 'posted' || p.status === 'publishing' || p.status === 'posting' || blockedAsSpam(p))).map((p) => Date.parse(p.at ?? p.createdAt)),
  ...mine.map((v) => Date.parse(v.publishedAt)),
]
/** The nearest other TikTok within an hour of this time, or null. TikTok may take posts that close together for spam. */
export const tooClose = (times: number[], when: number): number | null =>
  times.filter((t) => Math.abs(t - when) < HOUR).sort((a, b) => Math.abs(a - when) - Math.abs(b - when))[0] ?? null
/** The first moment from this time on that is an hour or more from every other TikTok, rounded up to 5 minutes. */
export function clearTime(times: number[], when: number): number {
  const mark = (t: number) => Math.ceil(t / 300_000) * 300_000
  return [...times].sort((a, b) => a - b).reduce((t, x) => (Math.abs(x - t) < HOUR ? mark(x + HOUR) : t), mark(when))
}
const captionStart = (s: string) => [...s.replace(/\s+/g, ' ').trim()].slice(0, TIKTOK_CAPTION_SEEN - 10).join('')
/** Whether one of the user's own TikToks is this post. Only the start of the caption can be compared, because TikTok shortens long ones for apps. */
export const sameTikTok = (post: { text: string; createdAt: string }, v: { description: string; publishedAt: string }) =>
  captionStart(post.text).length >= 8 && captionStart(v.description) === captionStart(post.text) && Date.parse(v.publishedAt) >= Date.parse(post.createdAt)
/** What the file itself says about a video, read in the window before it is sent. */
export interface VideoFacts { seconds: number; width: number; height: number }
/** YouTube turns an upright or square video of up to three minutes into a Short by itself. */
export const becomesShort = (v: VideoFacts) => v.height >= v.width && v.seconds <= SHORT_MAX_SEC
/** Leaves only the words to be spoken: drops headings, [stage directions], timestamps, speaker labels and formatting. */
export const spokenWords = (script: string) => script
  .replace(/\[[^\]\n]*\]/g, ' ')
  .split('\n')
  .filter((l) => !/^\s*(#|-{3,}|\*{3,})/.test(l))
  .map((l) => l.replace(/\*\*|__|`/g, '').replace(/^\s*(?:[-*]\s+)?(?:\(?\d{1,2}:\d{2}(?:\s*[-\u2013]\s*\d{1,2}:\d{2})?\)?:?\s*)?/, '').replace(/^(?:narrator|voice ?over|vo|host)\s*:\s*/i, '').replace(/\s+/g, ' ').trim())
  .join('\n').replace(/\n{3,}/g, '\n\n').trim()
