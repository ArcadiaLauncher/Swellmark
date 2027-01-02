import { ArrowUpRight, Check, CircleAlert, Clapperboard, UploadCloud, X } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState, type AnchorHTMLAttributes, type ReactNode, type Ref } from 'react'
import type { Checklist as List, ScoredVideo, Status, TikTokVideo, Video } from '../../shared/types.ts'
import { ago, ApiError, bytes, channelPath, clock, go, isSample, n, outsideUrl, times, videoPath } from './lib.ts'

export const StatusContext = createContext<{ status: Status; reload: () => void }>(null!)
export const useStatus = () => useContext(StatusContext)

export function Link({ to, onClick, ...p }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={to} {...p} onClick={(e) => { onClick?.(e); if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); go(to) }} />
}
/** A score out of 100, drawn as a ring. The number is always written inside it. */
export function Ring({ value, label, size = 76 }: { value: number; label: string; size?: number }) {
  const r = 42, len = 2 * Math.PI * r
  return <span className={`ring ${value >= 75 ? 'good' : value >= 45 ? 'mid' : 'low'}`} style={{ width: size, height: size }} role="img" aria-label={`${label}: ${value} out of 100`}>
    <svg viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r={r} /><circle cx="50" cy="50" r={r} className="fill" strokeDasharray={`${(len * value) / 100} ${len}`} transform="rotate(-90 50 50)" /></svg><b aria-hidden>{value}</b></span>
}
/** A file box that also takes a file dropped on it. */
export function FileDrop({ label, accept, file, note, onFile, inputRef }: { label: string; accept: string; file: File | null; note?: string; onFile: (f: File) => void; inputRef?: Ref<HTMLInputElement> }) {
  const [over, setOver] = useState(false)
  return <label className={`filebox ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}>
    <UploadCloud aria-hidden /><span><b>{file ? file.name : label}</b><small>{file ? `${bytes(file.size)}. Click or drop to change it.` : note ?? 'Drop it here, or click to choose'}</small></span>
    <input ref={inputRef} className="sr" type="file" accept={accept} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} /></label>
}
export function Page({ title, lead, actions, children }: { title: string; lead?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <><header className="page-head"><div><h1>{title}</h1>{lead && <p className="lead">{lead}</p>}</div>{actions && <div className="actions">{actions}</div>}</header>{children}</>
}
export function Section({ title, aside, children, className = '', id }: { id?: string; title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return <section id={id} className={`panel ${className}`}>{title && <div className="panel-head"><h2>{title}</h2>{aside}</div>}{children}</section>
}
/** Asks before something that counts. */
export function Confirm({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  // Beside a red button or under a warning, the safe one is chosen first, so pressing Enter too soon changes nothing.
  useEffect(() => { const d = ref.current; if (!d || d.open) return; d.showModal(); d.querySelector<HTMLElement>('.danger + .button, .notice ~ .actions .button:last-child')?.focus() }, [])
  return <dialog ref={ref} className="confirm" onCancel={(e) => { e.preventDefault(); onClose() }}><div>{children}</div></dialog>
}
export function Problem({ error, retry }: { error: ApiError; retry?: () => void }) {
  if (error.code === 'scores_off') return <ScoresOff />
  const setup = ['claude_not_set_up', 'claude_key', 'google_not_set_up', 'not_connected', 'google_sign_in', 'bad_key', 'api_off', 'claude_limit', 'qwen_missing', 'tiktok_not_connected', 'tiktok_stats_off', 'tiktok_not_set_up', 'tiktok_sign_in', 'buffer_key', 'buffer_scope', 'buffer_not_set_up'].includes(error.code)
  return <div className="notice bad" role="alert"><CircleAlert aria-hidden /><div><p>{error.message}</p>{setup ? <Link className="button" to="/settings">Open Settings</Link> : retry && <button className="button" onClick={retry}>Try again</button>}</div></div>
}
export function ScoresOff() {
  return <div className="notice"><CircleAlert aria-hidden /><div><p><strong>Swellmark’s own scores are off.</strong> Google only allows apps to calculate their own scores from YouTube data after it approves them, and one switch covers YouTube and TikTok. Views, likes and dates still come straight from YouTube and TikTok.</p><Link className="button" to="/settings#scores">How to turn them on</Link></div></div>
}
export function Loading({ rows = 4 }: { rows?: number }) {
  return <div className="loading" role="status"><span className="sr">Loading</span>{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div>
}
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) { return <div className="empty"><p>{children}</p>{action}</div> }

/** Says that a number is ours, and how it was worked out. */
export function Estimate({ children, site = 'YouTube' }: { children: ReactNode; site?: 'YouTube' | 'TikTok' }) {
  return <details className="estimate"><summary>Swellmark estimate, not {site} data. How it works</summary><div>{children}</div></details>
}
export function Multiple({ v }: { v: ScoredVideo }) {
  const m = v.scores?.multiple
  if (m === null || m === undefined) return null
  return <span className={`multiple ${m >= 2 ? 'high' : m < 0.8 ? 'low' : ''}`} title="Views compared with this channel's usual. Swellmark estimate.">{times(m)} <small>usual</small></span>
}
export function Thumb({ v }: { v: Video }) {
  return <span className="thumb"><Clapperboard aria-hidden />{v.thumb && <img src={v.thumb} alt="" width={160} height={90} loading="lazy" onError={(e) => { e.currentTarget.hidden = true }} />}<small>{clock(v.durationSec)}</small></span>
}
/** The user's own TikToks. Each opens on TikTok. */
export function TikTokList({ videos, limit = 6 }: { videos: TikTokVideo[]; limit?: number }) {
  const [max, setMax] = useState(limit)
  return <>
    <ul className="videos">{videos.slice(0, max).map((v) => <li key={v.id}>
      <a href={v.url || undefined} target="_blank" rel="noreferrer" className="video"><Thumb v={v} /><span className="video-text"><strong>{v.title}</strong><span className="meta">{n(v.views)} views, {n(v.likes)} likes, {n(v.comments)} comments, {n(v.shares)} shares, {ago(v.publishedAt)}</span></span></a>
      <span className="video-side"><Multiple v={v} /></span>
    </li>)}</ul>
    {videos.length > max && <button className="button more" onClick={() => setMax(max + 20)}>Show {Math.min(20, videos.length - max)} more</button>}
  </>
}
export function VideoList({ videos, limit = 12, channel = true }: { videos: (Video | ScoredVideo)[]; limit?: number; channel?: boolean }) {
  const [max, setMax] = useState(limit)
  return <>
    <ul className="videos">{videos.slice(0, max).map((v) => <li key={v.id}>
      <Link to={videoPath(v.id)} className="video"><Thumb v={v} /><span className="video-text"><strong>{v.title}</strong><span className="meta">{n(v.views)} views, {ago(v.publishedAt)}{v.isShort ? ', Short' : ''}</span></span></Link>
      <span className="video-side">{'scores' in v && <Multiple v={v} />}{channel && <Link to={channelPath(v.channelId)} className="quiet">{v.channelTitle}</Link>}</span>
    </li>)}</ul>
    {videos.length > max && <button className="button more" onClick={() => setMax(max + 20)}>Show {Math.min(20, videos.length - max)} more</button>}
  </>
}
/** Big thumbnails, for pages where the packaging is the point. */
export function VideoGrid({ videos, limit = 12, onPlan }: { videos: (Video | ScoredVideo)[]; limit?: number; onPlan?: (v: Video) => void }) {
  const [max, setMax] = useState(limit)
  return <><ul className="grid">{videos.slice(0, max).map((v) => <li key={v.id}>
    <Link to={videoPath(v.id)} className="card"><span className="shot"><Thumb v={v} />{'scores' in v && <Multiple v={v} />}</span><strong>{v.title}</strong></Link>
    <p className="meta"><Link to={channelPath(v.channelId)}>{v.channelTitle}</Link><br />{n(v.views)} views, {ago(v.publishedAt)}{v.isShort ? ', Short' : ''}</p>
    {onPlan && <button className="button small" aria-label={`Use the idea from ${v.title}`} onClick={() => onPlan(v)}>Use this idea</button>}</li>)}</ul>
    {videos.length > max && <button className="button more" onClick={() => setMax(max + 12)}>Show {Math.min(12, videos.length - max)} more</button>}</>
}
export function ChecklistView({ list }: { list: List }) {
  return <ul className="checks">{[...list.items].sort((a, b) => Number(a.ok) - Number(b.ok)).map((i) => <li key={i.id} className={i.ok ? 'ok' : 'todo'}>
    {i.ok ? <Check aria-label="Done" /> : <X aria-label="To fix" />}<div><strong>{i.label}</strong> <span className="meta">{i.detail}</span>{!i.ok && <p>{i.fix}</p>}</div></li>)}</ul>
}
export const YouTubeLink = ({ path, id, children }: { path: string; id: string; children: ReactNode }) => isSample(id)
  ? <span className="tag">Sample, not on YouTube</span>
  : <a className="button" href={`https://www.youtube.com/${path}`} target="_blank" rel="noreferrer">{children} <ArrowUpRight aria-hidden /></a>
export function Meter({ label, value, tone = '', hint }: { label: string; value: number; tone?: string; hint?: string }) {
  return <div className={`meter ${tone}`}><div><span>{label}</span><b>{value}<small> / 100</small></b></div><div className="track"><i style={{ width: `${value}%` }} /></div>{hint && <p className="meta">{hint}</p>}</div>
}
export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="tabs" role="group" aria-label={label}>{options.map(([k, t]) => <button key={k} aria-pressed={k === value} onClick={() => onChange(k)}>{t}</button>)}</div>
}
export function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState('')
  return <button className="button small" disabled={!text.trim()} onClick={() => navigator.clipboard.writeText(text).then(() => setDone('Copied'), () => setDone('Copy blocked')).then(() => setTimeout(() => setDone(''), 1800))}><span aria-live="polite">{done || label}</span></button>
}
