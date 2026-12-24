import { useState } from 'react'
import { Check, X } from 'lucide-react'
import type { Analytics, Audit as AuditData, BestTime, Channel, ScoredVideo } from '../../../shared/types.ts'
import { Bars, Heatmap, LineChart, MarkChart, slotName } from '../charts.tsx'
import { api, channelPath, clock, full, n, pct, times, useAction, useApi } from '../lib.ts'
import { Empty, Estimate, Link, Loading, Page, Problem, Section, Tabs, useStatus, VideoList } from '../ui.tsx'

export function PickMine({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('')
  const { status, reload } = useStatus()
  const save = useAction(async () => { await api('/api/my-channel', { json: { ref: text } }); reload(); onDone() })
  return <Section title="Which channel is yours?"><p>Enter your @handle to use public numbers. {status.google.configured ? <a href="/auth/google">Sign in with Google</a> : <Link to="/settings">Set up Google sign-in</Link>} to add watch time, subscribers and uploads.</p>
    <form className="row" onSubmit={(e) => { e.preventDefault(); void save.run() }}><input aria-label="Your channel" placeholder="@yourchannel" value={text} onChange={(e) => setText(e.target.value)} /><button className="button primary" disabled={save.busy}>Use this channel</button></form>{save.error && <Problem error={save.error} />}</Section>
}

type Metric = 'views' | 'minutes' | 'subs'
export function Overview() {
  const { data, error, reload } = useApi<{ channel: Channel; uploads: ScoredVideo[]; analytics: Analytics | null; analyticsNote: string }>('/api/dashboard')
  const alerts = useApi<(ScoredVideo & { seen: boolean })[]>('/api/alerts')
  const [metric, setMetric] = useState<Metric>('views')
  const clear = useAction(async () => { await api('/api/alerts/seen', { json: { ids: alerts.data!.map((a) => a.id) } }); alerts.reload() })
  const { status } = useStatus()
  if (error?.code === 'no_my_channel') return <Page title="Overview"><PickMine onDone={reload} /></Page>
  if (error) return <Page title="Overview"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Overview"><Loading rows={6} /></Page>
  const a = data.analytics
  const sum = (f: (d: Analytics['days'][number]) => number) => a!.days.reduce((t, d) => t + f(d), 0)
  const fresh = alerts.data?.filter((x) => !x.seen) ?? []
  const goal = [100, 500, 1000, 5000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1e6, 5e6, 1e7].find((g) => g > (data.channel.subs ?? 0))
  return <Page title={data.channel.title} lead={`${n(data.channel.subs)} subscribers${data.channel.subs !== null && goal ? `, ${full(goal - data.channel.subs)} to go until ${n(goal)}` : ''}`} actions={<Link className="button primary" to="/upload">Upload a video</Link>}>
    {status.scores && <Section title="Your last uploads against your usual" className="feature"><MarkChart videos={data.uploads} /></Section>}
    <div className="split wide-left">
      <Section title="Last 28 days" aside={a && <Tabs label="Show" value={metric} options={[['views', 'Views'], ['minutes', 'Watch time'], ['subs', 'Subscribers']]} onChange={setMetric} />}>
        {a ? <><LineChart label={metric === 'views' ? 'Views' : metric === 'minutes' ? 'Minutes watched' : 'Net new subscribers'} points={a.days.map((d) => ({ date: d.date, value: metric === 'views' ? d.views : metric === 'minutes' ? d.minutes : Math.max(0, d.subsGained - d.subsLost) }))} />
          <dl className="stats"><div><dt>Views</dt><dd>{n(sum((d) => d.views))}</dd></div><div><dt>Watch time</dt><dd>{n(sum((d) => d.minutes) / 60)} h</dd></div><div><dt>Subscribers</dt><dd>+{n(sum((d) => d.subsGained))} / -{n(sum((d) => d.subsLost))}</dd></div><div><dt>Average watched</dt><dd>{pct(a.avgViewPct)}, {clock(a.avgViewSec)}</dd></div></dl></>
          : <Empty action={!status.google.connected && <Link className="button" to="/settings">Connect YouTube</Link>}>{data.analyticsNote}</Empty>}
      </Section>
      <Section title="Alerts" aside={fresh.length > 0 && <button className="button small" disabled={clear.busy} onClick={() => clear.run()}>Mark all seen</button>}>
        {!status.scores ? <Empty>Alerts need scores, which are off for real data.</Empty> : alerts.error ? <Problem error={alerts.error} /> : fresh.length ? <><p className="meta">New standouts from channels you track, last 14 days</p><VideoList videos={fresh} limit={4} /></> : <Empty action={<Link className="button" to="/standouts">See older standouts</Link>}>No new standouts in the last 14 days.</Empty>}
      </Section>
    </div>
    <div className="split wide-left">
      <Section title="Recent uploads" aside={<Link className="button small" to={channelPath(data.channel.id)}>See all</Link>}><VideoList videos={data.uploads} limit={5} channel={false} /></Section>
      {a && <Section title="Where views came from"><Bars rows={a.traffic.map((t) => ({ label: t.source, value: t.views }))} /></Section>}
    </div>
  </Page>
}

export function Audit() {
  const { data, error, reload } = useApi<{ channel: Channel; audit: AuditData }>('/api/audit')
  if (error?.code === 'no_my_channel') return <Page title="Audit"><PickMine onDone={reload} /></Page>
  if (error) return <Page title="Audit"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Audit"><Loading rows={7} /></Page>
  const { findings, score, sample } = data.audit, todo = findings.filter((f) => !f.ok).length
  return <Page title="Audit" lead={`${data.channel.title}, checked against its last ${sample} uploads`} actions={<Link className="button" to="/coach">Ask the coach about it</Link>}>
    {findings.length === 0 ? <Section><Empty>An audit needs at least 5 public videos.</Empty></Section> : <Section title={todo ? `${todo} thing${todo > 1 ? 's' : ''} to work on, most important first` : 'Nothing to fix'} aside={<b className="tally">{score} / 100</b>}>
      <ol className="findings">{findings.map((f) => <li key={f.id} className={f.ok ? 'ok' : 'todo'}>{f.ok ? <Check aria-label="Fine" /> : <X aria-label="To fix" />}<div><h3>{f.title}</h3><p>{f.evidence}</p>{!f.ok && <p className="next"><b>Next:</b> {f.next}</p>}</div></li>)}</ol>
      <Estimate><p>Each check is passed or not, and the score is the weight of the passed ones. The biggest weights are breakouts and view trend (20 each) and posting pace (15). The limits are rules of thumb, not YouTube rules.</p></Estimate></Section>}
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
      {t.best.length ? <><p>Videos posted then reached {times(t.best[0].index!)} your usual views.{t.best.length > 1 && <> Next best: {t.best.slice(1).map((s) => `${slotName(s)} (${times(s.index!)})`).join('; ')}.</>}</p>{!t.confident && <p className="notice slim">Weak evidence: too few uploads per slot. Use it as a hint and keep posting at a steady time.</p>}</> : <Empty>A time slot needs 3 uploads before it can be compared. Post at a few regular times first.</Empty>}
      <Heatmap t={t} /><p className="meta">Big number: views against usual. Small number: how many uploads. Outlined: best slots with 3 or more uploads.</p>
      <Estimate><p>Every upload over 3 days old is compared with your usual views, then grouped by the day and 4-hour block you posted in. Your topic and title matter far more than the hour.</p></Estimate>
    </Section></Page>
}
