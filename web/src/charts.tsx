import { useState } from 'react'
import type { BestTime, ScoredVideo } from '../../shared/types.ts'
import { ago, full, go, n, outsideUrl, times, videoPath } from './lib.ts'

/**
 * The mark: a line at the channel's usual views, with each upload rising above it or falling short of it.
 * Heights use a log scale, so 2x above and half below are the same distance from the line.
 */
export function MarkChart({ videos, compact = false }: { videos: ScoredVideo[]; compact?: boolean }) {
  const [on, setOn] = useState<string | null>(null)
  const list = [...videos].filter((v) => v.scores?.multiple).slice(0, compact ? 12 : 24).reverse()
  if (list.length < 3) return <p className="meta">Not enough videos yet to draw this channel’s mark.</p>
  const top = Math.max(3, ...list.map((v) => v.scores!.multiple!))
  const up = Math.log2(top), down = 2
  const line = (up / (up + down)) * 100
  const active = list.find((v) => v.id === on)
  return <figure className={`mark ${compact ? 'compact' : ''}`} onMouseLeave={() => setOn(null)}>
    <div className="mark-plot">
      {list.map((v) => {
        const m = v.scores!.multiple!
        const h = Math.max(1.5, (Math.abs(Math.max(-down, Math.log2(m))) / (up + down)) * 100)
        return <button key={v.id} className={`${m >= 1 ? 'above' : 'below'} ${on === v.id ? 'on' : ''}`} aria-label={`${v.title}: ${times(m)} usual views`} onMouseEnter={() => setOn(v.id)} onFocus={() => setOn(v.id)} onBlur={() => setOn(null)} onClick={() => { const out = outsideUrl(v); if (out === null) go(videoPath(v.id)); else if (out) window.open(out, '_blank', 'noreferrer') }}>
          <i style={m >= 1 ? { bottom: `${100 - line}%`, height: `${h}%` } : { top: `${line}%`, height: `${h}%` }} />
        </button>
      })}
      <span className="mark-line" style={{ top: `${line}%` }}><em>Usual</em></span>
    </div>
    {!compact && <figcaption>{active ? <><strong>{active.title}</strong> <span>{times(active.scores!.multiple!)} usual, {n(active.views)} views, {ago(active.publishedAt)}</span></> : <span>Oldest on the left. Above the line beat the channel’s usual views. Point at a bar to see the video.</span>}</figcaption>}
  </figure>
}

/** Starts at zero. With fit, the scale starts near the lowest value and is written beside the lines, so slow growth of a large total can be seen. */
export function LineChart({ points, label, format = full, fit = false }: { points: { date: string; value: number }[]; label: string; format?: (x: number) => string; fit?: boolean }) {
  const [at, setAt] = useState<number | null>(null)
  if (points.length < 2) return <p className="meta">Not enough days yet.</p>
  const values = points.map((p) => p.value), high = Math.max(...values), low = Math.min(...values), room = Math.max(2, (high - low) * 0.15)
  const min = fit ? Math.max(0, Math.floor(low - room)) : 0
  const max = fit ? Math.ceil(high + room) : Math.max(1, high) * 1.08
  // Placed by date, so days without a number leave a gap in time.
  const time = points.map((p) => Date.parse(`${p.date}T12:00:00`)), span = time.at(-1)! - time[0]
  const x = (i: number) => ((time[i] - time[0]) / span) * 100
  const y = (v: number) => 100 - ((v - min) / (max - min)) * 100
  const nearest = (share: number) => time.reduce((best, t, k) => (Math.abs(t - time[0] - share * span) < Math.abs(time[best] - time[0] - share * span) ? k : best), 0)
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const i = Math.min(at ?? points.length - 1, points.length - 1)
  return <figure className="line-chart">
    <figcaption><strong>{format(points[i].value)}</strong> <span>{label.toLowerCase()} on {day(points[i].date)}</span></figcaption>
    <div className="line-plot" onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(nearest((e.clientX - r.left) / r.width)) }} onPointerLeave={() => setAt(null)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`${label} per day, ${day(points[0].date)} to ${day(points.at(-1)!.date)}`}>
        {[25, 50, 75].map((g) => <line key={g} x1="0" x2="100" y1={g} y2={g} className="grid" />)}
        {!fit && <path d={`M0 100L${points.map((p, k) => `${x(k)} ${y(p.value)}`).join('L')}L100 100Z`} className="area" />}
        <path d={`M${points.map((p, k) => `${x(k)} ${y(p.value)}`).join('L')}`} className="line" />
      </svg>
      {fit && [max, min].map((v, k) => <span key={k} className="scale" style={k ? { bottom: 0 } : { top: 0 }}>{format(v)}</span>)}
      <i className="dot" style={{ left: `${x(i)}%`, top: `${y(points[i].value)}%` }} />
    </div>
    <div className="axis"><span>{day(points[0].date)}</span><span>{day(points.at(-1)!.date)}</span></div>
    <details className="table"><summary>Show as a table</summary><table><thead><tr><th>Day</th><th>{label}</th></tr></thead><tbody>{points.map((p) => <tr key={p.date}><td>{day(p.date)}</td><td>{format(p.value)}</td></tr>)}</tbody></table></details>
  </figure>
}

export function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const total = rows.reduce((a, r) => a + r.value, 0) || 1
  const max = Math.max(1, ...rows.map((r) => r.value))
  return <ul className="bars">{rows.map((r) => <li key={r.label}><span>{r.label}</span><i><b style={{ width: `${(r.value / max) * 100}%` }} /></i><span>{Math.round((r.value / total) * 100)}%</span></li>)}</ul>
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const BLOCKS = ['12-4 am', '4-8 am', '8 am-12', '12-4 pm', '4-8 pm', '8 pm-12']
export const slotName = (s: { day: number; block: number }) => `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][s.day]}, ${['midnight to 4 am', '4 to 8 am', '8 am to noon', 'noon to 4 pm', '4 to 8 pm', '8 pm to midnight'][s.block]}`
export function Heatmap({ t }: { t: BestTime }) {
  const max = Math.max(1.5, ...t.slots.map((s) => s.index ?? 0))
  return <div className="heat-wrap"><table className="heat"><caption className="sr">Median views compared with usual, by day and time posted</caption>
    <thead><tr><td />{DAYS.map((d) => <th key={d} scope="col">{d}</th>)}</tr></thead>
    <tbody>{BLOCKS.map((b, block) => <tr key={b}><th scope="row">{b}</th>{DAYS.map((_, day) => {
      const s = t.slots.find((x) => x.day === day && x.block === block)!
      const best = t.best.some((x) => x.day === day && x.block === block)
      return <td key={day} className={`${s.count ? '' : 'none'} ${best ? 'best' : ''} ${s.count && s.count < 3 ? 'thin' : ''}`} style={{ '--v': s.index ? Math.min(1, s.index / max) : 0 } as React.CSSProperties} title={s.count ? `${s.count} uploads` : 'No uploads'}>{s.index ? <><b>{times(s.index)}</b><small>{s.count}</small></> : <span className="sr">No uploads</span>}</td>
    })}</tr>)}</tbody></table></div>
}
