import { useEffect, useRef, useState } from 'react'
import { checklist, nextSlot } from '../../../shared/metrics.ts'
import type { BestTime } from '../../../shared/types.ts'
import { clearDraft, setDraft, splitTags, useDraft } from '../draft.ts'
import { bytes, times, useApi, useUrl } from '../lib.ts'
import { AccountBox, Progress, Ready, Recent, usePosting, VideoBox, when as at } from '../posting.tsx'
import { ChecklistView, Copy, Link, Page, Problem, Ring, Section, useStatus } from '../ui.tsx'

const CATEGORIES: [string, string][] = [['20', 'Gaming'], ['27', 'Education'], ['28', 'Science and technology'], ['24', 'Entertainment'], ['22', 'People and blogs'], ['26', 'How-to and style'], ['23', 'Comedy'], ['1', 'Film and animation'], ['10', 'Music'], ['17', 'Sports'], ['19', 'Travel'], ['15', 'Pets and animals'], ['2', 'Cars'], ['25', 'News and politics']]
type When = 'private' | 'unlisted' | 'public' | 'schedule'
type YesNo = '' | 'yes' | 'no'

export function UploadPage() {
  const { status } = useStatus()
  const d = useDraft()
  const p = usePosting('youtube')
  const [category, setCategory] = useState(() => localStorage.getItem('category') ?? '20')
  const [who, setWho] = useState<When>('private')
  const [time, setTime] = useState('')
  const [kids, setKids] = useState<YesNo>('')
  const [short, setShort] = useState<YesNo>('')
  const [notify, setNotify] = useState(true)
  const [asking, setAsking] = useState(false)
  const timing = useApi<{ timing: BestTime }>(status.scores ? `/api/timing?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}` : null)
  const slot = timing.data?.timing.best[0]
  const wantBest = useUrl().searchParams.get('at') === 'best'
  // The date box wants local time without a zone.
  const useBest = () => { if (!slot) return; const t = nextSlot(slot); setWho('schedule'); setTime(new Date(t.getTime() - t.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)) }
  useEffect(() => { if (wantBest) useBest() }, [wantBest, slot])

  const tags = splitTags(d.tags)
  const ready = checklist({ title: d.title, description: d.description, tags, keyword: d.keyword })
  const local = time ? new Date(time) : null
  const missing = [
    ...p.missing, !d.title.trim() && 'add a title', /[<>]/.test(d.title + d.description) && 'remove < and > from the title and description',
    new Blob([d.description]).size > 5000 && 'shorten the description to 5,000 characters', !short && 'say if it is a Short', !kids && 'say if it is made for kids',
    who === 'schedule' && !(local && local.getTime() > Date.now() + 5 * 60_000) && 'pick a time at least 5 minutes from now',
  ].filter(Boolean)
  const privacy = who === 'schedule' ? 'public' : who
  const post = () => {
    setAsking(false)
    void p.send.run({ text: d.description, ...(who === 'schedule' ? { at: local!.toISOString() } : {}), youtube: { title: d.title.trim(), categoryId: category, privacy, madeForKids: kids === 'yes', short: short === 'yes', notify } })
  }
  const sent = p.live && !p.uploading

  return <Page title="Upload" lead={p.to ? `Posts to ${p.to.name} on YouTube, through Buffer.` : 'Post videos to your YouTube channel from here.'}>
    {!p.configured || !p.accounts.data?.length ? <Section title="Connect posting first"><Ready p={p}>{null}</Ready></Section> : <>
      {p.live && <Section title={d.title || p.live.fileName}><Progress p={p} />{sent && <><p>Once it is on YouTube, add tags, a thumbnail, and the AI or paid promotion label in YouTube Studio if it needs them.</p><div className="actions"><a className="button" href="https://studio.youtube.com/" target="_blank" rel="noreferrer">Open YouTube Studio</a>{tags.length > 0 && <span>Your tags <Copy text={tags.join(', ')} /></span>}<button className="button" onClick={() => { clearDraft(); setKids(''); setShort(''); location.reload() }}>Post another</button></div></>}</Section>}
      {p.send.error && <Problem error={p.send.error} />}
      {!p.send.busy && !sent && <div className="split wide-left">
        <Section title="Details"><div className="form">
          <VideoBox p={p} onFile={(f) => { if (!d.title) setDraft({ title: f.name.replace(/\.[^.]+$/, '').slice(0, 100) }) }} /><AccountBox p={p} />
          <label>Title <small>{[...d.title].length} of 100</small><input value={d.title} maxLength={100} onChange={(e) => setDraft({ title: e.target.value })} /></label>
          <label>Description<textarea rows={7} value={d.description} onChange={(e) => setDraft({ description: e.target.value })} /></label>
          <label>Category<select value={category} onChange={(e) => { setCategory(e.target.value); try { localStorage.setItem('category', e.target.value) } catch { /* not kept */ } }}>{CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <fieldset><legend>Is it a Short? <small>upright or square, 3 minutes or less</small></legend><div className="radios inline"><label><input type="radio" name="short" checked={short === 'yes'} onChange={() => setShort('yes')} />Yes</label><label><input type="radio" name="short" checked={short === 'no'} onChange={() => setShort('no')} />No</label></div></fieldset>
          <fieldset><legend>Who can see it</legend><div className="radios">{([['private', 'Private', 'Only you'], ['unlisted', 'Unlisted', 'Anyone with the link'], ['schedule', 'Scheduled', 'Public at a set time'], ['public', 'Public', 'Everyone, right away']] as const).map(([k, t, s]) => <label key={k}><input type="radio" name="when" checked={who === k} onChange={() => setWho(k)} /><span>{t}<small>{s}</small></span></label>)}</div>
            {who === 'schedule' && <label>Goes public<input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} /></label>}
            {slot && <p className="best-time"><button type="button" className="button small" onClick={useBest}>Use my best time</button> <span className="meta">{nextSlot(slot).toLocaleString('en-US', { weekday: 'long', hour: 'numeric' })}. Videos posted around then did {times(slot.index!)} your usual.</span></p>}</fieldset>
          <fieldset><legend>Is it made for kids? <small>YouTube legally needs your answer</small></legend><div className="radios inline"><label><input type="radio" name="kids" checked={kids === 'yes'} onChange={() => setKids('yes')} />Yes</label><label><input type="radio" name="kids" checked={kids === 'no'} onChange={() => setKids('no')} />No</label></div></fieldset>
          <label className="check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />Tell subscribers when it goes public</label>
          <p className="meta">Buffer cannot add tags, a thumbnail or paid promotion, and Swellmark does not add the AI label. Add those in YouTube Studio after posting.</p>
          <button className="button primary big" disabled={missing.length > 0} onClick={() => setAsking(true)}>Review and post</button>{missing.length > 0 && <p className="meta">Still to do: {missing.join(', ')}.</p>}
        </div></Section>
        <div>
          <Section title="Before you post" aside={<Ring value={ready.score} label="Checklist score" size={54} />}><ChecklistView list={ready} /><Link className="button small" to="/workshop">Improve it in Workshop</Link></Section>
          <Recent p={p} />
        </div>
      </div>}
    </>}
    {asking && p.file && p.to && <Confirm onClose={() => setAsking(false)}><h2>Post this video on YouTube?</h2><dl className="review"><div><dt>Title</dt><dd>{d.title}</dd></div><div><dt>File</dt><dd>{p.file.name}, {bytes(p.file.size)}</dd></div><div><dt>Channel</dt><dd>{p.to.name}</dd></div><div><dt>Type</dt><dd>{short === 'yes' ? 'Short' : 'Regular video'}</dd></div><div><dt>Visibility</dt><dd>{who === 'schedule' ? `public on ${at(local!.toISOString())}` : who}. You can change it later in YouTube Studio.</dd></div><div><dt>Made for kids</dt><dd>{kids}</dd></div><div><dt>AI label</dt><dd>Not added. Add it in YouTube Studio if it needs one.</dd></div></dl>
      <div className="actions"><button className="button primary" onClick={post}>{who === 'public' ? 'Post publicly now' : who === 'schedule' ? 'Schedule it' : 'Post'}</button><button className="button" onClick={() => setAsking(false)}>Go back</button></div></Confirm>}
  </Page>
}
export function Confirm({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal() }, [])
  return <dialog ref={ref} className="confirm" onCancel={(e) => { e.preventDefault(); onClose() }}><div>{children}</div></dialog>
}
