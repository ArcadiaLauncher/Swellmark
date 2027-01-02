import { useState, type ReactNode } from 'react'
import { Check, Clock, Lightbulb, TrendingDown, TrendingUp, Wrench, X } from 'lucide-react'
import { clearTime, comparable, growth, halfChange, nextSlot, slotName, WORTH_WAITING } from '../../../shared/metrics.ts'
import type { Analytics, Audit as AuditData, BestTime, Channel, GrowthDay, Post, PostTotals, ScoredVideo, TikTokAccount } from '../../../shared/types.ts'
import { askCoach } from '../ai.tsx'
import { Bars, Heatmap, LineChart, MarkChart } from '../charts.tsx'
import { planLike } from '../draft.ts'
import { api, channelPath, clock, full, n, pct, times, useAction, useApi, when } from '../lib.ts'
import { ComingUp, Missed } from '../posting.tsx'
import { Empty, Estimate, Link, Loading, Page, Problem, Ring, Section, Tabs, TikTokList, useStatus, VideoGrid, VideoList } from '../ui.tsx'

export function PickMine({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('')
  const { status, reload } = useStatus()
  const save = useAction(async () => { await api('/api/my-channel', { json: { ref: text } }); reload(); onDone() })
  return <Section title="Which channel is yours?"><p>Enter your @handle to use public numbers. {status.google.configured ? <a href="/auth/google">Sign in with Google</a> : <Link to="/settings">Set up Google sign-in</Link>} to add watch time and subscribers.</p>
    <form className="row" onSubmit={(e) => { e.preventDefault(); void save.run() }}><input aria-label="Your channel" placeholder="@yourchannel" value={text} onChange={(e) => setText(e.target.value)} /><button className="button primary" disabled={save.busy}>Use this channel</button></form>{save.error && <Problem error={save.error} />}</Section>
}

type Metric = 'views' | 'minutes' | 'subs'
const GOALS = [100, 500, 1000, 5000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1e6, 5e6, 1e7]

// --- YouTube or TikTok ---
type Site = 'youtube' | 'tiktok'
/** Remembered, so moving from Overview to Audit stays on the same site. */
const lastSite = (): Site => { try { return localStorage.getItem('site') === 'tiktok' ? 'tiktok' : 'youtube' } catch { return 'youtube' } }
function BySite({ title, children }: { title: string; children: (site: Site) => ReactNode }) {
  const [site, setSite] = useState(lastSite)
  const pick = (s: Site) => { setSite(s); try { localStorage.setItem('site', s) } catch { /* this visit only */ } }
  const { status } = useStatus()
  return <><div className="site-switch"><Tabs label="Show numbers from" value={site} options={[['youtube', 'YouTube'], ['tiktok', 'TikTok']]} onChange={pick} />{site === 'tiktok' && status.demo && status.tiktok.stats && <span className="meta">Your real TikTok numbers</span>}</div>
    {site === 'tiktok' && !status.tiktok.stats ? <Page title={title}><ConnectTikTok /></Page> : children(site)}</>
}
function ConnectTikTok() {
  const { status: { tiktok } } = useStatus()
  return <Section title={tiktok.connected ? 'Let Swellmark see your TikTok numbers' : 'Connect your TikTok'}>
    <p>{tiktok.connected ? 'You are signed in, but TikTok does not share your numbers yet. Add two permissions on the TikTok developer site, then sign in again.' : 'See your followers, your videos’ views, likes and shares, your best times to post and an audit.'} It is free, and your numbers are stored only on this computer.</p>
    <Link className="button primary" to="/settings#tiktok">{tiktok.connected ? 'Show me how' : 'Set up TikTok'}</Link></Section>
}
const apiBase = (site: Site) => (site === 'tiktok' ? '/api/tiktok' : '/api')

export function Overview() { return <BySite title="Overview">{(site) => (site === 'tiktok' ? <TikTokOverview /> : <YouTubeOverview />)}</BySite> }

function TikTokOverview() {
  const { status } = useStatus()
  const posts = usePosts('tiktok')
  const { data, error, reload } = useApi<TikTokAccount & { last28: PostTotals }>('/api/tiktok/me', true)
  if (error) return <Page title="Overview"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Overview"><Loading rows={6} /></Page>
  const { followers, last28: t, days } = data
  const goal = followers === null ? undefined : GOALS.find((g) => g > followers)
  return <>
    <header className="hero">
      <div className="hero-head">{data.avatar && <img src={data.avatar} alt="" width={64} height={64} onError={(e) => { e.currentTarget.hidden = true }} />}
        <div className="hero-name"><h1>{data.name}</h1><p>{n(followers)} followers{goal && followers !== null ? `, ${full(goal - followers)} to go until ${n(goal)}` : ''}</p>{goal && followers !== null && <div className="track" aria-hidden><i style={{ width: `${(followers / goal) * 100}%` }} /></div>}</div>
        <div className="actions"><Link className="button" to="/tiktok">Find ideas</Link><Link className="button primary" to="/tiktok/post">Post a video</Link></div></div>
      {status.scores && <MarkChart videos={data.videos} />}
    </header>
    <Missed {...posts} />
    <TikTokGrowth days={days} videoCount={data.videoCount} />
    <div className="split wide-left">
      <Section title="Posts from the last 28 days">
        {t.posts ? <><dl className="stats five"><div><dt>Posts</dt><dd>{n(t.posts)}</dd></div><div><dt>Views</dt><dd>{n(t.views)}</dd></div><div><dt>Likes</dt><dd>{n(t.likes)}</dd></div><div><dt>Comments</dt><dd>{n(t.comments)}</dd></div><div><dt>Shares</dt><dd>{n(t.shares)}</dd></div></dl>
          <p className="meta">What those posts have so far. TikTok does not give apps views per day, watch time or where viewers came from. Those are in <a href="https://www.tiktok.com/tiktokstudio/analytics" target="_blank" rel="noreferrer">TikTok Studio</a>.</p></>
          : <Empty action={<Link className="button" to="/tiktok/post">Post a video</Link>}>No public posts in the last 28 days.</Empty>}
      </Section>
      <DoNext site="tiktok" />
    </div>
    <ComingUp {...posts} />
    <Section title="Your videos" aside={<span className="meta">{n(data.likes)} likes in total</span>}>{data.videos.length ? <TikTokList videos={data.videos} /> : <Empty>TikTok shares only public videos, and there are none yet.</Empty>}</Section>
  </>
}

/** Exact while it fits on the tile. */
const whole = (x: number) => (Math.abs(x) < 10_000 ? full(x) : n(x))
const RANGES: [string, string][] = [['7', '7 days'], ['28', '28 days'], ['90', '90 days'], ['365', 'Year']]
/** Totals from the days Swellmark noted them, because TikTok gives apps no history. */
function TikTokGrowth({ days, videoCount }: { days: GrowthDay[]; videoCount: number | null }) {
  const [what, setWhat] = useState<'followers' | 'views' | 'likes'>('followers')
  const [range, setRange] = useState('28')
  const of = (k: typeof what) => growth(days, k, Number(range))
  const now = of(what), label = { followers: 'Followers', views: 'Views', likes: 'Likes' }
  return <Section title="Growth" aside={<Tabs label="Time range" value={range} options={RANGES} onChange={setRange} />}>
    <div className="tiles" role="group" aria-label="Show on the chart">{(['followers', 'views', 'likes'] as const).map((k) => { const g = of(k), c = g.change; return <button key={k} aria-pressed={what === k} onClick={() => setWhat(k)}><span>{label[k]}</span><b>{c === null ? n(g.points.at(-1)?.value ?? null) : `${c < 0 ? '-' : '+'}${n(Math.abs(c))}`}</b>
      <small className={c === null || c === 0 ? '' : c > 0 ? 'up' : 'down'}>{c === null ? 'so far' : c === 0 ? 'No change' : <>{c > 0 ? <TrendingUp aria-hidden /> : <TrendingDown aria-hidden />}{whole(g.points.at(-1)!.value)} now</>}</small></button> })}</div>
    {now.points.length > 1 ? <LineChart key={what + range} fit label={`Total ${what}`} points={now.points} />
      : <p className="notice slim">TikTok gives apps no past numbers, so Swellmark notes yours each day it is open. The line starts on the second day.</p>}
    <p className="meta">Noted on {now.points.length} {now.points.length === 1 ? 'day' : 'days'} in this time.{what === 'views' && ` These are all views on your ${(videoCount ?? 0) > 100 ? 'newest 100 ' : ''}public videos, so deleting or hiding a video lowers them.`}</p>
  </Section>
}

function YouTubeOverview() {
  const { status } = useStatus()
  const { data, error, reload } = useApi<{ channel: Channel; uploads: ScoredVideo[]; analytics: Analytics | null; analyticsNote: string }>('/api/dashboard', true)
  const alerts = useApi<(ScoredVideo & { seen: boolean })[]>('/api/alerts', 'aside')
  const posts = usePosts('youtube')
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
        <div className="hero-name"><h1>{data.channel.title}</h1><p>{n(subs)} subscribers{goal && subs !== null ? `, ${full(goal - subs)} to go until ${n(goal)}` : ''}</p>{goal && subs !== null && <div className="track" aria-hidden><i style={{ width: `${(subs / goal) * 100}%` }} /></div>}</div>
        <div className="actions"><Link className="button" to="/workshop">Plan a video</Link><Link className="button primary" to="/upload">Upload</Link></div></div>
      {status.scores && <MarkChart videos={data.uploads} />}
    </header>
    <Missed {...posts} />
    <div className="split wide-left">
      <Section title="Last 28 days">
        {a ? <><div className="tiles" role="group" aria-label="Show on the chart">{tiles.map(([m, label, value]) => <button key={m} aria-pressed={metric === m} onClick={() => setMetric(m)}><span>{label}</span><b>{value}</b>{status.scores && <Change of={series[m]} />}</button>)}</div>
          <LineChart label={metric === 'views' ? 'Views' : metric === 'minutes' ? 'Minutes watched' : 'Net new subscribers'} points={a.days.map((d, i) => ({ date: d.date, value: series[metric][i] }))} />
          <p className="meta">People watched {pct(a.avgViewPct)} of each video on average, {clock(a.avgViewSec)}. Today is not included, because YouTube reports these a day or more late.{status.scores && ' Changes compare the last 14 days with the 14 before.'}</p></>
          : <Empty action={!status.google.connected && <Link className="button" to="/settings">Connect YouTube</Link>}>{data.analyticsNote}</Empty>}
      </Section>
      <div><DoNext site="youtube" standout={fresh[0]} /><ComingUp {...posts} /></div>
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
/** The posting page, with the best time already filled in. */
const bestPath = (site: Site) => `/${site === 'tiktok' ? 'tiktok/post' : 'upload'}?at=best`
/** The next time in the best slot. On TikTok it stays an hour away from the user's other TikToks, as the posting page does. */
function useNextBest(site: Site, slot: BestTime['best'][number] | undefined) {
  const others = useApi<number[]>(slot && site === 'tiktok' ? '/api/tiktok/times' : null)
  return slot && !others.loading ? clearTime(others.data ?? [], nextSlot(slot).getTime()) : null
}
/** Posts made here. A problem with the list itself shows on the posting page. */
function usePosts(site: Site) {
  const { data, reload } = useApi<Post[]>(`/api/posts?site=${site}`)
  return { posts: data ?? [], reload }
}
/** The three most useful things to do now, each one press away. */
function DoNext({ site, standout }: { site: Site; standout?: ScoredVideo }) {
  const { status } = useStatus()
  const audit = useApi<{ audit: AuditData }>(status.scores ? `${apiBase(site)}/audit` : null, true)
  const timing = useApi<{ timing: BestTime }>(status.scores ? `${apiBase(site)}/timing?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}` : null, true)
  const fix = audit.data?.audit.findings.find((f) => !f.ok), slot = timing.data?.timing.best[0], next = useNextBest(site, slot)
  return <Section title="Do next"><ol className="next-list">
    {standout && <li><Lightbulb aria-hidden /><div><strong>Try an idea that is working</strong><p>“{standout.title}” got {times(standout.scores!.multiple!)} the usual for {standout.channelTitle}.</p><button className="button small" onClick={() => planLike(standout)}>Plan my version</button></div></li>}
    {fix && <li><Wrench aria-hidden /><div><strong>{fix.title}</strong><p>{fix.evidence}. {fix.next}</p><button className="button small" onClick={() => askCoach(fixQuestion(fix, site))}>Ask the coach how</button></div></li>}
    {slot && next && <li><Clock aria-hidden /><div><strong>Post {when(next)}</strong><p>Your videos posted around then did {times(slot.index!)} your usual.</p><div className="actions"><Link className="button small" to={bestPath(site)}>Schedule a video</Link><Link className="button small" to="/timing">See all times</Link></div></div></li>}
    {!standout && !fix && !slot && <li><Lightbulb aria-hidden /><div><strong>Find your next idea</strong><p>{site === 'tiktok' ? 'Search your topic on TikTok and save the videos worth learning from.' : 'Look up a topic, or track channels like yours to see what works for them.'}</p><Link className="button small" to={site === 'tiktok' ? '/tiktok' : '/keywords'}>{site === 'tiktok' ? 'Search TikTok' : 'Research a topic'}</Link></div></li>}
  </ol></Section>
}
export const fixQuestion = (f: { title: string; evidence: string }, site: Site = 'youtube') => `My ${site === 'tiktok' ? 'TikTok ' : ''}audit to-do is "${f.title}" (now: ${f.evidence}). How do I do that on my ${site === 'tiktok' ? 'TikTok account' : 'channel'}?`

export function Audit() { return <BySite title="Audit">{(site) => <AuditOf key={site} site={site} />}</BySite> }
function AuditOf({ site }: { site: Site }) {
  const tt = site === 'tiktok'
  const { data, error, reload } = useApi<{ channel: Pick<Channel, 'title'>; audit: AuditData }>(`${apiBase(site)}/audit`, true)
  if (error?.code === 'no_my_channel') return <Page title="Audit"><PickMine onDone={reload} /></Page>
  if (error) return <Page title="Audit"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Audit"><Loading rows={7} /></Page>
  const { findings, score, sample } = data.audit, todo = findings.filter((f) => !f.ok), fine = findings.filter((f) => f.ok)
  const WHERE: Record<string, [string, string]> = tt ? { cadence: ['/timing', 'Best times to post'], rhythm: ['/timing', 'Best times to post'], hits: ['/tiktok', 'Search TikTok'], trend: ['/tiktok', 'Search TikTok'], captions_text: ['/tiktok/post', 'Write a caption'], hashtags: ['/tiktok/post', 'Write a caption'] } : { cadence: ['/timing', 'Best times to post'], rhythm: ['/timing', 'Best times to post'], hits: ['/standouts', 'See standouts'], trend: ['/standouts', 'See standouts'], titles: ['/workshop', 'Write titles'], descriptions: ['/workshop', 'Write descriptions'], tags: ['/workshop', 'Write tags'] }
  return <Page title="Audit" lead={`${data.channel.title}, checked against ${tt ? 'your' : 'its'} last ${sample} ${tt ? 'public TikToks' : 'uploads'}`}>
    {findings.length === 0 ? <Section><Empty>An audit needs at least 5 public videos.</Empty></Section> : <>
      <Section><div className="score-line"><Ring value={score} label="Audit score" size={96} /><div><h2>{todo.length ? `${todo.length} thing${todo.length > 1 ? 's' : ''} to work on` : 'Nothing to fix'}</h2><p>{fine.length} of {findings.length} checks passed.{todo.length > 0 && ` Fixing the first one is worth the most: ${todo[0].weight} points.`}</p></div></div>
        <Estimate site={tt ? 'TikTok' : 'YouTube'}><p>Each check is passed or not, and the score is the weight of the passed ones. The biggest weights are breakouts and view trend (20 each) and posting pace (15). {tt ? 'Captions count 10, steady rhythm 10 and hashtags 5. TikTok shows apps only the first 150 characters of a caption, so longer ones are left out of the hashtag check.' : ''} The limits are rules of thumb, not {tt ? 'TikTok' : 'YouTube'} rules.</p></Estimate></Section>
      {todo.length > 0 && <Section title="To do, most important first"><ol className="findings">{todo.map((f) => <li key={f.id} className="todo"><X aria-label="To fix" /><div><h3>{f.title}</h3><p>{f.evidence}</p><p className="next"><b>Next:</b> {f.next}</p><div className="actions"><button className="button small" onClick={() => askCoach(fixQuestion(f, site))}>Ask the coach how</button>{WHERE[f.id] && <Link className="button small" to={WHERE[f.id][0]}>{WHERE[f.id][1]}</Link>}</div></div></li>)}</ol></Section>}
      {fine.length > 0 && <Section title="Going well"><ul className="findings fine">{fine.map((f) => <li key={f.id} className="ok"><Check aria-label="Fine" /><div><h3>{f.title}</h3><p>{f.evidence}</p></div></li>)}</ul></Section>}
    </>}
  </Page>
}

export function Timing() { return <BySite title="Best time to post">{(site) => <TimingOf key={site} site={site} />}</BySite> }
function TimingOf({ site }: { site: Site }) {
  const tt = site === 'tiktok'
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const { data, error, reload } = useApi<{ channel: Pick<Channel, 'title'>; timing: BestTime }>(`${apiBase(site)}/timing?tz=${encodeURIComponent(zone)}`, true)
  const next = useNextBest(site, data?.timing.best[0])
  if (error?.code === 'no_my_channel') return <Page title="Best time to post"><PickMine onDone={reload} /></Page>
  if (error) return <Page title="Best time to post"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Best time to post"><Loading /></Page>
  const t = data.timing
  return <Page title="Best time to post" lead={`Based on ${t.sample} of your ${tt ? 'TikToks' : 'uploads'}, shown in your time (${zone.replace(/_/g, ' ')})`}>
    <Section title={t.best.length ? slotName(t.best[0]) : t.slots.some(comparable) ? 'No time stands out yet' : 'Not enough uploads yet'}>
      {t.best.length ? <><p>Videos posted then reached {times(t.best[0].index!)} your usual views.{t.best.length > 1 && <> Next best: {t.best.slice(1).map((s) => `${slotName(s)} (${times(s.index!)})`).join('; ')}.</>}</p>{!t.confident && <p className="notice slim">Weak evidence: too few uploads per slot. Use it as a hint and keep posting at a steady time.</p>}<div className="actions"><Link className="button primary" to={bestPath(site)}>Schedule for {next ? when(next) : 'then'}</Link></div></> : <Empty>{t.slots.some(comparable) ? 'None of the times with 3 or more uploads beat your usual views, so there is none to suggest. Post when it suits you.' : 'A time slot needs 3 uploads before it can be compared. Post at a few regular times first.'}</Empty>}
      <Heatmap t={t} /><p className="meta">Big number: views against usual. Small number: how many uploads.{t.best.length > 0 && ' Outlined: times worth choosing.'}</p>
      <Estimate site={tt ? 'TikTok' : 'YouTube'}><p>Every upload over 3 days old is compared with your usual views, then grouped by the day and 4-hour block you posted in. A time is suggested only if it has 3 or more uploads and they reached at least {times(WORTH_WAITING)} your usual views. Your topic and title matter far more than the hour.</p></Estimate>
    </Section></Page>
}
