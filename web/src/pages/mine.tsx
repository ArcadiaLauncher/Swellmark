import { useState } from 'react'
import { Check, Clock, Lightbulb, TrendingDown, TrendingUp, Wrench, X } from 'lucide-react'
import { halfChange, nextSlot } from '../../../shared/metrics.ts'
import type { Analytics, Audit as AuditData, BestTime, Channel, ScoredVideo } from '../../../shared/types.ts'
import { askCoach } from '../ai.tsx'
import { Bars, Heatmap, LineChart, MarkChart, slotName } from '../charts.tsx'
import { planLike } from '../draft.ts'
import { api, channelPath, clock, full, n, pct, times, useAction, useApi } from '../lib.ts'
import { Empty, Estimate, Link, Loading, Page, Problem, Ring, Section, useStatus, VideoGrid, VideoList } from '../ui.tsx'

export function PickMine({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('')
  const { status, reload } = useStatus()
  const save = useAction(async () => { await api('/api/my-channel', { json: { ref: text } }); reload(); onDone() })
  return <Section title="Which channel is yours?"><p>Enter your @handle to use public numbers. {status.google.configured ? <a href="/auth/google">Sign in with Google</a> : <Link to="/settings">Set up Google sign-in</Link>} to add watch time, subscribers and uploads.</p>
    <form className="row" onSubmit={(e) => { e.preventDefault(); void save.run() }}><input aria-label="Your channel" placeholder="@yourchannel" value={text} onChange={(e) => setText(e.target.value)} /><button className="button primary" disabled={save.busy}>Use this channel</button></form>{save.error && <Problem error={save.error} />}</Section>
}

type Metric = 'views' | 'minutes' | 'subs'
const GOALS = [100, 500, 1000, 5000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1e6, 5e6, 1e7]
const when = (d: Date) => d.toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric' })

export function Overview() {
  const { status } = useStatus()
  const { data, error, reload } = useApi<{ channel: Channel; uploads: ScoredVideo[]; analytics: Analytics | null; analyticsNote: string }>('/api/dashboard')
  const alerts = useApi<(ScoredVideo & { seen: boolean })[]>('/api/alerts')
  const [metric, setMetric] = useState<Metric>('views')
  const clear = useAction(async () => { await api('/api/alerts/seen', { json: { ids: alerts.data!.map((a) => a.id) } }); alerts.reload() })
  if (error?.code === 'no_my_channel') return <Page title="Overview"><PickMine onDone={reload} /></Page>
  if (error) return <Page title="Overview"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Overview"><Loading rows={6} /></Page>
  const a = data.analytics, subs = data.channel.subs
  const fresh = alerts.data?.filter((x) => !x.seen) ?? []
  const goal = subs === null ? undefined : GOALS.find((g) => g > subs)
  const series: Record<Metric, number[]> = { views: a?.days.map((d) => d.views) ?? [], minutes: a?.days.map((d) => d.minutes) ?? [], subs: a?.days.map((d) => d.subsGained - d.subsLost) ?? [] }
  const total = (m: Metric) => series[m].reduce((x, y) => x + y, 0)
  const net = total('subs')
  const tiles: [Metric, string, string][] = [['views', 'Views', n(total('views'))], ['minutes', 'Watch time', `${n(total('minutes') / 60)} h`], ['subs', 'Subscribers', `${net >= 0 ? '+' : '-'}${n(Math.abs(net))}`]]
  return <>
    <header className="hero">
      <div className="hero-head"><img src={data.channel.thumb} alt="" width={64} height={64} />
        <div><h1>{data.channel.title}</h1><p>{n(subs)} subscribers{goal && subs !== null ? `, ${full(goal - subs)} to go until ${n(goal)}` : ''}</p>{goal && subs !== null && <div className="track" aria-hidden><i style={{ width: `${(subs / goal) * 100}%` }} /></div>}</div>
        <div className="actions"><Link className="button" to="/workshop">Plan a video</Link><Link className="button primary" to="/upload">Upload</Link></div></div>
      {status.scores && <MarkChart videos={data.uploads} />}
    </header>
    <div className="split wide-left">
      <Section title="Last 28 days">
        {a ? <><div className="tiles" role="group" aria-label="Show on the chart">{tiles.map(([m, label, value]) => <button key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}><span>{label}</span><b>{value}</b>{status.scores && <Change of={series[m]} />}</button>)}</div>
          <LineChart label={metric === 'views' ? 'Views' : metric === 'minutes' ? 'Minutes watched' : 'Net new subscribers'} points={a.days.map((d, i) => ({ date: d.date, value: Math.max(0, series[metric][i]) }))} />
          <p className="meta">People watched {pct(a.avgViewPct)} of each video on average, {clock(a.avgViewSec)}.{status.scores && ' Changes compare the last 14 days with the 14 before.'}</p></>
          : <Empty action={!status.google.connected && <Link className="button" to="/settings">Connect YouTube</Link>}>{data.analyticsNote}</Empty>}
      </Section>
      <DoNext standout={fresh[0]} />
    </div>
    {status.scores && <Section title="New standouts from channels you track" aside={fresh.length > 0 ? <button className="button small" disabled={clear.busy} onClick={() => clear.run()}>Mark all seen</button> : undefined}>
      {alerts.error ? <Problem error={alerts.error} /> : fresh.length ? <VideoGrid videos={fresh} limit={4} onPlan={planLike} /> : <Empty action={<Link className="button" to="/standouts">See older standouts</Link>}>Nothing new in the last 14 days.</Empty>}
    </Section>}
    <div className={a ? 'split wide-left' : ''}>
      <Section title="Recent uploads" aside={<Link className="button small" to={channelPath(data.channel.id)}>See all</Link>}><VideoList videos={data.uploads} limit={5} channel={false} /></Section>
      {a && <Section title="Where views came from"><Bars rows={a.traffic.map((t) => ({ label: t.source, value: t.views }))} /></Section>}
    </div>
  </>
}
function Change({ of }: { of: number[] }) {
  const c = halfChange(of)
  if (c === null) return null
  return <small className={c >= 1 ? 'up' : c <= -1 ? 'down' : ''}>{c >= 1 ? <TrendingUp aria-hidden /> : c <= -1 ? <TrendingDown aria-hidden /> : null}{Math.abs(c) < 1 ? 'Steady' : `${c > 0 ? 'Up' : 'Down'} ${pct(Math.abs(c))}`}</small>
}
/** The three most useful things to do now, each one press away. */
function DoNext({ standout }: { standout?: ScoredVideo }) {
  const { status } = useStatus()
  const audit = useApi<{ audit: AuditData }>(status.scores ? '/api/audit' : null)
  const timing = useApi<{ timing: BestTime }>(status.scores ? `/api/timing?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}` : null)
  const fix = audit.data?.audit.findings.find((f) => !f.ok), slot = timing.data?.timing.best[0]
  return <Section title="Do next"><ol className="next-list">
    {standout && <li><Lightbulb aria-hidden /><div><strong>Try an idea that is working</strong><p>“{standout.title}” got {times(standout.scores!.multiple!)} the usual for {standout.channelTitle}.</p><button className="button small" onClick={() => planLike(standout)}>Plan my version</button></div></li>}
    {fix && <li><Wrench aria-hidden /><div><strong>{fix.title}</strong><p>{fix.evidence}. {fix.next}</p><button className="button small" onClick={() => askCoach(fixQuestion(fix))}>Ask the coach how</button></div></li>}
    {slot && <li><Clock aria-hidden /><div><strong>Post {when(nextSlot(slot))}</strong><p>Your videos posted around then did {times(slot.index!)} your usual.</p><Link className="button small" to="/timing">See all times</Link></div></li>}
    {!standout && !fix && !slot && <li><Lightbulb aria-hidden /><div><strong>Find your next idea</strong><p>Look up a topic, or track channels like yours to see what works for them.</p><Link className="button small" to="/keywords">Research a topic</Link></div></li>}
  </ol></Section>
}
export const fixQuestion = (f: { title: string; evidence: string }) => `My audit to-do is "${f.title}" (now: ${f.evidence}). How do I do that on my channel?`

export function Audit() {
  const { data, error, reload } = useApi<{ channel: Channel; audit: AuditData }>('/api/audit')
  if (error?.code === 'no_my_channel') return <Page title="Audit"><PickMine onDone={reload} /></Page>
  if (error) return <Page title="Audit"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Audit"><Loading rows={7} /></Page>
  const { findings, score, sample } = data.audit, todo = findings.filter((f) => !f.ok), fine = findings.filter((f) => f.ok)
  const WHERE: Record<string, [string, string]> = { cadence: ['/timing', 'Best times to post'], rhythm: ['/timing', 'Best times to post'], hits: ['/standouts', 'See standouts'], trend: ['/standouts', 'See standouts'], titles: ['/workshop', 'Write titles'], descriptions: ['/workshop', 'Write descriptions'], tags: ['/workshop', 'Write tags'] }
  return <Page title="Audit" lead={`${data.channel.title}, checked against its last ${sample} uploads`}>
    {findings.length === 0 ? <Section><Empty>An audit needs at least 5 public videos.</Empty></Section> : <>
      <Section><div className="score-line"><Ring value={score} label="Audit score" size={96} /><div><h2>{todo.length ? `${todo.length} thing${todo.length > 1 ? 's' : ''} to work on` : 'Nothing to fix'}</h2><p>{fine.length} of {findings.length} checks passed.{todo.length > 0 && ` Fixing the first one is worth the most: ${todo[0].weight} points.`}</p></div></div>
        <Estimate><p>Each check is passed or not, and the score is the weight of the passed ones. The biggest weights are breakouts and view trend (20 each) and posting pace (15). The limits are rules of thumb, not YouTube rules.</p></Estimate></Section>
      {todo.length > 0 && <Section title="To do, most important first"><ol className="findings">{todo.map((f) => <li key={f.id} className="todo"><X aria-label="To fix" /><div><h3>{f.title}</h3><p>{f.evidence}</p><p className="next"><b>Next:</b> {f.next}</p><div className="actions"><button className="button small" onClick={() => askCoach(fixQuestion(f))}>Ask the coach how</button>{WHERE[f.id] && <Link className="button small" to={WHERE[f.id][0]}>{WHERE[f.id][1]}</Link>}</div></div></li>)}</ol></Section>}
      {fine.length > 0 && <Section title="Going well"><ul className="findings fine">{fine.map((f) => <li key={f.id} className="ok"><Check aria-label="Fine" /><div><h3>{f.title}</h3><p>{f.evidence}</p></div></li>)}</ul></Section>}
    </>}
  </Page>
}

export function Timing() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const { data, error, reload } = useApi<{ channel: Channel; timing: BestTime }>(`/api/timing?tz=${encodeURIComponent(zone)}`)
  if (error?.code === 'no_my_channel') return <Page title="Best time to post"><PickMine onDone={reload} /></Page>
  if (error) return <Page title="Best time to post"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Best time to post"><Loading /></Page>
  const t = data.timing
  return <Page title="Best time to post" lead={`Based on ${t.sample} of your uploads, shown in your time (${zone.replace(/_/g, ' ')})`}>
    <Section title={t.best.length ? slotName(t.best[0]) : 'Not enough uploads yet'}>
      {t.best.length ? <><p>Videos posted then reached {times(t.best[0].index!)} your usual views.{t.best.length > 1 && <> Next best: {t.best.slice(1).map((s) => `${slotName(s)} (${times(s.index!)})`).join('; ')}.</>}</p>{!t.confident && <p className="notice slim">Weak evidence: too few uploads per slot. Use it as a hint and keep posting at a steady time.</p>}<div className="actions"><Link className="button primary" to="/upload?at=best">Schedule for {when(nextSlot(t.best[0]))}</Link></div></> : <Empty>A time slot needs 3 uploads before it can be compared. Post at a few regular times first.</Empty>}
      <Heatmap t={t} /><p className="meta">Big number: views against usual. Small number: how many uploads. Outlined: best slots with 3 or more uploads.</p>
      <Estimate><p>Every upload over 3 days old is compared with your usual views, then grouped by the day and 4-hour block you posted in. Your topic and title matter far more than the hour.</p></Estimate>
    </Section></Page>
}
