// Sends a video to YouTube in pieces, so a dropped connection can pick up where it stopped.
import { randomUUID } from 'node:crypto'
import { open, realpath, stat, readdir } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { tagChars } from '../shared/metrics.ts'
import type { UploadDetails, UploadRecord } from '../shared/types.ts'
import { AppError, config } from './config.ts'
import { db } from './db.ts'
import { accessToken, googleError } from './google.ts'
import { spend } from './youtube.ts'

/** Google needs every piece except the last to be a multiple of 256 KB. */
export const CHUNK = 8 * 1024 * 1024
export const VIDEO_EXT = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v', '.mpg', '.mpeg', '.wmv', '.flv', '.3gp']

export const detailsSchema = z.object({
  title: z.string().trim().min(1, 'Add a title.').max(100, 'YouTube allows 100 characters in a title.').refine((s) => !/[<>]/.test(s), 'Titles cannot contain < or >.'),
  description: z.string().refine((s) => Buffer.byteLength(s) <= 5000, 'YouTube allows 5,000 bytes in a description.').refine((s) => !/[<>]/.test(s), 'Descriptions cannot contain < or >.').default(''),
  tags: z.array(z.string().trim().min(1)).refine((t) => tagChars(t) <= 500, 'YouTube allows 500 characters of tags.').default([]),
  categoryId: z.string().regex(/^\d+$/).default('20'),
  privacy: z.enum(['private', 'unlisted', 'public']).default('private'),
  publishAt: z.string().datetime({ offset: true }).optional(),
  madeForKids: z.boolean({ error: 'Say whether the video is made for kids. YouTube requires an answer.' }),
  syntheticMedia: z.boolean({ error: 'Say whether the video has realistic AI-made or altered content.' }),
  paidPromotion: z.boolean().default(false),
  notify: z.boolean().default(true),
}).superRefine((d, ctx) => {
  if (d.publishAt && Date.parse(d.publishAt) < Date.now() + 5 * 60_000) ctx.addIssue({ code: 'custom', path: ['publishAt'], message: 'Pick a publish time at least 5 minutes from now.' })
})

export function parseDetails(input: unknown): UploadDetails {
  const r = detailsSchema.safeParse(input)
  if (!r.success) throw new AppError('bad_details', r.error.issues[0].message)
  return r.data
}

type Row = { session_url: string | null; record: string }
const load = (id: string) => {
  const row = db.prepare('SELECT session_url, record FROM uploads WHERE id = ?').get(id) as Row | undefined
  if (!row) throw new AppError('no_upload', 'That upload was not found.', 404)
  return { url: row.session_url, rec: JSON.parse(row.record) as UploadRecord }
}
const save = (rec: UploadRecord, url?: string | null) => {
  if (url === undefined) db.prepare('UPDATE uploads SET record = ? WHERE id = ?').run(JSON.stringify(rec), rec.id)
  else db.prepare('INSERT OR REPLACE INTO uploads VALUES (?, ?, ?, ?)').run(rec.id, url, JSON.stringify(rec), Date.now())
}
export const listUploads = () => (db.prepare('SELECT session_url, record FROM uploads ORDER BY at DESC LIMIT 200').all() as Row[]).map((r) => JSON.parse(r.record) as UploadRecord)

export async function startUpload(details: UploadDetails, file: { name: string; size: number }): Promise<UploadRecord> {
  if (!file.size) throw new AppError('empty_file', 'That file is empty.')
  if (file.size > 256 * 1024 ** 3) throw new AppError('too_big', 'YouTube allows files up to 256 GB.')
  if (!VIDEO_EXT.includes(path.extname(file.name).toLowerCase())) throw new AppError('not_video', `Pick a video file (${VIDEO_EXT.slice(0, 4).join(', ')} and similar).`)
  const rec: UploadRecord = { id: randomUUID(), fileName: path.basename(file.name), size: file.size, received: 0, status: 'uploading', videoId: null, error: null, details, createdAt: new Date().toISOString(), demo: config.demo }
  if (config.demo) { save(rec, null); return rec }

  const token = await accessToken()
  spend('upload')
  const res = await fetch(`${config.apiBase}/upload/youtube/v3/videos?${new URLSearchParams({ uploadType: 'resumable', part: 'snippet,status,paidProductPlacementDetails', notifySubscribers: String(details.notify) })}`, {
    method: 'POST', signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(file.size), 'X-Upload-Content-Type': 'application/octet-stream' },
    body: JSON.stringify({
      snippet: { title: details.title, description: details.description, tags: details.tags, categoryId: details.categoryId },
      // A scheduled video has to start private; YouTube makes it public at publishAt.
      status: { privacyStatus: details.publishAt ? 'private' : details.privacy, ...(details.publishAt ? { publishAt: details.publishAt } : {}), selfDeclaredMadeForKids: details.madeForKids, containsSyntheticMedia: details.syntheticMedia },
      paidProductPlacementDetails: { hasPaidProductPlacement: details.paidPromotion },
    }),
  })
  if (!res.ok) throw await googleError(res)
  const url = res.headers.get('location')
  if (!url) throw new AppError('google', 'Google did not open an upload.', 502)
  save(rec, url)
  return rec
}

async function put(url: string, headers: Record<string, string>, body?: Uint8Array): Promise<Response | null> {
  try {
    return await fetch(url, { method: 'PUT', headers: { Authorization: `Bearer ${await accessToken()}`, ...headers }, body: (body ?? new Uint8Array()) as BodyInit, signal: AbortSignal.timeout(300_000) })
  } catch (e) {
    if (e instanceof AppError) throw e
    return null // connection dropped: the caller asks Google how much arrived
  }
}

async function apply(rec: UploadRecord, res: Response): Promise<UploadRecord> {
  if (res.status === 308) rec.received = Number(/-(\d+)$/.exec(res.headers.get('range') ?? '')?.[1] ?? -1) + 1
  else if (res.ok) {
    const v = await res.json() as { id: string }
    Object.assign(rec, { received: rec.size, status: 'done', videoId: v.id })
  } else if (res.status === 404 || res.status === 410) Object.assign(rec, { status: 'failed', error: 'Google closed this upload because it waited too long. Start it again.' })
  else {
    const err = await googleError(res)
    if (res.status < 500 && res.status !== 429 && res.status !== 401) Object.assign(rec, { status: 'failed', error: err.message })
    else { save(rec); throw err }
  }
  save(rec)
  return rec
}

/** Asks Google how much has arrived. Safe to call at any time. */
export async function checkUpload(id: string): Promise<UploadRecord> {
  const { rec, url } = load(id)
  if (rec.status !== 'uploading' || rec.demo) return rec
  const res = await put(url!, { 'Content-Range': `bytes */${rec.size}` })
  if (!res) throw new AppError('offline', 'Could not reach YouTube. Your progress is saved.', 502)
  return apply(rec, res)
}

export async function sendChunk(id: string, start: number, bytes: Uint8Array): Promise<UploadRecord> {
  const { rec, url } = load(id)
  if (rec.status !== 'uploading') return rec
  if (start !== rec.received) return rec // out of step: the sender continues from `received`
  const end = start + bytes.length
  if (!bytes.length || end > rec.size || (end < rec.size && bytes.length % (256 * 1024) !== 0)) throw new AppError('bad_chunk', 'That piece of the file has the wrong size.')
  if (rec.demo) {
    rec.received = end
    if (end === rec.size) Object.assign(rec, { status: 'done', videoId: 'demo-upload' })
    save(rec)
    return rec
  }
  const res = await put(url!, { 'Content-Range': `bytes ${start}-${end - 1}/${rec.size}`, 'Content-Type': 'application/octet-stream' }, bytes)
  if (!res || res.status >= 500) return checkUpload(id)
  return apply(rec, res)
}

export async function setThumbnail(videoId: string, bytes: Uint8Array, type: string) {
  if (!['image/jpeg', 'image/png'].includes(type)) throw new AppError('bad_image', 'Use a JPG or PNG thumbnail.')
  if (bytes.length > 50 * 1024 * 1024) throw new AppError('bad_image', 'YouTube allows thumbnails up to 50 MB.')
  if (config.demo) return
  const token = await accessToken()
  spend('general', 50)
  const res = await fetch(`${config.apiBase}/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': type }, body: bytes as BodyInit, signal: AbortSignal.timeout(120_000) })
  if (!res.ok) throw await googleError(res)
}

/**
 * Changes who can see a video. Only for videos uploaded here: YouTube never reports the AI-content
 * answer back, so changing any other video could silently erase it.
 */
export async function setVisibility(videoId: string, privacy: UploadDetails['privacy'], publishAt?: string) {
  const mine = listUploads().find((u) => u.videoId === videoId)
  if (!mine) throw new AppError('not_ours', 'Swellmark can only change videos it uploaded in the last month. Change this one in YouTube Studio.', 404)
  if (publishAt && !(Date.parse(publishAt) > Date.now() + 5 * 60_000)) throw new AppError('bad_details', 'Pick a publish time at least 5 minutes from now.')
  if (config.demo) return
  const token = await accessToken()
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  spend('general')
  const got = await fetch(`${config.apiBase}/youtube/v3/videos?part=status&id=${encodeURIComponent(videoId)}`, { headers, signal: AbortSignal.timeout(20_000) })
  if (!got.ok) throw await googleError(got)
  const status = ((await got.json()) as { items?: { status: Record<string, unknown> }[] }).items?.[0]?.status
  if (!status) throw new AppError('no_video', 'That video was not found on your channel.', 404)
  const keep = Object.fromEntries(['embeddable', 'license', 'publicStatsViewable', 'selfDeclaredMadeForKids'].filter((k) => status[k] !== undefined).map((k) => [k, status[k]]))
  spend('general', 50)
  const res = await fetch(`${config.apiBase}/youtube/v3/videos?part=status`, { method: 'PUT', headers, body: JSON.stringify({ id: videoId, status: { ...keep, containsSyntheticMedia: mine.details.syntheticMedia, privacyStatus: publishAt ? 'private' : privacy, ...(publishAt ? { publishAt } : {}) } }), signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw await googleError(res)
}

// --- Files Claude may upload --------------------------------------------------
export async function uploadableFiles() {
  const names = await readdir(config.uploadFolder)
  const out: { name: string; size: number }[] = []
  for (const name of names.filter((n) => VIDEO_EXT.includes(path.extname(n).toLowerCase()))) out.push({ name, size: (await stat(path.join(config.uploadFolder, name))).size })
  return out
}

export async function uploadFromFolder(name: string, details: UploadDetails): Promise<UploadRecord> {
  if (name !== path.basename(name)) throw new AppError('bad_file', 'Give only the file name, not a path.')
  const file = await realpath(path.join(config.uploadFolder, name)).catch(() => { throw new AppError('bad_file', `There is no "${name}" in ${config.uploadFolder}.`, 404) })
  if (path.dirname(file) !== await realpath(config.uploadFolder)) throw new AppError('bad_file', 'That file points outside the upload folder.')
  const rec = await startUpload(details, { name, size: (await stat(file)).size })
  void pump(rec.id, file, rec.size)
  return rec
}

async function pump(id: string, file: string, size: number) {
  const fh = await open(file)
  try {
    let at = 0
    let stuck = 0
    while (at < size) {
      const buf = Buffer.alloc(Math.min(CHUNK, size - at))
      await fh.read(buf, 0, buf.length, at)
      let next = at
      try {
        const rec = await sendChunk(id, at, buf)
        if (rec.status !== 'uploading') return
        next = rec.received
      } catch (e) {
        if (e instanceof AppError && !['offline', 'google'].includes(e.code)) throw e
      }
      stuck = next === at ? stuck + 1 : 0
      if (stuck > 6) throw new Error('The connection kept dropping.')
      if (stuck) await new Promise((r) => setTimeout(r, 1000 * 2 ** stuck))
      at = next
    }
  } catch (e) {
    const { rec } = load(id)
    save(Object.assign(rec, { status: 'failed', error: (e as Error).message }))
  } finally { await fh.close() }
}
