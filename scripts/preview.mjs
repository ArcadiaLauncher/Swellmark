// npm run preview: opens the unreleased Swellmark at http://localhost:4330 so it can be looked at before a release.
// Everything in it is made up. It never reads your keys or data, and it cannot post: TikTok, Google and Buffer are stand-ins on this computer.
// A video for a set time looks accepted, so every step after it can be tried. One for right away is refused.
import http from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 4330, DAY = 864e5
const NOTHING = 'This is a preview, so nothing is sent.'
const home = mkdtempSync(path.join(os.tmpdir(), 'swellmark-preview-')), dir = (n) => path.join(home, n)
const ago = (hours) => new Date(Date.now() - hours * 36e5).toISOString()
const coming = (days, hour) => { const d = new Date(Date.now() + days * DAY); d.setHours(hour, 0, 0, 0); return d.toISOString() }

// Two steady times a week and one that wanders, so the best time has something to compare.
const past = (weeks, day, hour) => { const d = new Date(); d.setHours(hour, 20, 0, 0); d.setDate(d.getDate() - ((d.getDay() - day + 7) % 7) - 7 * weeks); return d > new Date() ? +d - 7 * DAY : +d }
const times = Array.from({ length: 8 }, (_, w) => [past(w, 6, 18), past(w, 3, 16), past(w, [0, 1, 2, 4, 5][w % 5], [9, 12, 14, 20, 21][w % 5])]).flat().sort((a, b) => b - a)
const videos = times.map((t, i) => ({
  id: `${7n * 10n ** 18n + BigInt(i)}`, video_description: `Preview video ${24 - i} with a made-up caption #roblox #preview`, create_time: Math.floor(t / 1000), duration: 65,
  view_count: Math.round([900, 1400, 1100, 1900, 800][i % 5] * ({ 6: 2.4, 3: 1.5 }[new Date(t).getDay()] ?? 1)) + (i === 7 ? 5200 : 0), like_count: 90 + (i % 6) * 60, comment_count: 4 + (i % 5), share_count: 2 + (i % 4), share_url: 'https://www.tiktok.com/',
}))
const views = videos.reduce((n, v) => n + v.view_count, 0)

const waitsOnYouTube = coming(1, 18)
let asks = 0 // the followers grow, so a refresh can be seen
let got = 0, size = 0
const youtube = { got: 0, size: 0, at: '', times: new Map() }
const buffer = ({ query, variables }) => {
  const input = variables?.input ?? {}
  if (query.includes('organizations')) return { account: { organizations: [{ id: 'preview' }] } }
  if (query.includes('channels(')) return { channels: [{ id: 'preview', name: 'preview', displayName: 'Preview TikTok', service: 'tiktok', isDisconnected: false, isLocked: false }] }
  if (query.includes('createPost')) return { createPost: input.dueAt ? { post: { id: 'preview-new' } } : { message: NOTHING } }
  if (query.includes('deletePost')) return { deletePost: { id: input.id } }
  if (query.includes('editPost')) return { editPost: { post: { id: input.id, dueAt: input.dueAt } } }
  return { post: { status: 'scheduled', schedulingType: 'automatic', dueAt: null, externalLink: null, error: null } }
}
const stand = http.createServer(async (q, r) => {
  const parts = []
  for await (const p of q) parts.push(p)
  const body = Buffer.concat(parts), say = (o, code = 200) => { r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)) }
  const url = new URL(q.url, 'http://localhost')
  if (url.pathname === '/' && q.method === 'POST') return say({ data: buffer(JSON.parse(body.toString())) })
  if (url.pathname.startsWith('/uploads')) {
    if (q.method === 'POST') { got = 0; size = Number(q.headers['upload-length']); r.writeHead(201, { Location: '/uploads/preview' }); return r.end() }
    if (q.method === 'PATCH') { got += body.length; if (got >= size) return say({ id: 'preview', type: 'video', status: 'ready' }) }
    r.writeHead(q.method === 'HEAD' ? 200 : 204, { 'Upload-Offset': String(got) }); return r.end()
  }
  if (url.pathname.includes('/user/info')) return say({ data: { user: { open_id: 'preview', display_name: 'Preview TikTok', follower_count: 1381 + 3 * ++asks, likes_count: 9120, video_count: videos.length } }, error: { code: 'ok' } })
  if (url.pathname.includes('/video/list')) return say({ data: { videos, has_more: false }, error: { code: 'ok' } })
  if (url.pathname === '/youtube/v3/channels') return say({ items: [{ id: 'UCpreview', snippet: { title: 'Preview channel', publishedAt: ago(9000), thumbnails: {} }, statistics: {}, contentDetails: {} }] })
  if (url.pathname === '/youtube/v3/videos') return say({ items: url.searchParams.get('id').split(',').map((id) => ({ id, status: { uploadStatus: 'processed', privacyStatus: 'private', publishAt: youtube.times.get(id) ?? waitsOnYouTube } })) })
  const at = url.pathname === '/upload/youtube/v3/videos' && JSON.parse(body.toString()).status.publishAt
  if (at) { Object.assign(youtube, { got: 0, size: Number(q.headers['x-upload-content-length']), at }); r.writeHead(200, { Location: `${base}/youtube-upload` }); return r.end() }
  if (url.pathname === '/youtube-upload') {
    youtube.got += body.length
    if (youtube.got >= youtube.size) { const id = `preview-${youtube.times.size}`; youtube.times.set(id, youtube.at); return say({ id }) }
    r.writeHead(308, { Range: `bytes=0-${youtube.got - 1}` }); return r.end()
  }
  say({ error: { code: 'preview', message: NOTHING } }, 403)
})
await new Promise((ok) => stand.listen(0, '127.0.0.1', ok))
const base = `http://127.0.0.1:${stand.address().port}`

const env = {
  ...Object.fromEntries(['SystemRoot', 'PATH', 'Path', 'TEMP', 'TMP', 'ComSpec'].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : []))),
  USERPROFILE: home, SWELLMARK_NO_ENV_FILE: '1', PORT: String(PORT), DATA_DIR: home, UPLOAD_FOLDER: dir('videos'), VOICE_FOLDER: dir('voiceovers'),
  TIKTOK_CLIENT_KEY: 'preview', TIKTOK_CLIENT_SECRET: 'preview', BUFFER_API_KEY: 'preview', TEST_TIKTOK_BASE: base, TEST_BUFFER_BASE: base, TEST_GOOGLE_BASE: base,
}
const db = new DatabaseSync(dir('tiktok.db'))
db.exec(`CREATE TABLE sign_in (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL);
  CREATE TABLE saved (id TEXT PRIMARY KEY, record TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE followers (owner TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (owner, day));
  CREATE TABLE totals (owner TEXT NOT NULL, day TEXT NOT NULL, likes INTEGER, views INTEGER, PRIMARY KEY (owner, day));
  CREATE TABLE posts (id TEXT PRIMARY KEY, url TEXT NOT NULL, status TEXT NOT NULL, post_id TEXT, record TEXT NOT NULL, at INTEGER NOT NULL)`)
db.prepare('INSERT INTO sign_in VALUES (1, ?)').run(JSON.stringify({ access: 'preview', refresh: 'preview', expires: Date.now() + 30 * DAY, name: 'Preview TikTok', scope: 'user.info.basic,user.info.stats,video.list' }))
for (let i = 120; i > 0; i--) {
  if (i % 9 === 4) continue // days Swellmark was closed
  const day = new Date(Date.now() - i * DAY).toLocaleDateString('en-CA'), g = (120 - i) / 120
  db.prepare('INSERT INTO followers VALUES (?, ?, ?)').run('preview', day, Math.round(620 + 755 * g ** 1.6))
  db.prepare('INSERT INTO totals VALUES (?, ?, ?, ?)').run('preview', day, Math.round(2600 + 6450 * g ** 1.3), Math.round(views * (0.2 + 0.79 * g ** 1.8)))
}
// One post in every state, oldest first.
const post = (id, site, status, hours, text, more = {}) => {
  const rec = { id, site, ...(site === 'youtube' ? { direct: true, youtube: { title: text, categoryId: '20', privacy: 'public', madeForKids: false, notify: true, tags: [] } } : {}), fileName: `${id}.mp4`, size: 1000, received: 1000, text: site === 'youtube' ? 'A made-up description' : text, at: null, account: { id: 'preview', name: site === 'youtube' ? 'Preview channel' : 'Preview TikTok' }, status, error: null, link: null, createdAt: ago(hours), ...more }
  db.prepare('INSERT INTO posts VALUES (?, ?, ?, ?, ?, ?)').run(id, '', status, `preview-${id}`, JSON.stringify(rec), Date.now())
}
const SPAM = 'TikTok did not take it: TikTok flagged this post as potential spam and blocked it from publishing.'
post('street', 'tiktok', 'posted', 74, 'Every house on this street has a light on. Nobody lives here #preview', { link: 'https://www.tiktok.com/' })
post('street-yt', 'youtube', 'posted', 73, 'Every house on this street has a light on', { link: 'https://www.youtube.com/' })
post('same-video', 'youtube', 'failed', 50, 'Every house on this street has a light on (again)', { error: 'YouTube did not take it because it is the same as a video you already have. Open YouTube Studio to see more.' })
post('clock', 'tiktok', 'posted', 49, 'The clock in this town skips one minute every night #preview', { byHand: true })
post('well', 'tiktok', 'cancelled', 30, 'Something in the well says good morning #preview', { at: coming(1, 20) })
post('mirror', 'tiktok', 'failed', 0.4, 'Nobody in this town owns a mirror. I found out why #preview', { error: SPAM })
post('letters', 'tiktok', 'uploading', 0.1, 'Somebody in this town answers letters I never sent #preview', { received: 500 })
db.prepare('UPDATE posts SET at = ? WHERE id = ?').run(Date.now() - 4 * 60_000, 'letters') // cut off, so it shows as stopped, and later as not posted
post('ferry', 'tiktok', 'publishing', 0.05, 'The ferry only goes one way #preview')
post('bell-yt', 'youtube', 'publishing', 5, 'The school bell rings on Sundays too', { at: waitsOnYouTube, link: 'https://www.youtube.com/watch?v=previewbell' })
post('bell', 'tiktok', 'publishing', 5, 'The school bell rings on Sundays too, and somebody still shows up #preview', { at: coming(1, 18) })
post('fence', 'tiktok', 'publishing', 4, 'My neighbour built the fence from the inside #preview', { at: coming(3, 16) })
for (const [id, author, note] of [['1', 'preview.maker', 'Shows the ending in the first second'], ['2', 'preview.stories', '']]) db.prepare('INSERT INTO saved VALUES (?, ?, ?)').run(id, JSON.stringify({ id, url: 'https://www.tiktok.com/', author, note, savedAt: ago(40) }), Date.now())
db.close()
const sample = new DatabaseSync(dir('sample.db'))
sample.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
sample.prepare('INSERT INTO settings VALUES (?, ?)').run('google', JSON.stringify({ access: 'preview', refresh: 'preview', expires: Date.now() + 30 * DAY, scope: 'https://www.googleapis.com/auth/youtube.upload' }))
sample.close()

const run = (args) => spawn(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env })
const built = await new Promise((ok) => run(['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn']).on('exit', ok))
if (built) process.exit(built)
const app = run(['--import', 'tsx', 'server/index.ts'])
console.log(`Preview: http://localhost:${PORT} (made-up data, nothing can be posted). Press Ctrl+C to close it.`)
const end = () => { app.kill(); stand.close() }
process.on('SIGINT', end); process.on('SIGTERM', end)
app.on('exit', (code) => { stand.close(); try { rmSync(home, { recursive: true, force: true }) } catch { /* Windows clears it later */ } process.exit(code ?? 0) })
