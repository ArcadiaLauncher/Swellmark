// The one place posts start. YouTube videos go straight to YouTube (direct.ts). TikToks go through Buffer (buffer.com), which TikTok has approved:
// TikTok keeps posts from unapproved apps private and does not approve personal ones.
import { randomUUID } from 'node:crypto'
import { open, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { blockedAsSpam, clearTime, nextPiece, samePost, sameTikTok, tagChars, tiktokTimes, tooClose, wentOut } from '../shared/metrics.ts'
import type { Post, PostAccount, PostSite, YouTubeDetails } from '../shared/types.ts'
import { AppError, config } from './config.ts'
import { askUpload, checkVideos, openUpload, sendPiece, youtubeAccount } from './direct.ts'
import { fileInFolder } from './files.ts'
import { myTikTok, tiktokStatus } from './tiktok.ts'

// Beside the other TikTok data, because it is never sample data.
const db = new DatabaseSync(path.join(config.dataDir, 'tiktok.db'))
db.exec('PRAGMA busy_timeout = 4000; CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, url TEXT NOT NULL, status TEXT NOT NULL, post_id TEXT, record TEXT NOT NULL, at INTEGER NOT NULL)')

const SCOPES_OFF = 'This Buffer key may not do that. In Buffer, make a new key that may read your account and read and write posts and assets, then save it in Settings.'
const KEY_OFF = 'Buffer does not accept the saved key. Make a new one in Buffer and save it in Settings.'
const STOPPED = 'It stopped before it finished. Nothing was posted. Start it again.'
const UNSURE = 'Buffer did not confirm the post, so the video may or may not be posted. Look at Buffer and your account before you send it again.'
const offline = () => new AppError('offline', 'Could not reach Buffer. Check your internet connection and try again.', 502)
/** Buffer counts over 15 minutes, a day and 30 days, so a wait can be minutes or weeks. */
function howLong(seconds: number) {
  const [n, unit] = seconds < 90 * 60 ? [seconds / 60, 'minute'] : seconds < 48 * 3600 ? [seconds / 3600, 'hour'] : [seconds / 86_400, 'day']
  const whole = Math.max(1, Math.ceil(n))
  return `${whole} ${unit}${whole === 1 ? '' : 's'}`
}
const busy = (res: Response) => new AppError('buffer_busy', `Buffer’s limit for now is used up. Try again in ${howLong(Number(res.headers.get('retry-after')) || 60)}.`, 429)
function refusal(res: Response) {
  if (res.status === 401) return new AppError('buffer_key', KEY_OFF, 401)
  if (res.status === 403) return new AppError('buffer_scope', SCOPES_OFF, 403)
  return res.status === 429 ? busy(res) : null
}

async function ask<T>(query: string, variables: unknown, key = config.bufferKey): Promise<T> {
  if (!key) throw new AppError('buffer_not_set_up', 'Add your Buffer key in Settings first.', 401)
  const res = await fetch(`${config.bufferBase}/`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(30_000) }).catch(() => { throw offline() })
  const no = refusal(res)
  if (no) throw no
  const r = await res.json().catch(() => null) as { data?: T | null; errors?: { message?: string; extensions?: { code?: string } }[] } | null
  const e = r?.errors?.[0]
  // Buffer's guides disagree on whether a bad key gives 401 or an error with status 200, so both are handled.
  if (e?.extensions?.code === 'UNAUTHORIZED') throw new AppError('buffer_key', KEY_OFF, 401)
  if (e?.extensions?.code === 'FORBIDDEN') throw new AppError('buffer_scope', SCOPES_OFF, 403)
  if (e?.extensions?.code === 'NOT_FOUND') throw new AppError('buffer_gone', 'Buffer no longer has this post.', 404)
  if (e) throw new AppError('buffer', `Buffer answered: ${(e.message ?? 'no reason given').slice(0, 300)}`, 502)
  if (!r?.data) throw new AppError('buffer_no_answer', 'Buffer had a problem. Try again in a minute.', 502)
  return r.data
}

// --- Accounts ---
const organizations = async (key?: string) => (await ask<{ account: { organizations: { id: string }[] } }>('query { account { organizations { id } } }', {}, key)).account.organizations
export async function checkBufferKey(key: string) {
  await organizations(key).catch((e: AppError) => { throw e.code === 'buffer_key' ? new AppError('key_refused', 'Buffer does not accept that key. Copy the API key itself from Buffer’s API page, not a client ID or client secret. If it still fails, make a new key there.') : e })
}
export const bufferConfigured = () => Boolean(config.bufferKey)
const NAME = { youtube: 'YouTube', tiktok: 'TikTok' }
let known: { at: number; list: PostAccount[] } | null = null
/** The user's own YouTube channel, and the TikTok accounts connected in Buffer. */
export async function postAccounts(site?: PostSite, fresh = false): Promise<PostAccount[]> {
  if (site) return site === 'youtube' ? youtubeAccount(fresh) : bufferAccounts(fresh)
  return [...await youtubeAccount(fresh), ...(bufferConfigured() ? await bufferAccounts(fresh) : [])]
}
/** The TikTok accounts connected in Buffer. Kept for an hour once one is ready, because Buffer allows about 1,000 requests in 30 days. */
async function bufferAccounts(fresh = false): Promise<PostAccount[]> {
  if (!fresh && known && Date.now() - known.at < (known.list.some((a) => a.ready) ? 3_600_000 : 60_000)) return known.list
  const list: PostAccount[] = []
  for (const { id } of await organizations()) {
    const r = await ask<{ channels: { id: string; name: string; displayName: string | null; service: string; isDisconnected: boolean; isLocked: boolean }[] }>(
      'query Channels($input: ChannelsInput!) { channels(input: $input) { id name displayName service isDisconnected isLocked } }', { input: { organizationId: id } })
    for (const c of r.channels) {
      if (c.service.toLowerCase() === 'tiktok') list.push({ id: c.id, site: 'tiktok', organization: id, name: c.displayName || c.name, ready: !c.isDisconnected && !c.isLocked })
    }
  }
  known = { at: Date.now(), list }
  return list
}

// --- Posts ---
export const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.avi', '.webm']
type Row = { url: string; post_id: string | null; record: string; at: number }
const row = (id: string) => {
  const r = db.prepare('SELECT url, post_id, record, at FROM posts WHERE id = ?').get(id) as Row | undefined
  if (!r) throw new AppError('no_upload', 'That post was not found.', 404)
  return { url: r.url, postId: r.post_id, at: r.at, rec: JSON.parse(r.record) as Post }
}
const save = (rec: Post) => { db.prepare('UPDATE posts SET record = ?, status = ?, at = ? WHERE id = ?').run(JSON.stringify(rec), rec.status, Date.now(), rec.id); return rec }
const fail = (rec: Post, error: string) => save({ ...rec, status: 'failed', error })
/** Newest first by when they go out, not by when they were set up: a post that failed last night has to be near the top. */
export const listPosts = (site?: PostSite) => (db.prepare('SELECT record FROM posts ORDER BY rowid DESC LIMIT 200').all() as { record: string }[]).map((r) => JSON.parse(r.record) as Post)
  .filter((p) => !site || p.site === site).sort((a, b) => Date.parse(b.at ?? b.createdAt) - Date.parse(a.at ?? a.createdAt)).slice(0, 50)

const youtube = z.object({
  title: z.string().trim().min(1, 'Add a title.').max(100, 'YouTube allows 100 characters in a title.').refine((s) => !/[<>]/.test(s), 'Titles cannot contain < or >.'),
  categoryId: z.string().regex(/^\d+$/).default('20'),
  privacy: z.enum(['private', 'unlisted', 'public']).default('private'),
  madeForKids: z.boolean({ error: 'Say whether the video is made for kids. YouTube requires an answer.' }),
  tags: z.array(z.string().trim().min(1)).refine((t) => tagChars(t) <= 500, 'YouTube allows 500 characters of tags.').default([]),
  notify: z.boolean().default(true),
})
export interface NewPost { site: PostSite; name: string; size: number; text: string; account?: string; /** Scheduled for this time. Right away without it. */ at?: string; youtube?: unknown }
const soon = (at: string | undefined, ms: number) => at !== undefined && !(Date.parse(at) > Date.now() + ms)
export async function startPost(p: NewPost): Promise<Post> {
  const direct = p.site === 'youtube', site = NAME[p.site]
  if (!VIDEO_EXT.includes(path.extname(p.name).toLowerCase())) throw new AppError('not_video', 'Use an MP4, MOV, M4V, AVI or WebM video.')
  if (!p.size) throw new AppError('empty_file', 'That file is empty.')
  if (!direct && p.size > 1000 ** 3) throw new AppError('too_big', 'Buffer allows videos up to 1 GB.')
  const text = p.text.trim()
  let details: YouTubeDetails | undefined
  if (p.site === 'youtube') {
    const r = youtube.safeParse(p.youtube)
    if (!r.success) throw new AppError('bad_details', r.error.issues[0].message)
    details = r.data
    if (Buffer.byteLength(text) > 5000) throw new AppError('too_long', 'YouTube allows 5,000 bytes in a description.')
    if (/[<>]/.test(text)) throw new AppError('bad_details', 'Descriptions cannot contain < or >.')
    if (p.at && details.privacy !== 'public') throw new AppError('bad_details', 'A scheduled video goes public at that time. Choose public, or leave out the time.')
  } else if (text.length > 2200) throw new AppError('too_long', 'TikTok allows captions of up to 2,200 characters.')
  if (soon(p.at, 5 * 60_000)) throw new AppError('bad_details', 'Pick a time at least 5 minutes from now.')
  const accounts = await postAccounts(p.site)
  if (direct && !accounts.length) throw new AppError('not_connected', 'Sign in with Google in Settings first, so Swellmark can post to your channel.', 401)
  if (!accounts.length) throw new AppError('no_account', `Buffer has no ${site} account yet. Connect yours in Buffer, then try again.`, 409)
  if (!p.account && accounts.length > 1) throw new AppError('which_account', `Choose the ${site} account: ${accounts.map((a) => a.name).join(', ')}.`)
  const to = p.account ? accounts.find((a) => a.id === p.account || a.name === p.account) : accounts[0]
  if (!to) throw new AppError('no_account', `That ${site} account is not connected.`, 404)
  if (direct && !to.ready) throw new AppError('google_sign_in', 'Your Google sign-in does not allow uploads yet. Sign in again in Settings and tick every box.', 403)
  if (!to.ready) { known = null; throw new AppError('no_account', `Buffer has lost its connection to ${to.name}. Connect it again in Buffer, then try again.`, 409) }

  const add = (url: string) => {
    const rec: Post = { id: randomUUID(), site: p.site, ...(direct ? { direct } : {}), fileName: path.basename(p.name), size: p.size, received: 0, text, ...(details ? { youtube: details } : {}), at: p.at ? new Date(p.at).toISOString() : null, account: { id: to.id, name: to.name }, status: 'uploading', error: null, link: null, createdAt: new Date().toISOString() }
    db.prepare('INSERT INTO posts VALUES (?, ?, ?, NULL, ?, ?)').run(rec.id, url, rec.status, JSON.stringify(rec), Date.now())
    return rec
  }
  if (details) return add(await openUpload({ size: p.size, text, at: p.at ? new Date(p.at).toISOString() : null, youtube: details }))

  const meta = Object.entries({ filename: path.basename(p.name), organizationId: to.organization }).map(([k, v]) => `${k} ${Buffer.from(v).toString('base64')}`).join(',')
  const base = `${config.bufferUploadBase}/uploads`
  const res = await fetch(base, { method: 'POST', headers: { Authorization: `Bearer ${config.bufferKey}`, 'Tus-Resumable': '1.0.0', 'Upload-Length': String(p.size), 'Upload-Metadata': meta }, signal: AbortSignal.timeout(30_000) }).catch(() => { throw offline() })
  const no = refusal(res)
  if (no) throw no
  const where = res.headers.get('location')
  if (!res.ok || !where) throw new AppError('buffer', `Buffer did not accept the video (${res.status}).`, 502)
  const url = new URL(where, base)
  if (url.origin !== new URL(base).origin) throw new AppError('buffer', 'Buffer sent the upload to an unknown address, so it was stopped.', 502) // the key goes with every piece
  return add(url.href)
}

function onYouTube(rec: Post, videoId: string) {
  db.prepare('UPDATE posts SET post_id = ? WHERE id = ?').run(videoId, rec.id)
  return save({ ...rec, received: rec.size, status: 'publishing', link: `https://www.youtube.com/watch?v=${videoId}` })
}
const auth = () => ({ Authorization: `Bearer ${config.bufferKey}`, 'Tus-Resumable': '1.0.0' })
export async function sendPostPiece(id: string, start: number, bytes: Uint8Array): Promise<Post> {
  const { rec, url } = row(id)
  if (rec.status !== 'uploading' || start !== rec.received) return rec
  const [, end] = nextPiece(rec)
  if (start + bytes.length !== end) throw new AppError('bad_chunk', 'That piece of the file has the wrong size.')
  if (rec.direct) {
    const got = await sendPiece(rec, url, start, bytes)
    if ('failed' in got) return fail(rec, got.failed)
    if ('received' in got) return save({ ...rec, received: got.received })
    return onYouTube(rec, got.videoId)
  }
  const res = await fetch(url, { method: 'PATCH', headers: { ...auth(), 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': String(start) }, body: bytes as BodyInit, signal: AbortSignal.timeout(300_000) }).catch(() => null)
  if (!res || res.status >= 500) throw offline()
  const no = refusal(res)
  if (no) throw no
  if (res.status === 409 && end < rec.size) {
    // The piece may have arrived although the answer got lost.
    const head = await fetch(url, { method: 'HEAD', headers: auth(), signal: AbortSignal.timeout(30_000) }).catch(() => { throw offline() })
    if (Number(head.headers.get('upload-offset')) === end) return save({ ...rec, received: end })
  }
  if (!res.ok) return fail(rec, `Buffer did not accept the video (${res.status}). Nothing was posted. Start it again.`)
  if (end < rec.size) return save({ ...rec, received: end })
  const asset = await res.json().catch(() => null) as { id?: string; status?: string } | null
  if (!asset?.id || asset.status === 'failed') return fail({ ...rec, received: end }, 'Buffer could not read the video. Nothing was posted. Start it again.')
  return publish({ ...rec, received: end }, asset.id)
}

/** No answer about AI is sent, not even "no": the user chose to add that label themself.
 * Runs once per video and is never repeated by itself: a second try could post the video twice. */
async function publish(rec: Post, asset: string): Promise<Post> {
  if (rec.at && soon(rec.at, 60_000)) return fail(rec, 'The time you picked passed while the video was uploading. Nothing was posted.')
  if (!db.prepare("UPDATE posts SET status = 'posting' WHERE id = ? AND status = 'uploading'").run(rec.id).changes) return row(rec.id).rec
  rec = save({ ...rec, status: 'posting' })
  try {
    const { createPost: r } = await ask<{ createPost: { post?: { id: string }; message?: string } }>(
      'mutation CreatePost($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id } } ... on MutationError { message } } }',
      { input: { channelId: rec.account.id, text: rec.text, schedulingType: 'automatic', ...(rec.at ? { mode: 'customScheduled', dueAt: rec.at } : { mode: 'shareNow' }), needsApproval: false, assets: [{ video: { id: asset } }] } })
    if (r?.message) { known = null; return fail(rec, `Buffer did not post it: ${r.message.slice(0, 300)}`) } // the account may have changed there
    if (!r?.post?.id) return fail(rec, UNSURE)
    db.prepare('UPDATE posts SET post_id = ? WHERE id = ?').run(r.post.id, rec.id)
    return save({ ...rec, status: 'publishing' })
  } catch (e) {
    // Only these are refused before Buffer does anything.
    if (e instanceof AppError && ['buffer_key', 'buffer_scope', 'buffer_busy'].includes(e.code)) return fail(rec, `${e.message} Nothing was posted.`)
    return fail(rec, e instanceof AppError && e.code === 'buffer' ? `${e.message} ${UNSURE}` : UNSURE)
  }
}

type Remote = { status: string; schedulingType: string | null; dueAt: string | null; externalLink: string | null; error: { message: string } | null }
/** Sets a waiting TikTok aside when Buffer no longer has it. */
const gone = (rec: Post) => rec.at && Date.parse(rec.at) > Date.now()
  ? save({ ...rec, status: 'cancelled', error: 'It was deleted in Buffer, so it does not go out.' })
  : fail(rec, 'Buffer no longer has this post, so Swellmark cannot see whether it went out. Look at your TikTok before you post it again.')
export async function checkPost(id: string): Promise<Post> {
  const { rec, postId, at, url } = row(id)
  if (rec.status === 'uploading') {
    if (Date.now() - at < 330_000) return rec // a piece may still be on its way: each gets 5 minutes
    if (!rec.direct) return fail(rec, STOPPED) // Buffer is asked to post only after the last piece
    const got = await askUpload(rec, url)
    return 'videoId' in got ? onYouTube(rec, got.videoId) : fail(rec, 'failed' in got ? got.failed : STOPPED)
  }
  if (rec.status === 'posting' && Date.now() - at > 120_000) return fail(rec, UNSURE) // Swellmark closed in the middle
  if (rec.status !== 'publishing' || !postId) return rec
  if (rec.direct) return save((await checkVideos([{ rec, videoId: postId }]))[0])
  const r = await ask<{ post: Remote | Remote[] | null }>('query Post($input: PostInput!) { post(input: $input) { status schedulingType dueAt externalLink error { message } } }', { input: { id: postId } })
    .catch((e) => { if (e instanceof AppError && e.code === 'buffer_gone') return { post: null }; throw e })
  const now = row(id).rec
  if (now.status !== rec.status || now.at !== rec.at) return now // moved or cancelled while Buffer was answering
  const p = Array.isArray(r.post) ? r.post[0] : r.post
  if (!p) return gone(rec)
  // Buffer also calls a reminder "sent", although nothing is on TikTok then.
  if (p.schedulingType === 'notification') return fail(rec, 'Buffer kept this as a reminder to post it by hand, so it is not on your TikTok. Open Buffer and switch the post to automatic.')
  if (p.status === 'sent') return save({ ...rec, status: 'posted', link: p.externalLink && /^https:\/\//.test(p.externalLink) ? p.externalLink : null })
  if (p.status === 'error') return fail(rec, `${NAME[rec.site]} did not take it: ${(p.error?.message ?? 'no reason given').slice(0, 300)}`)
  if (p.status === 'needs_approval' || p.status === 'draft') return fail(rec, 'Buffer is holding this post and has not sent it. Open Buffer to finish it.')
  if (p.status === 'scheduled' && rec.at && p.dueAt && Date.parse(p.dueAt) !== Date.parse(rec.at)) return save({ ...rec, at: new Date(p.dueAt).toISOString() }) // moved in Buffer itself
  return rec
}

// --- TikToks waiting at Buffer ---
function waiting(id: string) {
  const { rec, postId } = row(id)
  if (rec.direct) throw new AppError('on_youtube', 'YouTube already has this video. Change its time or delete it in YouTube Studio.', 409)
  if (rec.status === 'cancelled') throw new AppError('cancelled', 'This post is already cancelled.', 409)
  if (rec.status !== 'publishing' || !postId || !rec.at || Date.parse(rec.at) < Date.now() + 60_000) throw new AppError('too_late', 'It is too late to change this post. It is going out now or already went out.', 409)
  return { rec, postId }
}
/** Takes a scheduled TikTok back out of Buffer, so it never goes out. */
export async function cancelPost(id: string): Promise<Post> {
  const { rec, postId } = waiting(id)
  type Answer = { deletePost: { id?: string; message?: string } }
  const { deletePost: r } = await ask<Answer>('mutation DeletePost($input: DeletePostInput!) { deletePost(input: $input) { ... on DeletePostSuccess { id } ... on MutationError { message } } }', { input: { id: postId } })
    .catch((e): Answer => { if (e instanceof AppError && e.code === 'buffer_gone') return { deletePost: { id: postId } }; throw e }) // an earlier try got through although its answer got lost
  if (!r?.id) throw new AppError('buffer', `Buffer did not cancel it, so it still goes out. ${r?.message ? `Its reason: ${r.message.slice(0, 300)}` : 'Try again, or delete it in Buffer.'}`, 502)
  return save({ ...rec, status: 'cancelled', error: null })
}
/** Gives a scheduled TikTok another time. Setting the same time twice changes nothing, so this may be repeated. */
export async function movePost(id: string, at: string): Promise<Post> {
  const { rec, postId } = waiting(id)
  if (soon(at, 5 * 60_000)) throw new AppError('bad_details', 'Pick a time at least 5 minutes from now.')
  const dueAt = new Date(at).toISOString()
  const { editPost: r } = await ask<{ editPost: { post?: { id: string; dueAt: string | null }; message?: string } }>(
    'mutation EditPost($input: EditPostInput!) { editPost(input: $input) { ... on PostActionSuccess { post { id dueAt } } ... on MutationError { message } } }', { input: { id: postId, mode: 'customScheduled', dueAt } })
  if (!r?.post?.id) throw new AppError('buffer', `Buffer did not change the time. ${r?.message ? `Its reason: ${r.message.slice(0, 300)}` : 'Try again, or change it in Buffer.'}`, 502)
  return save({ ...rec, at: r.post.dueAt ? new Date(r.post.dueAt).toISOString() : dueAt })
}

// --- TikToks refused as spam, and times that are too close together ---
/** The user says they posted a refused TikTok themself. */
export function postedByHand(id: string): Post {
  const { rec } = row(id)
  if (!blockedAsSpam(rec)) throw new AppError('not_refused', 'Only a video that TikTok refused as spam can be marked as posted by hand.', 409)
  return save({ ...rec, status: 'posted', byHand: true, error: null })
}
const videoNumber = (link: string | null) => /\/video\/(\d+)/.exec(link ?? '')?.[1]
/** Looks for posts on the user's own TikTok profile. It shows that one went out without asking Buffer,
 * and that one which was refused, taken back or deleted in Buffer went up another way after all. */
async function findOnProfile() {
  const now = Date.now(), all = listPosts('tiktok').filter((p) => now - Date.parse(wentOut(p)) < 30 * 864e5)
  const due = all.filter((p) => (p.status === 'publishing' || p.status === 'posted') && !p.link && !(p.at && Date.parse(p.at) > now))
  const never = all.filter((p) => p.status === 'failed' || p.status === 'cancelled')
  if (!(due.length + never.length) || !tiktokStatus().stats) return
  const { videos } = await myTikTok()
  const ours = new Set(all.filter((p) => p.status === 'posted' && !p.byHand && p.link).map((p) => videoNumber(p.link)))
  const find = (rec: Post, from: number) => videos.find((v) => sameTikTok(rec, v) && Date.parse(v.publishedAt) >= from && !(v.url && ours.has(videoNumber(v.url))))
  for (const rec of due) {
    const v = find(rec, Date.parse(rec.at ?? rec.createdAt) - 600_000) // an earlier one with the same caption is another video
    if (!v) continue
    if (v.url && !rec.byHand) ours.add(videoNumber(v.url))
    save({ ...rec, status: 'posted', error: null, link: v.url || null })
  }
  for (const rec of never) {
    const v = find(rec, 0)
    if (v) save({ ...rec, status: 'posted', byHand: true, error: null, link: v.url || null })
  }
}
/** When the user's other TikToks go out, or went out in the last hours. */
export async function otherTikToks(): Promise<number[]> {
  const own = tiktokStatus().stats ? await myTikTok().then((a) => a.videos, () => []) : []
  return [...new Set(tiktokTimes(listPosts('tiktok'), own))].filter((t) => t > Date.now() - 2 * 3_600_000).sort((a, b) => a - b)
}
/** Tells Claude why this is a bad moment for a TikTok, or null when no other one is near. */
export async function crowded(at?: string): Promise<string | null> {
  const others = await otherTikToks(), when = at ? Date.parse(at) : Date.now()
  const near = tooClose(others, when)
  if (near === null) return null
  const clear = clearTime(others, Math.max(when, Date.now() + 6 * 60_000))
  const say = (t: number) => new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
  return `Another of the user’s TikToks ${near > Date.now() ? 'goes out' : 'was sent'} at ${say(near)}, less than an hour from this one, and TikTok may take posts that close together for spam. The first time an hour clear of the others is ${say(clear)} (${new Date(clear).toISOString()}).`
}

const looked = new Map<string, number>()
/** Nothing tells Swellmark when a post goes out, so a list of posts asks about the ones still on their way, each at most every 10 minutes.
 * YouTube answers for all of them in one lookup, and so does the user's own TikTok. Buffer answers for one at a time and limits requests, so it is asked last, about three, and only once they are due. */
export async function refreshedPosts(site?: PostSite): Promise<Post[]> {
  const now = Date.now(), look = () => (site === 'youtube' ? null : findOnProfile().catch(() => null)), quiet = (p: Post) => now - row(p.id).at
  // Cut off, for example because Swellmark was closed in the middle. Nothing else would ever say so.
  await Promise.allSettled(listPosts(site).filter((p) => (p.status === 'uploading' || p.status === 'posting') && quiet(p) > 600_000).map((p) => checkPost(p.id)))
  await look()
  const going = listPosts(site).filter((p) => p.status === 'publishing' && now - Date.parse(p.at ?? p.createdAt) < 30 * 864e5 && now - (looked.get(p.id) ?? 0) > 600_000)
  const straight = going.filter((p) => p.direct), buffered = going.filter((p) => !p.direct && !(p.at && Date.parse(p.at) > now)).slice(0, 3)
  for (const p of [...straight, ...buffered]) looked.set(p.id, now)
  const videos = straight.flatMap((rec) => { const videoId = row(rec.id).postId; return videoId ? [{ rec, videoId }] : [] })
  // Whatever cannot be asked right now, the list still shows what was last known.
  await Promise.allSettled([
    videos.length ? checkVideos(videos).then((list) => { list.forEach(save) }) : null,
    ...buffered.map((p) => checkPost(p.id)),
  ])
  if (buffered.length) await look() // one that Buffer calls refused may be up already
  return listPosts(site).map((p) => (p.status === 'uploading' && quiet(p) > 120_000 ? { ...p, stopped: true } : p))
}

// --- For Claude: only files in the videos folder ---
/** Every post ever made here, with when it last changed. A send that has been quiet for ten minutes was given up. */
const everyPost = () => (db.prepare('SELECT record, at FROM posts ORDER BY rowid DESC').all() as { record: string; at: number }[]).map((r) => ({ ...JSON.parse(r.record) as Post, changed: r.at }))
  .map((p) => (p.status === 'uploading' && Date.now() - p.changed < 600_000 ? { ...p, status: 'posting' as const } : p))
const inTime = (p: Post) => p.at !== null && Date.parse(p.at) > Date.now()
/** The files, and where each was already sent from here. */
export async function uploadableFiles() {
  await refreshedPosts() // an old answer could call a video that is already up not posted
  const names = (await readdir(config.uploadFolder)).filter((n) => VIDEO_EXT.includes(path.extname(n).toLowerCase())), posts = everyPost()
  return Promise.all(names.map(async (name) => {
    const { size } = await stat(path.join(config.uploadFolder, name))
    const on = (site: PostSite) => { const p = samePost(posts, { site, fileName: name, size }); return p ? { [site]: p.status === 'posted' ? 'posted' : inTime(p) ? `set for ${p.at}` : 'on its way' } : {} }
    return { name, size, ...on('youtube'), ...on('tiktok') }
  }))
}
/** Tells Claude when this very file already went to that site, or null. */
export async function sentBefore(site: PostSite, name: string): Promise<string | null> {
  const file = await fileInFolder(config.uploadFolder, name)
  await refreshedPosts(site)
  const old = samePost(everyPost(), { site, fileName: path.basename(file), size: (await stat(file)).size })
  if (!old) return null
  const day = new Date(old.at ?? old.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
  return `This same file ${inTime(old) ? `is already set to go out on ${NAME[site]} at ${day}` : `was already sent to ${NAME[site]} on ${day}`}${old.link && !inTime(old) ? ` (${old.link})` : ''}.${site === 'tiktok' ? ' TikTok may block a repeat as spam.' : ' A second copy would be a separate video.'}`
}
export async function postFromFolder(p: Omit<NewPost, 'size'>): Promise<Post> {
  const file = await fileInFolder(config.uploadFolder, p.name)
  const rec = await startPost({ ...p, size: (await stat(file)).size })
  void pump(rec, file)
  return rec
}
async function pump(rec: Post, file: string) {
  const fh = await open(file)
  try {
    for (let misses = 0; rec.status === 'uploading';) {
      const [from, to] = nextPiece(rec)
      const buf = Buffer.alloc(to - from)
      await fh.read(buf, 0, buf.length, from)
      try { rec = await sendPostPiece(rec.id, from, buf); misses = 0 } catch (e) {
        if (++misses > 5) throw e
        await new Promise((r) => setTimeout(r, 1000 * 2 ** misses))
      }
    }
  } catch (e) {
    // YouTube may have the whole video although its answer got lost. checkPost finds out.
    if (!(rec.direct && nextPiece(rec)[1] === rec.size && e instanceof AppError && e.code === 'offline')) fail(rec, `${(e as Error).message} Nothing was posted.`)
  } finally { await fh.close() }
}
export function wipePosts() { db.exec('DELETE FROM posts'); known = null }
