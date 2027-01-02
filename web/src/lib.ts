import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

// --- Requests ---
export class ApiError extends Error { constructor(public code: string, message: string) { super(message) } }
type Init = RequestInit & { json?: unknown }
export const api = async <T,>(path: string, init: Init = {}): Promise<T> => (await request<T>(path, init)).data
async function request<T>(path: string, init: Init): Promise<{ data: T; at: number; problem: string | null }> {
  const { json, ...rest } = init
  let res: Response
  try {
    res = await fetch(path, json === undefined ? rest : { method: 'POST', ...rest, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError('app_closed', 'Swellmark has stopped. Close it, open it again and try once more.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(data?.error?.code ?? 'server', data?.error?.message ?? 'Something went wrong.')
  const problem = res.headers.get('X-Data-Problem')
  return { data: data as T, at: Number(res.headers.get('X-Data-At')) || Date.now(), problem: problem && decodeURIComponent(problem) }
}

// --- Refreshing ---
interface Live { at: number | null; aside: boolean; refresh: (pressed: boolean) => Promise<void> }
export const REFRESH_EVERY = 5 * 60_000
const live = new Set<Live>(), watchers = new Set<() => void>()
let shown: { at: number | null; busy: boolean; problem: string | null } = { at: null, busy: false, problem: null }
function show(change: Partial<typeof shown> = {}) {
  const ats = [...live].flatMap((l) => (l.aside ? [] : l.at ?? []))
  shown = { ...shown, ...change, at: ats.length ? Math.min(...ats) : null }
  watchers.forEach((f) => f())
}
/** Loads the numbers on the open page again without clearing them. `at` is how old the oldest one is. */
export const useFreshness = () => useSyncExternalStore((f) => { watchers.add(f); return () => { watchers.delete(f) } }, () => shown)
export async function refresh(pressed: boolean) {
  if (shown.busy || !live.size) return
  show({ busy: true, problem: null })
  const failed = (await Promise.allSettled([...live].map((l) => l.refresh(pressed)))).find((r) => r.status === 'rejected')
  // Nobody asked for the automatic ones, so they fail quietly. "Updated" still shows the age.
  show({ busy: false, problem: pressed && failed ? (failed.reason as Error).message : null })
}

/** `isLive` is for numbers that change: they reload while the page is open, and by the Refresh button. 'aside' ones do too, but their age is not the page's age. */
export function useApi<T>(path: string | null, isLive: boolean | 'aside' = false) {
  const [state, set] = useState<{ path: string | null; data?: T; error?: ApiError; loading: boolean }>({ path, loading: path !== null })
  const [tick, setTick] = useState(0)
  const turn = useRef(0) // only the newest answer is shown
  useEffect(() => {
    const mine = ++turn.current
    if (path === null) { set({ path, loading: false }); return }
    const stop = new AbortController()
    set((s) => ({ path, data: s.path === path ? s.data : undefined, loading: true }))
    const entry: Live = {
      at: null, aside: isLive === 'aside',
      async refresh(pressed) {
        if (entry.at === null) return // still loading, or it failed and shows its own Try again
        const now = ++turn.current
        const r = await request<T>(path, { signal: stop.signal, headers: pressed ? { 'X-Refresh': '1' } : {} }).catch((e) => { if (stop.signal.aborted) return null; throw e })
        if (!r || now !== turn.current) return
        entry.at = r.at
        set({ path, data: r.data, loading: false })
        if (r.problem) throw new ApiError('old', r.problem)
      },
    }
    request<T>(path, { signal: stop.signal }).then(
      (r) => { if (mine !== turn.current) return; entry.at = r.at; set({ path, data: r.data, loading: false }); if (isLive) show() },
      (error) => { if (!stop.signal.aborted) set({ path, error, loading: false }) },
    )
    if (isLive) { live.add(entry); show({ problem: null }) }
    return () => { stop.abort(); if (live.delete(entry)) show() }
  }, [path, tick, isLive])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...(state.path === path ? state : { data: undefined, error: undefined, loading: path !== null }), reload }
}
/** Runs one action at a time and keeps its error for the screen. */
export function useAction<A extends unknown[]>(fn: (...a: A) => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const ref = useRef(fn)
  ref.current = fn
  const run = useCallback(async (...a: A) => {
    setBusy(true); setError(null)
    try { await ref.current(...a) } catch (e) { setError(e as ApiError) } finally { setBusy(false) }
  }, [])
  return { run, busy, error }
}

// --- Address bar ---
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => { listeners.add(f); window.addEventListener('popstate', f); return () => { listeners.delete(f); window.removeEventListener('popstate', f) } }
export function go(to: string, replace = false) {
  if (to === location.pathname + location.search) return
  history[replace ? 'replaceState' : 'pushState'](null, '', to)
  if (!replace) window.scrollTo(0, 0)
  listeners.forEach((f) => f())
}
export const useUrl = () => new URL(useSyncExternalStore(subscribe, () => location.href))

// --- Numbers and dates ---
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
export const n = (x: number | null | undefined) => (x === null || x === undefined ? 'Hidden' : Math.abs(x) < 1000 ? String(Math.round(x)) : compact.format(x))
export const full = (x: number) => Math.round(x).toLocaleString('en-US')
export const times = (x: number) => `${x >= 10 ? Math.round(x) : x.toFixed(1)}x`
export const pct = (x: number, d = 0) => `${x.toFixed(d)}%`
export function ago(iso: string) {
  const h = (Date.now() - Date.parse(iso)) / 3_600_000
  if (h < 1) return 'under an hour ago'
  const [v, u] = h < 48 ? [h, 'hour'] : h < 24 * 60 ? [h / 24, 'day'] : h < 24 * 730 ? [h / 730, 'month'] : [h / 8766, 'year']
  return `${Math.floor(v)} ${u}${Math.floor(v) === 1 ? '' : 's'} ago`
}
export function since(at: number) {
  const m = Math.floor((Date.now() - at) / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : ago(new Date(at).toISOString())
}
/** "tomorrow at 6:00 PM" or "Sat, Jan 2 at 4:00 PM". The year is there only when it is far away. */
export function when(t: string | number | Date, now: Date = new Date()) {
  const d = new Date(t), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5)
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(Math.abs(days) > 180 ? { year: 'numeric' } : {}) })
  return `${day} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const clock = (s: number) => { const p = (x: number) => String(x).padStart(2, '0'); const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), r = t % 60; return h ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}` }
export const bytes = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)}\u00a0GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)}\u00a0MB` : `${Math.max(1, Math.round(b / 1e3))}\u00a0KB`)
export const videoPath = (id: string) => `/video/${encodeURIComponent(id)}`
export const channelPath = (id: string) => `/channel/${encodeURIComponent(id)}`
/** TikTok gives apps no search, so results open on TikTok itself. */
export const tiktokSearch = (q: string) => `https://www.tiktok.com/search/video?${new URLSearchParams({ q })}`
/** TikToks open on TikTok, since Swellmark has a scorecard page only for YouTube videos. */
export const outsideUrl = (v: object) => ('url' in v && typeof v.url === 'string' ? v.url : null)
export const isSample = (id: string) => id.startsWith('demo-')
