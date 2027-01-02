import { ArrowUpRight } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import type { Channel as Ch, Checklist, KeywordReport, ScoredVideo, Video } from '../../../shared/types.ts'
import { MarkChart } from '../charts.tsx'
import { freshCount } from '../../../shared/metrics.ts'
import { askCoach } from '../ai.tsx'
import { planLike, planVideo } from '../draft.ts'
import { ago, api, channelPath, clock, full, go, isSample, n, pct, tiktokSearch, times, useAction, useApi } from '../lib.ts'
import { ChecklistView, Copy, Empty, Estimate, Link, Loading, Meter, Page, Problem, Ring, ScoresOff, Section, Tabs, useStatus, VideoGrid, VideoList, YouTubeLink } from '../ui.tsx'

const verdict = (s: number) => (s >= 65 ? 'Worth a video' : s >= 45 ? 'Possible with a fresh angle' : 'Hard to win or little interest')

export function Keywords({ q }: { q: string }) {
  const [text, setText] = useState(q)
  useEffect(() => setText(q), [q])
  const { data, error, loading, reload } = useApi<KeywordReport>(q ? `/api/keyword?q=${encodeURIComponent(q)}` : null, true)
  const saved = useApi<string[]>('/api/keywords')
  const save = useAction(async (on: boolean) => {
    if (on) await api('/api/keywords', { json: { q } })
    else await api(`/api/keywords?q=${encodeURIComponent(q)}`, { method: 'DELETE' })
    reload(); saved.reload()
  })
  const [sort, setSort] = useState<'rank' | 'views' | 'new'>('rank')
  const fresh = data ? freshCount(data.videos) : 0
  const sorted = !data || sort === 'rank' ? data?.videos ?? [] : [...data.videos].sort((a, b) => (sort === 'views' ? (b.views ?? 0) - (a.views ?? 0) : b.publishedAt.localeCompare(a.publishedAt)))
  const submit = (e: FormEvent) => { e.preventDefault(); if (text.trim()) go(`/keywords?q=${encodeURIComponent(text.trim())}`) }
  return <Page title="Keywords" lead="See who already ranks for a search, how much interest there is, and which nearby terms to try.">
    <form className="row" onSubmit={submit}><input aria-label="Keyword" value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: roblox tycoon tutorial" maxLength={100} /><button className="button primary">Research</button></form>
    {!q && <Saved words={saved.data ?? []} />}
    {q && loading && !data && <Loading />}
    {error && <Problem error={error} retry={reload} />}
    {data && <>
      <div className="split">
        <Section title={`“${data.query}”`} aside={<button className="button small" disabled={save.busy} onClick={() => save.run(!data.saved)}>{data.saved ? 'Remove from saved' : 'Save'}</button>}>
          {data.scores ? <>
            <p className="verdict"><Ring value={data.scores.overall} label="Overall" size={84} /><span>{verdict(data.scores.overall)}<small>Overall, out of 100</small></span></p>
            <p>{fresh} of the top {Math.min(20, data.videos.length)} videos are less than a year old. {fresh >= 8 ? 'People still make and watch new ones.' : 'Mostly older videos rank, so a new one could stand out, or interest has faded.'}</p>
            <Meter label="Demand" value={data.scores.demand} hint={`The typical ranking video gets ${full(data.scores.medianViewsPerDay)} views a day`} />
            <Meter label="Competition" tone="hot" value={data.scores.competition} hint={`${pct(data.scores.bigChannelShare * 100)} from channels over 100K subscribers, ${pct(data.scores.exactTitleShare * 100)} with every word in the title`} />
            <Estimate><p>YouTube does not publish search volume, so this is worked out from the top {data.scores.sample} results.</p><ul><li><b>Demand</b> is the middle video’s lifetime views per day on a log scale, where 10,000 a day scores 100.</li><li><b>Competition</b> is 40% share of channels over 100K subscribers, 35% share of titles with every word, 25% middle view count of the top 10.</li><li><b>Overall</b> is 55% demand plus 45% of (100 minus competition).</li></ul><p>Old videos can make a fading topic look busy. Check the dates below.</p></Estimate>
          </> : <ScoresOffOrThin />}
        </Section>
        <Section title="Related terms">
          <Related key={data.query} terms={data.related} />
          <p className="meta">Phrases found in the titles and tags of the ranking videos.</p>
          <p><a className="button small" href={tiktokSearch(data.query)} target="_blank" rel="noreferrer">Search this on TikTok <ArrowUpRight aria-hidden /></a></p>
        </Section>
      </div>
      <Section title="Videos that rank now" aside={<div className="actions"><button className="button small" onClick={() => askCoach(`I am thinking about a video on "${data.query}". These titles rank now: ${data.videos.slice(0, 8).map((v) => `"${v.title}"`).join(', ')}. What angle is missing that would fit my channel?`)}>Ask the coach for an angle</button><Link className="button small primary" to={`/workshop?topic=${encodeURIComponent(data.query)}`}>Plan a video on this</Link></div>}><Tabs label="Sort by" value={sort} options={[['rank', 'Search order'], ['views', 'Most views'], ['new', 'Newest']]} onChange={setSort} />{data.videos.length ? <VideoList key={sort} videos={sorted} /> : <Empty>No videos found. Try fewer words.</Empty>}</Section>
    </>}
  </Page>
}
/** The first ones are shared by the most videos. The rest wait behind a button, so this is not longer than the scores beside it. */
function Related({ terms }: { terms: KeywordReport['related'] }) {
  const [all, setAll] = useState(false)
  if (!terms.length) return <Empty>The top results share no other phrases.</Empty>
  return <><ul className="terms">{(all ? terms : terms.slice(0, 8)).map((r) => <li key={r.term}><Link to={`/keywords?q=${encodeURIComponent(r.term)}`}>{r.term}</Link><span className="meta">in {r.videos} videos{r.medianViews !== null && `, ${n(r.medianViews)} typical views`}</span></li>)}</ul>
    {!all && terms.length > 8 && <button className="button small" onClick={() => setAll(true)}>Show all {terms.length}</button>}</>
}
/** Saved keywords, with their scores side by side when asked for. */
function Saved({ words }: { words: string[] }) {
  const { status, reload } = useStatus()
  const [rows, setRows] = useState<KeywordReport[]>([])
  const compare = useAction(async () => {
    setRows([])
    try { for (const w of words.slice(0, 10)) { const r = await api<KeywordReport>(`/api/keyword?q=${encodeURIComponent(w)}`); setRows((old) => [...old, r].sort((a, b) => (b.scores?.overall ?? -1) - (a.scores?.overall ?? -1))) } } finally { reload() }
  })
  if (!words.length) return <Section title="Saved keywords"><Empty>Search for something above, then save the ones you want to come back to. Two or more can be compared here.</Empty></Section>
  return <Section title="Saved keywords" aside={status.scores && words.length > 1 && <button className="button small" disabled={compare.busy} onClick={() => compare.run()}>{compare.busy ? `Checking ${rows.length + 1} of ${Math.min(10, words.length)}` : 'Compare them'}</button>}>
    <div className="chips">{words.map((k) => <Link key={k} to={`/keywords?q=${encodeURIComponent(k)}`}>{k}</Link>)}</div>
    {status.scores && words.length > 1 && !rows.length && <p className="meta">Comparing uses up to one of your 100 daily searches for each keyword{words.length > 10 && ', newest 10'}.</p>}
    {compare.error && <Problem error={compare.error} />}
    {rows.length > 0 && <><div className="scroll"><table className="data"><thead><tr><th>Keyword</th><th>Overall</th><th>Demand</th><th>Competition</th><th>Views a day</th></tr></thead><tbody>{rows.map((r) => <tr key={r.query}><th scope="row"><Link to={`/keywords?q=${encodeURIComponent(r.query)}`}>{r.query}</Link></th><td><b>{r.scores?.overall ?? 'Too few'}</b></td><td>{r.scores?.demand ?? ''}</td><td>{r.scores?.competition ?? ''}</td><td>{r.scores ? full(r.scores.medianViewsPerDay) : ''}</td></tr>)}</tbody></table></div><Estimate><p>Overall is 55% demand plus 45% of (100 minus competition). Open a keyword to see how its numbers were worked out.</p></Estimate></>}
  </Section>
}
function ScoresOffOrThin() { return useStatus().status.scores ? <Empty>Too few results to score this one.</Empty> : <ScoresOff /> }

interface VideoReply { video: ScoredVideo; channel: Ch | null; checklist: Checklist; tracked: boolean }
export function VideoPage({ id }: { id: string }) {
  const [kw, setKw] = useState('')
  const [asked, setAsked] = useState('')
  const scoresOn = useStatus().status.scores
  const { data, error, reload } = useApi<VideoReply>(`/api/video?id=${encodeURIComponent(id)}&keyword=${encodeURIComponent(asked)}`, true)
  const track = useAction(async () => { await api('/api/tracked', { json: { ref: data!.video.channelId } }); reload() })
  if (error) return <Page title="Video scorecard"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Video scorecard"><Loading /></Page>
  const { video: v, channel, checklist } = data, s = v.scores
  return <Page title={v.title} lead={<><Link to={channelPath(v.channelId)}>{v.channelTitle}</Link>{channel?.subs != null && `, ${n(channel.subs)} subscribers`}. Posted {ago(v.publishedAt)}, {clock(v.durationSec)}{v.isShort && ', Short'}</>}
    actions={<><button className="button primary" onClick={() => planLike(v)}>Plan my version</button><YouTubeLink path={`watch?v=${v.id}`} id={v.id}>Watch</YouTubeLink>{!data.tracked && <button className="button" disabled={track.busy} onClick={() => track.run()}>Track channel</button>}</>}>
    {track.error && <Problem error={track.error} />}
    <div className="split wide-left">
      <Section title={isSample(v.id) ? 'Sample numbers' : 'From YouTube'}><img className="hero-thumb" src={v.thumb} alt="" width={480} height={270} />
        <dl className="stats"><div><dt>Views</dt><dd>{n(v.views)}</dd></div><div><dt>Likes</dt><dd>{n(v.likes)}</dd></div><div><dt>Comments</dt><dd>{n(v.comments)}</dd></div></dl></Section>
      <Section title="Compared with this channel">
        {s ? <>
          {s.multiple !== null ? <p className="verdict"><b>{times(s.multiple)}</b><span>{s.multiple >= 2 ? 'A standout for this channel' : s.multiple >= 0.8 ? 'About usual for this channel' : 'Below usual for this channel'}<small>Usual is {n(s.usualViews)} views</small></span></p> : <Empty>This channel has fewer than 5 comparable videos, so there is no usual to compare with.</Empty>}
          <dl className="stats"><div><dt>Views per hour since posting</dt><dd>{n(s.viewsPerHour)}</dd></div>{s.recentPerHour !== null && <div><dt>Views per hour lately</dt><dd>{n(s.recentPerHour)}</dd></div>}<div><dt>Engagement</dt><dd>{s.engagementPct === null ? 'Hidden' : pct(s.engagementPct, 1)}</dd></div></dl>
          <Estimate><ul><li><b>Usual</b> is the middle view count of the channel’s last {s.sample} other {v.isShort ? 'Shorts' : 'long videos'} that are at least 3 days old.</li><li><b>Engagement</b> is likes plus comments, divided by views.</li><li>A video under 3 days old is still collecting views, so its number will rise.</li></ul></Estimate>
        </> : <ScoresOff />}
      </Section>
    </div>
    <div className="split">
      <Section title="Packaging checklist" aside={scoresOn ? <Ring value={checklist.score} label="Checklist score" size={54} /> : <b className="tally">{checklist.items.filter((i) => i.ok).length} of {checklist.items.length}</b>}>
        <form className="row tight" onSubmit={(e) => { e.preventDefault(); setAsked(kw.trim()) }}><input aria-label="Check for a keyword" placeholder="Check for a keyword" value={kw} onChange={(e) => setKw(e.target.value)} /><button className="button">Check</button></form>
        <ChecklistView list={checklist} /></Section>
      <Section title="Tags" aside={v.tags.length > 0 && <Copy text={v.tags.join(', ')} />}>{v.tags.length ? <div className="chips">{v.tags.map((t) => <Link key={t} to={`/keywords?q=${encodeURIComponent(t)}`}>{t}</Link>)}</div> : <Empty>This video has no public tags.</Empty>}
        <h3>Description</h3><p className="prose">{v.description || 'No description.'}</p></Section>
    </div>
  </Page>
}

const RANGES: ['14' | '30' | '90' | '365', string][] = [['14', '2 weeks'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year']]
export function Standouts() {
  const [days, setDays] = useState<(typeof RANGES)[number][0]>('90')
  const [kind, setKind] = useState<'all' | 'long' | 'short'>('all')
  const { data, error, reload } = useApi<ScoredVideo[]>(`/api/standouts?days=${days}`, true)
  const [sort, setSort] = useState<'mark' | 'new' | 'views'>('mark')
  const list = data?.filter((v) => kind === 'all' || v.isShort === (kind === 'short')).sort((a, b) => sort === 'new' ? b.publishedAt.localeCompare(a.publishedAt) : sort === 'views' ? (b.views ?? 0) - (a.views ?? 0) : (b.scores?.multiple ?? 0) - (a.scores?.multiple ?? 0))
  return <Page title="Standouts" lead="Videos from channels you track that got at least twice that channel’s usual views. The idea did the work, not the channel’s size." actions={<Link className="button" to="/channels">Choose channels</Link>}>
    <div className="filters"><Tabs label="Posted within" value={days} options={RANGES} onChange={setDays} /><Tabs label="Kind" value={kind} options={[['all', 'All'], ['long', 'Long'], ['short', 'Shorts']]} onChange={setKind} /><Tabs label="Sort by" value={sort} options={[['mark', 'Most above usual'], ['new', 'Newest'], ['views', 'Most views']]} onChange={setSort} /></div>
    {error ? <Problem error={error} retry={reload} /> : !list ? <Loading /> : <Section>{list.length ? <VideoGrid key={`${days}${kind}${sort}`} videos={list} onPlan={planLike} /> : <Empty action={<Link className="button primary" to="/channels">Track more channels</Link>}>No standouts in this range. Track more channels in your niche, or pick a longer range.</Empty>}
      <Estimate><p>Each video’s views are divided by the middle view count of the same channel’s other recent uploads of the same kind. 2.0x means twice the usual.</p></Estimate></Section>}
  </Page>
}

const REGIONS: [string, string][] = [['US', 'the US'], ['GB', 'the UK'], ['CA', 'Canada'], ['AU', 'Australia'], ['IE', 'Ireland'], ['DE', 'Germany'], ['FR', 'France'], ['ES', 'Spain'], ['NL', 'the Netherlands'], ['BR', 'Brazil'], ['MX', 'Mexico'], ['IN', 'India'], ['PH', 'the Philippines'], ['JP', 'Japan'], ['KR', 'South Korea']]
export function Trending() {
  const [text, setText] = useState('')
  const [topic, setTopic] = useState('')
  const [days, setDays] = useState<'1' | '7' | '30'>('7')
  const [cat, setCat] = useState<'20' | '10' | '1'>('20')
  const [region, setRegion] = useState(() => REGIONS.some(([k]) => k === navigator.language.slice(-2)) ? navigator.language.slice(-2) : 'US')
  const [kind, setKind] = useState<'all' | 'long' | 'short'>('all')
  const { data, error, reload } = useApi<Video[]>(topic ? `/api/trending?topic=${encodeURIComponent(topic)}&days=${days}` : `/api/trending?category=${cat}&region=${region}`, true)
  const list = data?.filter((v) => kind === 'all' || v.isShort === (kind === 'short')) ?? []
  return <Page title="Trending" lead="The most viewed recent videos on any topic, or YouTube’s own popular charts.">
    <form className="row" onSubmit={(e) => { e.preventDefault(); setTopic(text.trim()) }}><input aria-label="Topic" value={text} onChange={(e) => setText(e.target.value)} placeholder="A topic, for example: cozy farm game" /><button className="button primary">Show</button></form>
    <div className="filters">{topic ? <><Tabs label="Posted within" value={days} options={[['1', '24 hours'], ['7', '7 days'], ['30', '30 days']]} onChange={setDays} /><button className="button small" onClick={() => { setTopic(''); setText('') }}>Back to charts</button></> : <Tabs label="Chart" value={cat} options={[['20', 'Gaming'], ['10', 'Music'], ['1', 'Film']]} onChange={setCat} />}{!topic && <label className="pick">Country<select value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS.map(([k, v]) => <option key={k} value={k}>{v.replace(/^the /, '')}</option>)}</select></label>}<Tabs label="Kind" value={kind} options={[['all', 'All'], ['long', 'Long'], ['short', 'Shorts']]} onChange={setKind} /></div>
    {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : <Section title={topic ? `Most viewed on “${topic}”` : `Popular in ${REGIONS.find(([k]) => k === region)![1]}`} aside={topic ? <button className="button small" onClick={() => planVideo(topic, topic.slice(0, 100))}>Plan a video on this</button> : undefined}>{list.length ? <VideoGrid key={`${topic}${days}${cat}${region}${kind}`} videos={list} onPlan={planLike} /> : <Empty>{data.length ? 'None of that kind here. Choose All.' : topic ? 'Nothing posted on that topic in this time. Try a longer range.' : 'YouTube has no chart for this right now. Try another one.'}</Empty>}</Section>}
  </Page>
}

interface TrackedReply { channel: Ch; last30: number; usual: number | null; recent: ScoredVideo[] }
export function Channels() {
  const { data, error, reload } = useApi<TrackedReply[]>('/api/tracked', true)
  const [text, setText] = useState('')
  const [sort, setSort] = useState<'added' | 'subs' | 'busy' | 'usual'>('added')
  const rank = (t: TrackedReply) => (sort === 'subs' ? t.channel.subs : sort === 'busy' ? t.last30 : t.usual) ?? -1
  const sorted = sort === 'added' ? data ?? [] : [...data ?? []].sort((a, b) => rank(b) - rank(a))
  const add = useAction(async () => { await api('/api/tracked', { json: { ref: text } }); setText(''); reload() })
  const drop = useAction(async (id: string) => { await api(`/api/tracked?id=${encodeURIComponent(id)}`, { method: 'DELETE' }); reload() })
  const { status } = useStatus()
  return <Page title="Channels" lead="Track channels like yours. Their best videos feed Standouts, alerts and the coach.">
    <form className="row" onSubmit={(e) => { e.preventDefault(); void add.run() }}><input aria-label="Channel to track" value={text} onChange={(e) => setText(e.target.value)} placeholder="@handle or channel link" /><button className="button primary" disabled={add.busy}>{add.busy ? 'Adding' : 'Track'}</button></form>
    {status.demo && <p className="meta">Sample channels you can add: @sample-kettle, @sample-marlow, @sample-tiny</p>}
    {(add.error ?? drop.error) && <Problem error={(add.error ?? drop.error)!} />}
    {data && data.length > 1 && <div className="filters"><Tabs label="Sort by" value={sort} options={[['added', 'As added'], ['subs', 'Subscribers'], ['busy', 'Most uploads'], ...(status.scores ? [['usual', 'Usual views']] as ['usual', string][] : [])]} onChange={setSort} /></div>}
    {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : data.length === 0 ? <Section><Empty>No channels yet. Add three or more that make videos like yours.</Empty></Section> : <div className="channel-grid">{sorted.map((t) => <Section key={t.channel.id}>
      <div className="channel-head"><img src={t.channel.thumb} alt="" width={44} height={44} /><div><h2><Link to={channelPath(t.channel.id)}>{t.channel.title}</Link></h2><span className="meta">{n(t.channel.subs)} subscribers</span></div><button className="button small" disabled={drop.busy} onClick={() => drop.run(t.channel.id)} aria-label={`Stop tracking ${t.channel.title}`}>Remove</button></div>
      <dl className="stats small"><div><dt>Uploads in 30 days</dt><dd>{t.last30}</dd></div>{t.usual !== null && <div><dt>Usual views (estimate)</dt><dd>{n(t.usual)}</dd></div>}</dl>
      {status.scores ? <MarkChart videos={t.recent} compact /> : <VideoList videos={t.recent} limit={3} channel={false} />}
    </Section>)}</div>}
  </Page>
}

export function Channel({ id }: { id: string }) {
  const { data, error, reload } = useApi<{ channel: Ch; uploads: ScoredVideo[]; tracked: boolean }>(`/api/channel?ref=${encodeURIComponent(id)}`, true)
  const [sort, setSort] = useState<'new' | 'views' | 'mark'>('new')
  const { status } = useStatus()
  const act = useAction(async () => { if (data!.tracked) await api(`/api/tracked?id=${encodeURIComponent(data!.channel.id)}`, { method: 'DELETE' }); else await api('/api/tracked', { json: { ref: data!.channel.id } }); reload() })
  if (error) return <Page title="Channel"><Problem error={error} retry={reload} /></Page>
  if (!data) return <Page title="Channel"><Loading /></Page>
  const c = data.channel
  const list = [...data.uploads].sort((a, b) => sort === 'new' ? b.publishedAt.localeCompare(a.publishedAt) : sort === 'views' ? (b.views ?? 0) - (a.views ?? 0) : (b.scores?.multiple ?? 0) - (a.scores?.multiple ?? 0))
  return <Page title={c.title} lead={`${c.handle}, on YouTube since ${new Date(c.createdAt).getFullYear()}`} actions={<><YouTubeLink path={`channel/${c.id}`} id={c.id}>Open channel</YouTubeLink><button className="button primary" disabled={act.busy} onClick={() => act.run()}>{data.tracked ? 'Stop tracking' : 'Track'}</button></>}>
    {act.error && <Problem error={act.error} />}
    <Section title={isSample(c.id) ? 'Sample numbers' : 'From YouTube'}><dl className="stats"><div><dt>Subscribers</dt><dd>{n(c.subs)}</dd></div><div><dt>Total views</dt><dd>{n(c.views)}</dd></div><div><dt>Videos</dt><dd>{n(c.videoCount)}</dd></div></dl></Section>
    {status.scores && <Section title="Against the usual"><MarkChart videos={data.uploads} /><Estimate><p>The line is the middle view count of this channel’s recent uploads, with Shorts and long videos kept apart. Heights use a log scale.</p></Estimate></Section>}
    <Section title="Recent uploads" aside={<Tabs label="Sort by" value={sort} options={[['new', 'Newest'], ['views', 'Views'], ...(status.scores ? [['mark', 'Above usual']] as ['mark', string][] : [])]} onChange={setSort} />}>{list.length ? <VideoList videos={list} channel={false} /> : <Empty>No public videos.</Empty>}</Section>
    {isSample(c.id) && <p className="meta">This is a made-up channel.</p>}
  </Page>
}
