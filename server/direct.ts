// Posts to the user's own YouTube channel with YouTube's official upload, without Buffer and its daily limit.
// Since 2 November 2026 YouTube lets apps it has not reviewed post publicly. Only buffer.ts calls this.
import type { Post, PostAccount } from '../shared/types.ts'
import { AppError, config } from './config.ts'
import { accessToken, googleError, mayUpload, signedInTo } from './google.ts'
import { cached } from './db.ts'
import { signedInChannel, spend, videoStates, type VideoState } from './youtube.ts'

const offline = () => new AppError('offline', 'Could not reach YouTube. Check your internet connection and try again.', 502)

/** The signed-in channel, or none. ready is false when the sign-in may only read. */
export async function youtubeAccount(fresh = false): Promise<PostAccount[]> {
  const who = signedInTo()
  if (!who) return []
  const ready = await mayUpload()
  const c = await cached(`signed-in:${who}`, fresh ? 0 : 3_600_000, signedInChannel)
  return c ? [{ id: c.id, site: 'youtube', organization: '', name: c.title, ready }] : []
}

/** Opens an upload and returns its address. No answer about AI is sent: the user chose to add that label themself. */
export async function openUpload(p: Pick<Post, 'size' | 'text' | 'at'> & { youtube: NonNullable<Post['youtube']> }): Promise<string> {
  const y = p.youtube, token = await accessToken()
  spend('upload')
  const res = await fetch(`${config.apiBase}/upload/youtube/v3/videos?${new URLSearchParams({ uploadType: 'resumable', part: 'snippet,status', notifySubscribers: String(y.notify) })}`, {
    method: 'POST', signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(p.size), 'X-Upload-Content-Type': 'application/octet-stream' },
    body: JSON.stringify({
      snippet: { title: y.title, description: p.text, tags: y.tags ?? [], categoryId: y.categoryId },
      // A scheduled video has to start private. YouTube itself makes it public at publishAt.
      status: { privacyStatus: p.at ? 'private' : y.privacy, ...(p.at ? { publishAt: p.at } : {}), selfDeclaredMadeForKids: y.madeForKids },
    }),
  }).catch(() => { throw offline() })
  if (!res.ok) throw await googleError(res)
  const url = res.headers.get('location')
  if (!url) throw new AppError('google', 'YouTube did not open an upload. Nothing was posted.', 502)
  if (new URL(url).origin !== new URL(config.apiBase).origin && !new URL(url).hostname.endsWith('.googleapis.com')) throw new AppError('google', 'YouTube sent the upload to an unknown address, so it was stopped.', 502) // the sign-in goes with every piece
  return url
}

type Arrived = { received: number } | { videoId: string } | { failed: string }
const unsure = new Set<string>()
async function put(url: string, headers: Record<string, string>, body: Uint8Array = new Uint8Array()): Promise<Arrived | null> {
  const token = await accessToken()
  const res = await fetch(url, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, ...headers }, body: body as BodyInit, signal: AbortSignal.timeout(300_000) }).catch(() => null)
  if (!res || res.status >= 500 || res.status === 429 || res.status === 401) return null
  if (res.status === 308) return { received: Number(/-(\d+)$/.exec(res.headers.get('range') ?? '')?.[1] ?? -1) + 1 }
  if (res.ok) { const v = await res.json().catch(() => null) as { id?: string } | null; return v?.id ? { videoId: v.id } : null }
  if (res.status === 404 || res.status === 410) return { failed: 'YouTube closed this upload. Nothing was posted. Start it again.' }
  return { failed: `${(await googleError(res)).message} Nothing was posted.` }
}
/** Asks YouTube how much of an upload it has. Safe to call at any time. */
export async function askUpload(rec: Post, url: string): Promise<Arrived> {
  const got = await put(url, { 'Content-Range': `bytes */${rec.size}` })
  if (!got) throw offline()
  return got
}
/** Sends one piece. If its answer gets lost, the next call first asks YouTube what arrived. One upload can only ever make one video, so this cannot post twice. */
export async function sendPiece(rec: Post, url: string, start: number, bytes: Uint8Array): Promise<Arrived> {
  if (unsure.has(rec.id)) {
    const got = await askUpload(rec, url)
    unsure.delete(rec.id)
    if (!('received' in got) || got.received !== start) return got
  }
  const got = await put(url, { 'Content-Range': `bytes ${start}-${start + bytes.length - 1}/${rec.size}`, 'Content-Type': 'application/octet-stream' }, bytes)
  if (!got || ('received' in got && got.received <= start)) { unsure.add(rec.id); throw offline() }
  return got
}

const REASONS: Record<string, string> = { duplicate: 'it is the same as a video you already have', length: 'it is too long for this channel', copyright: 'of a copyright claim', inappropriate: 'of its content rules', termsOfUse: 'of its terms of use', invalidFile: 'it could not read the file', emptyFile: 'the file is empty', codec: 'it cannot read this kind of video', conversion: 'it could not convert the video' }
type Verdict = Pick<Post, 'status' | 'error'> & Partial<Pick<Post, 'at'>>
function judge(rec: Post, s: VideoState | undefined): Verdict {
  if (!s) return { status: 'failed', error: 'YouTube no longer has this video. It may have been deleted there.' }
  if (s.uploadStatus === 'failed' || s.uploadStatus === 'rejected') {
    const why = s.failureReason ?? s.rejectionReason ?? ''
    return { status: 'failed', error: `YouTube did not take it${REASONS[why] ? ` because ${REASONS[why]}` : ''}. Open YouTube Studio to see more.` }
  }
  if (s.uploadStatus !== 'processed') return { status: 'publishing', error: null }
  if (rec.at) {
    if (s.privacyStatus === 'public') return { status: 'posted', error: null }
    if (s.publishAt) return { status: 'publishing', error: null, at: new Date(s.publishAt).toISOString() } // the user may have moved it in YouTube Studio
    return Date.parse(rec.at) > Date.now() - 600_000 ? { status: 'publishing', error: null } : { status: 'posted', error: 'YouTube has it, but it is not public. Open YouTube Studio to change that.' }
  }
  return { status: 'posted', error: s.privacyStatus === rec.youtube?.privacy ? null : `YouTube set it to ${s.privacyStatus}. Open YouTube Studio to change that.` }
}
/** Asks YouTube how videos are doing, so "posted" means YouTube said so. Up to 50 cost one lookup. */
export async function checkVideos(posts: { rec: Post; videoId: string }[]): Promise<Post[]> {
  const states = await videoStates(posts.map((p) => p.videoId))
  return posts.map(({ rec, videoId }) => ({ ...rec, ...judge(rec, states.get(videoId)) }))
}
