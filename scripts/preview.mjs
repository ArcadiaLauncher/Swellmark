// npm run preview: opens the unreleased Swellmark at http://localhost:4330 so it can be looked at before a release.
// Everything in it is made up. It never reads your keys or data, and it cannot post: TikTok, Google and Buffer are stand-ins on this computer.
import http from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PORT = 4330, DAY = 864e5
const home = mkdtempSync(path.join(os.tmpdir(), 'swellmark-preview-')), dir = (n) => path.join(home, n)

const videos = Array.from({ length: 24 }, (_, i) => ({
  id: `${7n * 10n ** 18n + BigInt(i)}`, video_description: `Preview video ${24 - i} with a made-up caption #roblox #preview`, create_time: Math.floor((Date.now() - i * 2.6 * DAY) / 1000) - 9000, duration: 65,
  view_count: [900, 2400, 1300, 7800, 1100, 1900][i % 6] + i * 40, like_count: 90 + (i % 6) * 60, comment_count: 4 + (i % 5), share_count: 2 + (i % 4), share_url: 'https://www.tiktok.com/',
}))
const views = videos.reduce((n, v) => n + v.view_count, 0)
let asks = 0 // the followers grow, so a refresh can be seen
const stand = http.createServer((q, r) => {
  q.resume(); r.setHeader('Content-Type', 'application/json')
  if (q.url.includes('/user/info')) return r.end(JSON.stringify({ data: { user: { open_id: 'preview', display_name: 'Preview TikTok', follower_count: 1381 + 3 * ++asks, likes_count: 9120, video_count: videos.length } }, error: { code: 'ok' } }))
  if (q.url.includes('/video/list')) return r.end(JSON.stringify({ data: { videos, has_more: false }, error: { code: 'ok' } }))
  r.statusCode = 403; r.end(JSON.stringify({ error: { code: 'preview', message: 'This is a preview, so nothing is sent.' } }))
})
await new Promise((ok) => stand.listen(0, '127.0.0.1', ok))
const base = `http://127.0.0.1:${stand.address().port}`

const env = {
  ...Object.fromEntries(['SystemRoot', 'PATH', 'Path', 'TEMP', 'TMP', 'ComSpec'].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : []))),
  USERPROFILE: home, SWELLMARK_NO_ENV_FILE: '1', PORT: String(PORT), DATA_DIR: home, UPLOAD_FOLDER: dir('videos'), VOICE_FOLDER: dir('voiceovers'),
  TIKTOK_CLIENT_KEY: 'preview', TIKTOK_CLIENT_SECRET: 'preview', TEST_TIKTOK_BASE: base, TEST_BUFFER_BASE: base, TEST_GOOGLE_BASE: base,
}
const db = new DatabaseSync(dir('tiktok.db'))
db.exec(`CREATE TABLE sign_in (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL);
  CREATE TABLE followers (owner TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (owner, day));
  CREATE TABLE totals (owner TEXT NOT NULL, day TEXT NOT NULL, likes INTEGER, views INTEGER, PRIMARY KEY (owner, day))`)
db.prepare('INSERT INTO sign_in VALUES (1, ?)').run(JSON.stringify({ access: 'preview', refresh: 'preview', expires: Date.now() + 30 * DAY, name: 'Preview TikTok', scope: 'user.info.basic,user.info.stats,video.list' }))
for (let i = 120; i > 0; i--) {
  if (i % 9 === 4) continue // days Swellmark was closed
  const day = new Date(Date.now() - i * DAY).toLocaleDateString('en-CA'), g = (120 - i) / 120
  db.prepare('INSERT INTO followers VALUES (?, ?, ?)').run('preview', day, Math.round(620 + 755 * g ** 1.6))
  db.prepare('INSERT INTO totals VALUES (?, ?, ?, ?)').run('preview', day, Math.round(2600 + 6450 * g ** 1.3), Math.round(views * (0.2 + 0.79 * g ** 1.8)))
}
// A made-up TikTok that was refused as spam, to show what Swellmark offers then.
db.exec('CREATE TABLE posts (id TEXT PRIMARY KEY, url TEXT NOT NULL, status TEXT NOT NULL, post_id TEXT, record TEXT NOT NULL, at INTEGER NOT NULL)')
const blocked = { id: 'preview-blocked', site: 'tiktok', fileName: 'Preview video.mp4', size: 1000, received: 1000, text: 'A made-up caption #preview', at: null, account: { id: 'preview', name: 'Preview TikTok' }, status: 'failed', error: 'TikTok did not take it: TikTok flagged this post as potential spam and blocked it from publishing.', link: null, createdAt: new Date(Date.now() - 36e5).toISOString() }
db.prepare('INSERT INTO posts VALUES (?, ?, ?, NULL, ?, ?)').run(blocked.id, '', blocked.status, JSON.stringify(blocked), Date.now())
db.close()

const run = (args) => spawn(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env })
const built = await new Promise((ok) => run(['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn']).on('exit', ok))
if (built) process.exit(built)
const app = run(['--import', 'tsx', 'server/index.ts'])
console.log(`Preview: http://localhost:${PORT} (made-up data, nothing can be posted). Press Ctrl+C to close it.`)
const end = () => { app.kill(); stand.close() }
process.on('SIGINT', end); process.on('SIGTERM', end)
app.on('exit', (code) => { stand.close(); try { rmSync(home, { recursive: true, force: true }) } catch { /* Windows clears it later */ } process.exit(code ?? 0) })
