import { ArrowUpRight, Check, CircleDashed } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api, ApiError, full, go, useAction, useApi, useUrl } from '../lib.ts'
import { complete, findKeys, type Wanted } from '../../../shared/keys.ts'
import type { Catch, QwenState, Status } from '../../../shared/types.ts'
import { getTheme, setTheme, type Theme } from '../theme.ts'
import { Confirm, Copy, Link, Page, Problem, Section, Tabs, useStatus } from '../ui.tsx'
import { Updates } from '../update.tsx'

const State = ({ on, yes, no }: { on: boolean; yes: string; no: string }) => <span className={`state ${on ? 'on' : ''}`}>{on ? <Check aria-hidden /> : <CircleDashed aria-hidden />}{on ? yes : no}</span>
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>

type Name = keyof Status['savedKeys']
type Values = Partial<Record<Name | 'CLAUDE_MONTHLY_LIMIT_USD' | 'SCORES_IN_LIVE_MODE' | 'WORKSHOP_AI', string>>
type Save = (v: Values) => Promise<void>

function KeyForm({ fields, typed, type, save, savedKeys }: { fields: [Name, string][]; typed: Values; type: (k: Name, v: string) => void; save: Save; savedKeys: Status['savedKeys'] }) {
  const send = useAction(save)
  const has = fields.some(([k]) => savedKeys[k])
  const filled = Object.fromEntries(Object.entries(typed).filter(([, v]) => v?.trim())) as Values
  const submit = (e: FormEvent) => { e.preventDefault(); void send.run(filled) }
  return <form className="form keys" onSubmit={submit}>
    {fields.map(([k, label]) => <label key={k}>{label}<input type={k === 'GOOGLE_CLIENT_ID' || k === 'TIKTOK_CLIENT_KEY' ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder={savedKeys[k] ? 'Saved. Paste a new one to replace it.' : 'Paste it here'} value={typed[k] ?? ''} onChange={(e) => type(k, e.target.value)} /></label>)}
    <div className="actions"><button className="button primary" disabled={send.busy || !fields.some(([k]) => filled[k])}>{send.busy ? 'Checking…' : 'Save'}</button>
      {has && <button type="button" className="button" disabled={send.busy} onClick={() => send.run(Object.fromEntries(fields.map(([k]) => [k, ''])))}>Remove</button>}</div>
    {send.error && <p className="field-error" role="alert">{send.error.message}</p>}
  </form>
}
function Limit({ now, save }: { now: number; save: Save }) {
  const [v, set] = useState(String(now))
  const send = useAction(save)
  return <form className="form keys" onSubmit={(e) => { e.preventDefault(); void send.run({ CLAUDE_MONTHLY_LIMIT_USD: v }) }}>
    <label>Monthly limit in US dollars<input type="number" min="0" max="99999" step="0.01" required value={v} onChange={(e) => set(e.target.value)} /></label>
    <button className="button" disabled={send.busy || v === String(now)}>Save limit</button>
    {send.error && <p className="field-error" role="alert">{send.error.message}</p>}
  </form>
}
/** Who writes, coaches and reviews thumbnails: Qwen on this computer, or Claude over the internet. */
function Writer({ now, save }: { now: Status['ai']; save: Save }) {
  const { data, error, reload } = useApi<QwenState>('/api/qwen')
  const send = useAction(save)
  const [pick, set] = useState(now)
  return <>
    <Tabs label="Who answers" value={pick} options={[['qwen', 'Qwen'], ['claude', 'Claude']]} onChange={set} />
    <p>{pick === 'qwen' ? 'Qwen runs on this computer through Ollama. It is free and nothing is sent to the internet.' : 'Claude needs a Claude key, costs money per answer and counts toward your monthly limit.'}</p>
    {pick === 'qwen' && data && <p role="status">{{ ready: data.eyes ? `Ready. ${data.model} writes, and ${data.eyes} looks at thumbnails.` : `Ready. ${data.model} writes. To review thumbnails too, run "ollama pull qwen3-vl:8b" once in PowerShell, about 6 GB.`, closed: 'Ollama is installed. Swellmark starts it when you need it.', no_model: 'Ollama is open but has no Qwen model.', missing: 'Ollama is not installed.' }[data.state]}</p>}
    {pick === 'qwen' && (data?.state === 'missing' || data?.state === 'no_model') && <><ol className="steps">{data.state === 'missing' && <li>Install <Out href="https://ollama.com/download">Ollama</Out> and open it.</li>}<li>In PowerShell, run <code>ollama pull qwen3:14b</code> <Copy text="ollama pull qwen3:14b" /> once. It is about 9 GB. With less than 12 GB of graphics memory, use <code>qwen3:8b</code>.</li></ol><button className="button small" onClick={reload}>Check again</button></>}
    {error && <Problem error={error} />}
    {pick !== now && <button className="button primary" disabled={send.busy} onClick={() => send.run({ WORKSHOP_AI: pick })}>Use {pick === 'qwen' ? 'Qwen' : 'Claude'}</button>}
    {send.error && <p className="field-error" role="alert">{send.error.message}</p>}
  </>
}
function Scores({ on, demo, save }: { on: boolean; demo: boolean; save: Save }) {
  const [sure, setSure] = useState(false)
  const send = useAction(save)
  if (demo) return <p className="meta">You can switch this on after adding a YouTube key.</p>
  return <div className="form">
    {on ? <button className="button" disabled={send.busy} onClick={() => send.run({ SCORES_IN_LIVE_MODE: 'off' })}>Switch scores off</button> : <>
      <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />Google has approved my app for this</label>
      <button className="button" disabled={!sure || send.busy} onClick={() => send.run({ SCORES_IN_LIVE_MODE: 'on' })}>Switch scores on</button></>}
    {send.error && <p className="field-error" role="alert">{send.error.message}</p>}
  </div>
}

/** Opens the page where a key is made, then waits for the desktop app to notice the copied or downloaded key. */
function GetKey({ want, href, label, waiting, desktop, primary = false, onSaved }: { want: Wanted; href: string; label: string; waiting: string; desktop: boolean; primary?: boolean; onSaved: () => void }) {
  const [now, set] = useState<Catch | null>(null)
  const start = useAction(async () => { await api(`/api/desktop/catch/${want}`, { method: 'POST' }); set({ state: 'waiting', want, message: null }) })
  const live = now?.state === 'waiting' || now?.state === 'checking'
  const done = useRef(onSaved)
  done.current = onSaved
  useEffect(() => {
    if (!live) return
    const t = setInterval(() => api<Catch>('/api/desktop/catch').then((c) => { set(c.want === want ? c : null); if (c.want === want && c.state === 'saved') done.current() }, () => {}), 1000)
    return () => clearInterval(t)
  }, [live, want])
  // Leaving Settings ends the wait.
  useEffect(() => () => { if (desktop) void api('/api/desktop/catch/stop', { method: 'POST' }).catch(() => {}) }, [desktop])
  return <div className="get-key">
    <a className={`button ${primary ? 'primary' : ''}`} href={href} target="_blank" rel="noreferrer" onClick={() => { if (desktop) void start.run() }}>{label} <ArrowUpRight aria-hidden /></a>
    {live && <div className="notice" role="status"><div><p><b>{now.state === 'checking' ? 'Found it. Checking…' : waiting}</b></p><p>{now.message ?? 'For the next 15 minutes Swellmark looks at what you copy and at new Google key files in Downloads, only to find this key.'}</p><button className="button small" onClick={() => { set(null); void api('/api/desktop/catch/stop', { method: 'POST' }).catch(() => {}) }}>Stop waiting</button></div></div>}
    {now?.state === 'failed' && <p className="field-error" role="alert">{now.message}</p>}
    {start.error && <p className="field-error" role="alert">{start.error.message}</p>}
  </div>
}
/** The file Google offers after making a client. Read here, then only the ID and secret are saved. */
function KeyFile({ save }: { save: Save }) {
  const send = useAction(async (f: File) => {
    const k = findKeys('google', await f.slice(0, 20_000).text())
    if (!complete('google', k)) throw new ApiError('bad_file', 'That file has no Google client in it. Choose the one named client_secret….json.')
    await save(k)
  })
  return <div className="form keys"><label>Google’s file, client_secret….json<input type="file" accept=".json,application/json" disabled={send.busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send.run(f) }} /></label>
    {send.busy && <p role="status">Checking…</p>}{send.error && <p className="field-error" role="alert">{send.error.message}</p>}</div>
}

export function Settings() {
  const { status: s, reload } = useStatus()
  const url = useUrl()
  const [theme, pick] = useState<Theme>(getTheme)
  const [wiping, setWiping] = useState(false)
  const off = useAction(async () => { await api('/api/google/disconnect', { method: 'POST' }); reload() })
  const offTikTok = useAction(async () => { await api('/api/tiktok/disconnect', { method: 'POST' }); reload() })
  const wipe = useAction(async () => { await api('/api/wipe', { method: 'POST' }); for (const k of ['draft', 'coach', 'category']) localStorage.removeItem(k); setWiping(false); location.href = '/' })
  const videos = useAction(async () => { await api('/api/desktop/videos', { method: 'POST' }) })
  const restart = useAction(async () => { await api('/api/desktop/restart', { method: 'POST' }) })
  useEffect(() => { if (url.hash) document.querySelector(url.hash)?.scrollIntoView() }, [url.hash])
  const problem = url.searchParams.get('google_error') ?? url.searchParams.get('tiktok_error')
  // One shared set of boxes: saving restarts the app, so a key pasted further down must be saved too.
  const [typed, setTyped] = useState<Values>({})
  const [saved, setSaved] = useState(false)
  const save = async (values: Values) => {
    await api('/api/keys', { json: values })
    await afterSave()
  }
  const afterSave = async () => { setTyped({}); setSaved(true); if (s.desktop) await restart.run() }
  const check = useAction(async () => { await api('/api/google/check', { method: 'POST' }); go('/settings', true); reload() })
  const signedIn = s.google.connected && !s.demo
  const ready = s.google.configured && !s.demo
  const project = s.google.project ? `?project=${s.google.project}` : ''
  const boxes = { typed, type: (k: Name, v: string) => setTyped((t) => ({ ...t, [k]: v })), save, savedKeys: s.savedKeys }
  return <Page title="Settings" lead="Connect YouTube in three steps. Keys stay on this computer and are never shown again.">
    {saved && <div className="notice" role="status"><div><p>{s.desktop ? 'Saved. Swellmark is restarting to use it.' : 'Saved. Stop Swellmark and start it again to use it.'}</p>{s.desktop && <button className="button" onClick={() => restart.run()}>Restart now</button>}</div></div>}
    {restart.error && <Problem error={restart.error} />}
    {!s.listening && <div className="notice bad" role="alert"><p>Another program is using port {s.port}, so signing in to Google or TikTok and the browser extension cannot reach Swellmark. Close any other copy of Swellmark, then restart this one.</p></div>}
    {problem && <div className="notice bad" role="alert"><p>{problem}</p></div>}
    <nav className="chips jump" aria-label="Settings sections">{[['youtube', 'YouTube'], ['ai', 'Writing and coaching'], ['buffer', 'Posting to TikTok'], ['tiktok', 'TikTok numbers'], ['claude', 'Claude'], ['scores', 'Scores'], ['look', 'Look'], ['data', 'Your data']].map(([k, t]) => <button key={k} onClick={() => document.getElementById(k)?.scrollIntoView({ block: 'start' })}>{t}</button>)}</nav>
    <Section id="youtube" title="YouTube" aside={<State on={signedIn || (s.youtubeKey && !s.demo)} yes={signedIn ? s.google.channelTitle ?? 'Signed in' : 'Key works, not signed in'} no={ready ? 'Not signed in yet' : 'Using sample data'} />}>
      <p>This is free and needs no payment card. Use the Google account that owns your channel for every step.</p>
      <ol className="setup">
        <li className={ready ? 'done' : ''}><h3>Make your Google key {ready && <State on yes="Done" no="" />}</h3>
          {!ready && <><p>Pick the Google account that owns your channel. Then on Google’s page: choose <b>Desktop app</b>, tick the terms, press <b>Continue</b>, then press <b>Download JSON</b>.{s.desktop && ' Swellmark finds the file by itself and restarts.'}</p>
            <GetKey want="google" primary desktop={s.desktop} href={`https://accounts.google.com/AccountChooser?continue=${encodeURIComponent('https://console.cloud.google.com/auth/overview/personal?apis=youtube,youtubeanalytics&clientType=desktop')}`} label="Open Google’s page" waiting="Waiting for Google’s file…" onSaved={afterSave} /></>}
          <details className="more-ways" open={!ready && !s.desktop}><summary>{ready ? 'Change or remove it' : 'Add the file or keys yourself'}</summary><div>
            <KeyFile save={save} />
            <KeyForm {...boxes} fields={[['GOOGLE_CLIENT_ID', 'Client ID'], ['GOOGLE_CLIENT_SECRET', 'Client secret']]} />
            <p className="meta">Made a “Web application” client instead? Give it this redirect address:</p><p><code>http://localhost:{s.port}/auth/callback</code> <Copy text={`http://localhost:${s.port}/auth/callback`} /></p></div></details></li>
        <li><h3>Switch on YouTube</h3>
          {ready ? <><p>Open both and press <b>Enable</b> on each. If you see <b>Manage</b> instead, it is already on.</p>
            <div className="actions"><a className="button" href={`https://console.cloud.google.com/apis/library/youtube.googleapis.com${project}`} target="_blank" rel="noreferrer">YouTube Data API <ArrowUpRight aria-hidden /></a><a className="button" href={`https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com${project}`} target="_blank" rel="noreferrer">YouTube Analytics API <ArrowUpRight aria-hidden /></a></div></> : <p className="meta">Two buttons appear here after step 1.</p>}</li>
        <li className={signedIn && s.google.channelTitle ? 'done' : ''}><h3>Sign in {signedIn && s.google.channelTitle && <State on yes="Done" no="" />}</h3>
          {!ready ? <p className="meta">After steps 1 and 2.</p> : signedIn ? <div className="actions">{!s.google.channelTitle && <button className="button primary" disabled={check.busy} onClick={() => check.run()}>{check.busy ? 'Checking…' : 'Check again'}</button>}<button className="button" disabled={off.busy} onClick={() => off.run()}>Disconnect</button><a className="button" href="/auth/google">Sign in again</a><Link className="button" to="/upload">Post to YouTube</Link></div>
            : <><p>Pick the same Google account you used in step 1, and tick every box so your statistics and posting work.</p><a className="button primary" href="/auth/google">Sign in with Google</a>
              <details className="more-ways"><summary>Google says “restricted to personal use only”</summary><div><p>You signed in with a different account from the one that made the key in step 1. Press <b>Sign in with Google</b> again and pick that account.</p><p>If your channel is on the other account, open <b>Change or remove it</b> in step 1, press <b>Remove</b>, and do step 1 again with the account that owns the channel.</p></div></details></>}
          {check.error && <p className="field-error" role="alert">{check.error.message}</p>}{off.error && <Problem error={off.error} />}</li>
      </ol>
      <details className="more-ways"><summary>Use a YouTube API key too (optional)</summary><div><p>You only need this to look up videos and channels without signing in.</p>
        <GetKey want="youtube" desktop={s.desktop} href={`https://console.cloud.google.com/apis/credentials${project}`} label="Open Google’s credentials page" waiting="Waiting for you to copy the key…" onSaved={afterSave} />
        <p>Press <b>Create credentials</b>, then <b>API key</b>. Restrict it to <b>YouTube Data API v3</b> and copy it.</p>
        <KeyForm {...boxes} fields={[['YOUTUBE_API_KEY', 'YouTube API key']]} /></div></details>
      <table className="usage"><thead><tr><th>Used today</th><th>Swellmark’s count</th></tr></thead><tbody>{([['Searches', s.quota.search], ['Other lookups', s.quota.general], ['Video uploads', s.quota.upload]] as const).map(([k, u]) => <tr key={k}><td>{k}</td><td>{full(u.used)} of {full(u.limit)}</td></tr>)}</tbody></table><p className="meta">Google resets these at midnight Pacific time.</p>
    </Section>
    <Section id="ai" title="Writing and coaching" aside={<span className="meta">{s.ai === 'qwen' ? 'Uses Qwen' : 'Uses Claude'}</span>}><p>Who answers in the Workshop and the Coach, writes TikTok captions and reviews thumbnails.</p><Writer now={s.ai} save={save} /></Section>
    <Section id="buffer" title="Posting to TikTok" aside={<State on={s.buffer.configured} yes="Buffer key saved" no="Not set up" />}>
      <p>TikToks go live on your profile by themselves, never to your TikTok inbox or drafts. They go through Buffer, because TikTok keeps posts from personal apps private and has approved Buffer. It is free for up to 3 accounts, with 15 TikToks a day and up to 10 waiting for a set time. YouTube videos do not use Buffer.</p>
      {s.buffer.configured && <div className="actions"><Link className="button" to="/tiktok/post">Post to TikTok</Link></div>}
      <details className="more-ways" open={!s.buffer.configured}><summary>{s.buffer.configured ? 'Change or remove the key' : 'Set it up'}</summary><div>
      <ol className="steps"><li>Make a free account at <Out href="https://buffer.com">Buffer</Out> and connect your TikTok there.</li><li>Open <Out href="https://publish.buffer.com/settings/api">Buffer’s API page</Out> and create a key. If it asks what the key may do, allow reading your account, and reading and writing <b>posts</b> and <b>assets</b>.</li><li>Copy the key, paste it below and press Save.</li></ol>
      <KeyForm {...boxes} fields={[['BUFFER_API_KEY', 'Buffer key']]} /></div></details>
    </Section>
    <Section id="tiktok" title="Your TikTok numbers" aside={<State on={s.tiktok.connected} yes={s.tiktok.name ?? 'Connected'} no="Not connected" />}>
      <p>Shows your followers and your videos’ numbers in Overview, Audit, Best time and Coach. Searching, saving videos and posting work without it.</p>
      {s.tiktok.connected && !s.tiktok.stats && <p className="notice slim">You are signed in, but TikTok does not share your numbers yet. Do step 4 below on the TikTok developer site, then press “Sign in again”.</p>}
      {s.tiktok.configured && <div className="actions"><a className={`button ${s.tiktok.stats ? '' : 'primary'}`} href="/auth/tiktok">{s.tiktok.connected ? 'Sign in again' : 'Sign in with TikTok'}</a>{s.tiktok.connected && <button className="button" disabled={offTikTok.busy} onClick={() => offTikTok.run()}>Disconnect</button>}</div>}{offTikTok.error && <Problem error={offTikTok.error} />}
      <details className="more-ways" open={!s.tiktok.stats}><summary>{s.tiktok.stats ? 'Change or remove the keys' : 'Set it up'}</summary><div>
      <ol className="steps"><li>Open <Out href="https://developers.tiktok.com/apps/">TikTok for Developers</Out>, sign in and create an app.</li><li>In the app, create a <b>Sandbox</b>. In its settings, add your own TikTok account as a target user.</li><li>Add the product <b>Login Kit</b>, choose <b>Desktop</b>, and paste this redirect address: <code>http://127.0.0.1:{s.port}/auth/tiktok/callback</code> <Copy text={`http://127.0.0.1:${s.port}/auth/tiktok/callback`} /></li><li>In the Sandbox, open <b>Scopes</b> and add <b>user.info.stats</b> and <b>video.list</b>.</li><li>If TikTok’s page shows an <b>Apply changes</b> button, press it.</li><li>Copy the Sandbox’s client key and client secret into the boxes below, press Save, then sign in.</li></ol>
      <KeyForm {...boxes} fields={[['TIKTOK_CLIENT_KEY', 'Client key'], ['TIKTOK_CLIENT_SECRET', 'Client secret']]} /></div></details>
    </Section>
    <Section id="claude" title="Claude" aside={<State on={s.claude.connected} yes="Connected" no="Not connected" />}>
      <h3>In the Claude app</h3><p>Ask Claude to research, audit or upload for you, using your normal Claude plan. {s.claudeCommand ? 'To connect Claude Code, run this once in PowerShell:' : 'The README has the one-time setup.'}</p>{s.claudeCommand && <p><code>{s.claudeCommand}</code></p>}<p>Put videos Claude may upload in:</p><p><code>{s.uploadFolder}</code></p>{s.desktop && <button className="button" onClick={() => videos.run()}>Open videos folder</button>}
      <h3>Inside Swellmark</h3><p>Only needed if you choose Claude above instead of Qwen. It uses a <Out href="https://platform.claude.com/">Claude Console</Out> key, billed separately from a Claude plan. Claude runs only when you press a button.</p>
      <p>Press <b>Create key</b> there and copy it.{s.desktop && ' Swellmark picks it up by itself.'}</p>
      <GetKey want="claude" desktop={s.desktop} href="https://platform.claude.com/settings/keys" label="Open Claude’s key page" waiting="Waiting for you to copy the key…" onSaved={afterSave} />
      <KeyForm {...boxes} fields={[['ANTHROPIC_API_KEY', 'Claude key']]} />
      <p className="meta">About ${s.claude.spentUsd.toFixed(2)} used this month of your ${s.claude.limitUsd} limit. This is an estimate from list prices.</p>
      <Limit now={s.claude.limitUsd} save={save} />
    </Section>
    <Section id="scores" title="Custom scores" aside={<State on={s.scores} yes={s.demo ? 'On for sample data' : 'On'} no="Off for real data" />}>
      <p>Scores such as “3x usual”, demand and views per hour are Swellmark’s own. Google’s rules allow apps to calculate them only after approval, and using them without it can cost you your API access.</p>
      <ol className="steps"><li>Read the <Out href="https://developers.google.com/youtube/terms/derived-metrics-policy">rules on derived metrics</Out>.</li><li>Apply with <Out href="https://support.google.com/youtube/contact/yt_api_form">Google’s API form</Out>. Choose “Analytics &amp; Reporting” as the use case.</li><li>Once Google approves you, switch them on here.</li></ol>
      <Scores on={s.scores && !s.demo} demo={s.demo} save={save} />
    </Section>
    {s.desktop && <Updates />}
    <Section id="look" title="Look"><Tabs label="Theme" value={theme} options={[['system', 'Match Windows'], ['light', 'Light'], ['dark', 'Dark']]} onChange={(t) => { pick(t); setTheme(t) }} /></Section>
    <Section id="data" title="Your data"><p>Everything is stored on this computer. YouTube statistics are deleted after 30 days.</p><div className="actions"><a className="button" href="/api/export" download>Export my lists</a><button className="button danger" onClick={() => setWiping(true)}>Delete everything</button></div></Section>
    {wiping && <Confirm onClose={() => setWiping(false)}><h2>Delete everything in Swellmark?</h2><p>This removes tracked channels, saved keywords and TikToks, your draft, coach chats, history and your Google and TikTok sign-ins from this computer. It cannot be undone. Your voiceover files, and videos on YouTube and TikTok, are not touched.</p>{wipe.error && <Problem error={wipe.error} />}<div className="actions"><button className="button danger" disabled={wipe.busy} onClick={() => wipe.run()}>Delete everything</button><button className="button" onClick={() => setWiping(false)}>Keep it</button></div></Confirm>}
  </Page>
}

export function About() {
  return <Page title="About and privacy" lead="Swellmark runs on your own computer. It has no server, accounts, ads or tracking.">
    <Section title="YouTube"><p>Swellmark uses YouTube API Services. By using it with real data you agree to the <Out href="https://www.youtube.com/t/terms">YouTube Terms of Service</Out>, and the <Out href="https://policies.google.com/privacy">Google Privacy Policy</Out> applies. Swellmark is independent and is not made or endorsed by YouTube.</p></Section>
    <Section title="TikTok"><p>Searches open on TikTok’s own site. If you connect TikTok, Swellmark can see your display name, picture, followers, total likes and the numbers of your public videos. That sign-in cannot post for you or read your messages. Posting is separate: it goes through your own Buffer account, only when you press the button or tell Claude to, and it is public on your profile, not a draft in your inbox. TikTok’s <Out href="https://www.tiktok.com/legal/terms-of-service">terms</Out> and <Out href="https://www.tiktok.com/legal/privacy-policy">privacy policy</Out> apply.</p></Section>
    <Section title="What is stored, and where"><ul className="plain"><li>Tracked channels, saved keywords, saved TikToks, your draft, coach chats, recent answers from YouTube and your Google and TikTok sign-ins are kept on this computer.</li><li>YouTube statistics are deleted after 30 days.</li><li>Your newest TikTok numbers and your follower count for each day you used Swellmark. Disconnecting TikTok deletes them.</li><li>Your Google sign-in lets Swellmark read your channel’s statistics and add videos to it. It cannot change or delete videos.</li><li>A list of the videos you posted, with their titles and captions.</li><li>When you press a button that waits for a key, the app looks at text you copy and at new Google key files in Downloads for up to 15 minutes. It keeps only that key, and stops when it finds it or you leave Settings.</li></ul></Section>
    <Section title="What is sent to others"><ul className="plain"><li><b>Google:</b> your searches, the channels you look up, and the videos you post on YouTube with their titles, descriptions and tags.</li><li><b>TikTok:</b> your sign-in, and requests for your own numbers.</li><li><b>Buffer:</b> if you add a Buffer key, the videos and captions you post on TikTok. Buffer sends them to TikTok. Its <Out href="https://buffer.com/legal">terms and privacy policy</Out> apply.</li><li><b>Anthropic:</b> when you press a Claude button, your text or thumbnail and a short summary of the public numbers of your channel, your TikTok (if it is connected) and tracked channels. Watch time and other private statistics are not included. Anthropic keeps requests to this model for 30 days.</li><li><b>GitHub:</b> the installed app asks for the newest version when it opens and every hour. Nothing about you or your channel is sent, but GitHub sees your internet address, as any website does.</li><li><b>Qwen:</b> what you write in the workshop and coach, thumbnails you have reviewed and the public numbers of your channel and TikTok go to the Ollama app on this computer, not to the internet.</li><li><b>Voicebox:</b> your script goes to the Voicebox app on this computer, not to the internet.</li><li><b>The Claude app:</b> if you connect it, Claude can read whatever you ask it about, including private statistics from your own channel.</li></ul></Section>
    <Section title="Stop at any time"><p>Disconnect or delete everything in Settings. You can also remove access from your <Out href="https://security.google.com/settings/security/permissions">Google account permissions</Out>.</p></Section>
    <Section title="Credits"><p>Typeface: Schibsted Grotesk, SIL Open Font License. Icons: Lucide, ISC License.</p></Section>
  </Page>
}
