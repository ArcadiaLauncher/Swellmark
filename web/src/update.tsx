import { useEffect } from 'react'
import type { Update } from '../../shared/types.ts'
import { api, useAction, useApi } from './lib.ts'
import { Problem, Section } from './ui.tsx'

function useUpdate(on: boolean) {
  const { data, reload } = useApi<Update>(on ? '/api/desktop/update' : null)
  const busy = data?.state === 'checking' || data?.state === 'downloading'
  useEffect(() => { if (!on) return; const t = setInterval(reload, busy ? 1500 : 30_000); return () => clearInterval(t) }, [on, busy, reload])
  return { u: data, reload }
}
const Restart = () => {
  const go = useAction(async () => { await api('/api/desktop/restart', { method: 'POST' }) })
  return <button className="button small" onClick={() => go.run()}>Restart to update</button>
}
export function UpdateBar() {
  const { u } = useUpdate(true)
  if (u?.state !== 'ready') return null
  return <div className="update-bar" role="status"><span>Swellmark {u.next} is ready. It also installs by itself when you close the app.</span><Restart /></div>
}
export function Updates() {
  const { u, reload } = useUpdate(true)
  const check = useAction(async () => { await api('/api/desktop/update', { method: 'POST' }); reload() })
  if (!u) return null
  const text = { off: 'Updates work in the installed app only.', checking: 'Checking…', current: 'You have the newest version.', downloading: `Downloading ${u.next}, ${u.percent}%.`, ready: `Version ${u.next} is ready to install.`, failed: 'The last check did not work. Swellmark tries again every hour.' }[u.state]
  return <Section title="Updates" aside={<span className="meta">Version {u.version}</span>}>
    <p role="status">{text}</p>
    <p className="meta">Swellmark checks GitHub when it opens and every hour. <a href="https://github.com/ArcadiaLauncher/Swellmark/releases" target="_blank" rel="noreferrer">See what changed</a></p>
    {u.state === 'ready' ? <Restart /> : u.state !== 'off' && <button className="button" disabled={u.state === 'checking' || u.state === 'downloading'} onClick={() => check.run()}>Check now</button>}
    {check.error && <Problem error={check.error} />}
  </Section>
}
