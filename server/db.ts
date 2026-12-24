import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { config } from './config.ts'

// Sample and real data live in separate files so they can never mix.
export const db = new DatabaseSync(path.join(config.dataDir, config.demo ? 'sample.db' : 'live.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 4000;
  CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS usage (day TEXT, bucket TEXT, used REAL NOT NULL, PRIMARY KEY (day, bucket));
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS tracked (channel_id TEXT PRIMARY KEY, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS keywords (query TEXT PRIMARY KEY, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS snapshots (video_id TEXT, at INTEGER, views INTEGER, PRIMARY KEY (video_id, at));
  CREATE TABLE IF NOT EXISTS seen_alerts (id TEXT PRIMARY KEY, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS uploads (id TEXT PRIMARY KEY, session_url TEXT, record TEXT NOT NULL, at INTEGER NOT NULL);
  PRAGMA user_version = 1;
`)

const DAY = 86_400_000
/** YouTube's rules: statistics may not be kept for more than 30 days. */
export function prune(now = Date.now()) {
  for (const t of ['cache', 'snapshots', 'uploads', 'seen_alerts']) db.prepare(`DELETE FROM ${t} WHERE at < ?`).run(now - 29 * DAY)
}
prune()
setInterval(prune, 6 * 3_600_000).unref()

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const row = db.prepare('SELECT value, at FROM cache WHERE key = ?').get(key) as { value: string; at: number } | undefined
  if (row && Date.now() - row.at < ttlMs) return JSON.parse(row.value)
  const value = await load()
  db.prepare('INSERT OR REPLACE INTO cache VALUES (?, ?, ?)').run(key, JSON.stringify(value), Date.now())
  return value
}

export const getSetting = (key: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null
export const setSetting = (key: string, value: string | null) => value === null
  ? db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  : db.prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)').run(key, value)

export function snapshot(videos: { id: string; views: number | null }[], now = Date.now()) {
  const last = db.prepare('SELECT MAX(at) AS at FROM snapshots WHERE video_id = ?')
  const put = db.prepare('INSERT OR IGNORE INTO snapshots VALUES (?, ?, ?)')
  for (const v of videos) {
    const at = (last.get(v.id) as { at: number | null }).at
    if (v.views !== null && (!at || now - at > 30 * 60_000)) put.run(v.id, now, v.views)
  }
}

/** Views per hour between the oldest saved count in the last 48 hours and the count now. */
export function recentPerHour(id: string, views: number | null, now = Date.now()): number | null {
  const row = db.prepare('SELECT at, views FROM snapshots WHERE video_id = ? AND at > ? ORDER BY at LIMIT 1').get(id, now - 2 * DAY) as { at: number; views: number } | undefined
  if (!row || views === null || now - row.at < 50 * 60_000) return null
  return Math.max(0, (views - row.views) / ((now - row.at) / 3_600_000))
}

// --- Daily limits -----------------------------------------------------------
export const LIMITS = { search: 100, upload: 100, general: 10_000 }
export type Bucket = keyof typeof LIMITS
/** YouTube resets its limits at midnight Pacific time. */
export const pacificDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(d)
export const usedOn = (day: string, bucket: string) => (db.prepare('SELECT used FROM usage WHERE day = ? AND bucket = ?').get(day, bucket) as { used: number } | undefined)?.used ?? 0
export const addUsage = (day: string, bucket: string, n: number) =>
  db.prepare('INSERT INTO usage VALUES (?, ?, ?) ON CONFLICT(day, bucket) DO UPDATE SET used = used + excluded.used').run(day, bucket, n)
