import { useEffect, useRef, useState } from 'react'
import { spokenWords } from '../../../shared/metrics.ts'
import type { Voiceover, VoiceState } from '../../../shared/types.ts'
import { useDraft } from '../draft.ts'
import { ago, api, ApiError, bytes, clock, useAction, useApi } from '../lib.ts'
import { Empty, Loading, Page, Problem, Section, useStatus } from '../ui.tsx'
import { Confirm } from './upload.tsx'

const fileUrl = (name: string) => `/api/voice/file?name=${encodeURIComponent(name)}`
let kept = { text: '', voice: '' } // survives moving between pages

export function VoicePage() {
  const { status } = useStatus()
  const d = useDraft()
  const v = useApi<VoiceState>('/api/voice')
  const [text, setText] = useState(kept.text)
  const [voice, setVoice] = useState(kept.voice)
  const [playing, setPlaying] = useState<{ name: string; url: string } | null>(null)
  const [removing, setRemoving] = useState('')
  const [note, setNote] = useState('')
  const gone = useRef(false)
  useEffect(() => { gone.current = false; return () => { gone.current = true } }, [])
  useEffect(() => { kept = { text, voice } }, [text, voice])
  useEffect(() => () => { if (playing) URL.revokeObjectURL(playing.url) }, [playing])
  const s = v.data
  const chosen = s?.voices.find((x) => x.id === voice) ?? s?.voices.find((x) => !x.needsPack) ?? s?.voices.find((x) => x.name === 'Adam') ?? s?.voices[0]
  const { reload } = v
  useEffect(() => { if (s?.pack !== 'downloading') return; const t = setInterval(reload, 4000); return () => clearInterval(t) }, [s?.pack, reload])

  const play = useAction(async (name: string) => {
    const res = await fetch(fileUrl(name))
    if (!res.ok) throw new ApiError('no_file', 'That voiceover could not be opened. It may have been moved.')
    setPlaying({ name, url: URL.createObjectURL(await res.blob()) })
  })
  const make = useAction(async () => {
    setNote('')
    const { id } = await api<{ id: string }>('/api/voice', { json: { text, voice: chosen!.id } })
    for (;;) {
      const r = await api<{ done: boolean; file: string | null }>(`/api/voice/jobs/${id}`)
      if (gone.current) return
      if (r.done) { setNote('Your voiceover is ready.'); reload(); await play.run(r.file!); return }
      await new Promise((ok) => setTimeout(ok, 1500))
    }
  })
  const pack = useAction(async () => { await api('/api/voice/pack', { method: 'POST' }); reload() })
  const remove = useAction(async (name: string) => { await api(fileUrl(name), { method: 'DELETE' }); if (playing?.name === name) setPlaying(null); setRemoving(''); reload() })
  const folder = useAction(async () => { await api('/api/desktop/voiceovers', { method: 'POST' }) })
  const count = text.trim() ? text.trim().split(/\s+/).length : 0
  const needsPack = Boolean(chosen?.needsPack && s?.pack !== 'ready')

  return <Page title="Voiceover" lead="Turn a script into speech with Voicebox, a free app that runs on this computer.">
    {v.error ? <Problem error={v.error} retry={reload} /> : !s ? <Loading /> : <div className="split wide-left">
      <Section title="Script">
        {!s.open && <div className="notice" role="status"><div><p>Voicebox is closed. Open it, wait until it has loaded, then check again.</p><button className="button" onClick={reload}>Check again</button></div></div>}
        <div className="form">
          <label>What the voice says <small>{count} words, about {clock(count / 2.5)}</small><textarea rows={10} value={text} maxLength={20000} onChange={(e) => setText(e.target.value)} placeholder="In this Roblox game, you steal treasure from a kraken." /></label>
          {d.script && <button className="button small" onClick={() => setText(spokenWords(d.script))}>Use my Workshop script</button>}
          {s.open && <label>Voice<select value={chosen?.id ?? ''} onChange={(e) => setVoice(e.target.value)}>{s.voices.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.about}</option>)}</select></label>}
          {s.open && needsPack && <div className="notice"><div><p>{s.pack === 'downloading' ? 'Voicebox is downloading the ready-made voices. This can take a few minutes.' : 'The ready-made voices need one download inside Voicebox, a few hundred MB.'}</p>{s.pack === 'missing' && <button className="button" disabled={pack.busy} onClick={() => pack.run()}>Download voices</button>}</div></div>}
          <button className="button primary big" disabled={!s.open || !count || !chosen || needsPack || make.busy} onClick={() => make.run()}>{make.busy ? 'Voicebox is working' : 'Make voiceover'}</button>
          {note && <p role="status">{note}</p>}
          {(make.error ?? pack.error) && <Problem error={(make.error ?? pack.error)!} />}
        </div>
      </Section>
      <Section title="Your voiceovers" aside={status.desktop && <button className="button small" onClick={() => folder.run()}>Open folder</button>}>
        {(play.error ?? folder.error) && <Problem error={(play.error ?? folder.error)!} />}
        {s.files.length ? <ul className="terms saved">{s.files.map((f: Voiceover) => <li key={f.name}><div><strong>{f.name}</strong><span className="meta">{bytes(f.size)}, {ago(f.at)}</span>{playing?.name === f.name && <audio controls autoPlay src={playing.url} />}</div>
          <div className="actions">{playing?.name !== f.name && <button className="button small" onClick={() => play.run(f.name)}>Play</button>}<a className="button small" href={fileUrl(f.name)} download={f.name}>Save as</a><button className="button small" aria-label={`Delete ${f.name}`} onClick={() => setRemoving(f.name)}>Delete</button></div></li>)}</ul> : <Empty>Nothing yet. Finished voiceovers show up here as WAV files.</Empty>}
        <p className="meta">Saved in <code>{s.folder}</code></p>
      </Section>
    </div>}
    {removing && <Confirm onClose={() => setRemoving('')}><h2>Delete this voiceover?</h2><p>{removing} is removed from this computer for good.</p>{remove.error && <Problem error={remove.error} />}<div className="actions"><button className="button danger" disabled={remove.busy} onClick={() => remove.run(removing)}>Delete</button><button className="button" onClick={() => setRemoving('')}>Keep it</button></div></Confirm>}
  </Page>
}
