import { Check, CircleDashed } from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, full, useAction, useUrl } from '../lib.ts'
import type { Status } from '../../../shared/types.ts'
import { getTheme, setTheme, type Theme } from '../theme.ts'
import { Page, Problem, Section, Tabs, useStatus } from '../ui.tsx'
import { Updates } from '../update.tsx'
import { Confirm } from './upload.tsx'

const State = ({ on, yes, no }: { on: boolean; yes: string; no: string }) => <span className={`state ${on ? 'on' : ''}`}>{on ? <Check aria-hidden /> : <CircleDashed aria-hidden />}{on ? yes : no}</span>
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>

type Name = keyof Status['savedKeys']
type Values = Partial<Record<Name | 'CLAUDE_MONTHLY_LIMIT_USD' | 'SCORES_IN_LIVE_MODE', string>>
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

export function Settings() {
  const { status: s, reload } = useStatus()
  const url = useUrl()
  const [theme, pick] = useState<Theme>(getTheme)
  const [wiping, setWiping] = useState(false)
  const off = useAction(async () => { await api('/api/google/disconnect', { method: 'POST' }); reload() })
  const offTikTok = useAction(async () => { await api('/api/tiktok/disconnect', { method: 'POST' }); reload() })
  const wipe = useAction(async () => { await api('/api/wipe', { method: 'POST' }); setWiping(false); location.href = '/' })
  const videos = useAction(async () => { await api('/api/desktop/videos', { method: 'POST' }) })
  const restart = useAction(async () => { await api('/api/desktop/restart', { method: 'POST' }) })
  useEffect(() => { if (url.hash) document.querySelector(url.hash)?.scrollIntoView() }, [url.hash])
  const problem = url.searchParams.get('google_error') ?? url.searchParams.get('tiktok_error')
  // One shared set of boxes: saving restarts the app, so a key pasted further down must be saved too.
  const [typed, setTyped] = useState<Values>({})
  const [saved, setSaved] = useState(false)
  const save = async (values: Values) => {
    await api('/api/keys', { json: values })
    setTyped({}); setSaved(true)
    if (s.desktop) await restart.run()
  }
  const boxes = { typed, type: (k: Name, v: string) => setTyped((t) => ({ ...t, [k]: v })), save, savedKeys: s.savedKeys }
  return <Page title="Settings" lead="Paste a key into its box and press Save. Swellmark checks that it works, keeps it on this computer, and never shows it again.">
    {saved && <div className="notice" role="status"><div><p>{s.desktop ? 'Saved. Swellmark is restarting to use it.' : 'Saved. Stop Swellmark and start it again to use it.'}</p>{s.desktop && <button className="button" onClick={() => restart.run()}>Restart now</button>}</div></div>}
    {restart.error && <Problem error={restart.error} />}
    {!s.listening && <div className="notice bad" role="alert"><p>Another program is using port {s.port}, so signing in to Google or TikTok and the browser extension cannot reach Swellmark. Close any other copy of Swellmark, then restart this one.</p></div>}
    {problem && <div className="notice bad" role="alert"><p>{problem}</p></div>}
    <Section title="YouTube data" aside={<State on={s.youtubeKey} yes={s.demo ? 'Key found, sample mode on' : 'Connected'} no="Using sample data" />}>
      <ol className="steps"><li>In <Out href="https://console.cloud.google.com/">Google Cloud Console</Out>, make a project and switch on <b>YouTube Data API v3</b>.</li><li>Under Credentials, create an API key and restrict it to that API.</li><li>Copy the key and paste it here.</li></ol>
      <KeyForm {...boxes} fields={[['YOUTUBE_API_KEY', 'YouTube API key']]} />
      <table className="usage"><thead><tr><th>Used today</th><th>Swellmark’s count</th></tr></thead><tbody>{([['Searches', s.quota.search], ['Uploads', s.quota.upload], ['Other lookups', s.quota.general]] as const).map(([k, u]) => <tr key={k}><td>{k}</td><td>{full(u.used)} of {full(u.limit)}</td></tr>)}</tbody></table><p className="meta">Google resets these at midnight Pacific time.</p>
    </Section>
    <Section title="Your channel and uploads" aside={<State on={s.google.connected && !s.demo} yes={s.google.channelTitle ?? 'Connected'} no={s.demo ? 'Practice mode' : 'Not connected'} />}>
      <ol className="steps"><li>In the same project, switch on <b>YouTube Analytics API</b>.</li><li>Create an OAuth client of type <b>Web application</b> with this redirect address: <code>http://localhost:{s.port}/auth/callback</code></li><li>Add your Google account as a test user, then copy the client ID and client secret here.</li></ol>
      <KeyForm {...boxes} fields={[['GOOGLE_CLIENT_ID', 'Client ID'], ['GOOGLE_CLIENT_SECRET', 'Client secret']]} />
      {s.google.connected && !s.demo ? <button className="button" disabled={off.busy} onClick={() => off.run()}>Disconnect</button> : s.google.configured && !s.demo ? <a className="button primary" href="/auth/google">Sign in with Google</a> : null}{off.error && <Problem error={off.error} />}
    </Section>
    <Section title="TikTok drafts" aside={<State on={s.tiktok.connected} yes={s.tiktok.name ?? 'Connected'} no="Not connected" />}><div id="tiktok" />
      <p>Only needed to send videos to your TikTok inbox. Searching, saving videos and posting on TikTok’s own page work without it.</p>
      <ol className="steps"><li>On <Out href="https://developers.tiktok.com/apps/">TikTok for Developers</Out>, create an app and add a <b>Sandbox</b>. Add your own TikTok account as a target user.</li><li>Add <b>Login Kit</b> for desktop with this redirect address: <code>http://127.0.0.1:{s.port}/auth/tiktok/callback</code></li><li>Add the <b>Content Posting API</b> with the <b>video.upload</b> permission.</li><li>Copy the client key and client secret here.</li></ol>
      <p className="meta">TikTok does not approve apps that only post to your own account, so stay in the Sandbox. TikTok decides what a Sandbox may send, and can change it.</p>
      <KeyForm {...boxes} fields={[['TIKTOK_CLIENT_KEY', 'Client key'], ['TIKTOK_CLIENT_SECRET', 'Client secret']]} />
      {s.tiktok.connected ? <button className="button" disabled={offTikTok.busy} onClick={() => offTikTok.run()}>Disconnect</button> : s.tiktok.configured ? <a className="button primary" href="/auth/tiktok">Sign in with TikTok</a> : null}{offTikTok.error && <Problem error={offTikTok.error} />}
    </Section>
    <Section title="Claude" aside={<State on={s.claude.connected} yes="Connected" no="Not connected" />}><div id="claude" />
      <h3>In the Claude app</h3><p>Ask Claude to research, audit or upload for you, using your normal Claude plan. {s.claudeCommand ? 'To connect Claude Code, run this once in PowerShell:' : 'The README has the one-time setup.'}</p>{s.claudeCommand && <p><code>{s.claudeCommand}</code></p>}<p>Put videos Claude may upload in:</p><p><code>{s.uploadFolder}</code></p>{s.desktop && <button className="button" onClick={() => videos.run()}>Open videos folder</button>}
      <h3>Inside Swellmark</h3><p>Workshop, the coach and thumbnail reviews use a <Out href="https://platform.claude.com/">Claude Console</Out> key, billed separately from a Claude plan. Claude runs only when you press a button.</p>
      <KeyForm {...boxes} fields={[['ANTHROPIC_API_KEY', 'Claude key']]} />
      <p className="meta">About ${s.claude.spentUsd.toFixed(2)} used this month of your ${s.claude.limitUsd} limit. This is an estimate from list prices.</p>
      <Limit now={s.claude.limitUsd} save={save} />
    </Section>
    <Section title="Custom scores" aside={<State on={s.scores} yes={s.demo ? 'On for sample data' : 'On'} no="Off for real data" />}><div id="scores" />
      <p>Scores such as “3x usual”, demand and views per hour are Swellmark’s own. Google’s rules allow apps to calculate them only after approval, and using them without it can cost you your API access.</p>
      <ol className="steps"><li>Read the <Out href="https://developers.google.com/youtube/terms/derived-metrics-policy">rules on derived metrics</Out>.</li><li>Apply with <Out href="https://support.google.com/youtube/contact/yt_api_form">Google’s API form</Out>. Choose “Analytics &amp; Reporting” as the use case.</li><li>Once Google approves you, switch them on here.</li></ol>
      <Scores on={s.scores && !s.demo} demo={s.demo} save={save} />
    </Section>
    {s.desktop && <Updates />}
    <Section title="Look"><Tabs label="Theme" value={theme} options={[['system', 'Match Windows'], ['light', 'Light'], ['dark', 'Dark']]} onChange={(t) => { pick(t); setTheme(t) }} /></Section>
    <Section title="Your data"><p>Everything is stored on this computer. YouTube statistics are deleted after 30 days.</p><div className="actions"><a className="button" href="/api/export" download>Export my lists</a><button className="button danger" onClick={() => setWiping(true)}>Delete everything</button></div></Section>
    {wiping && <Confirm onClose={() => setWiping(false)}><h2>Delete everything in Swellmark?</h2><p>This removes tracked channels, saved keywords and TikToks, history and your Google and TikTok sign-ins from this computer. It cannot be undone. Your voiceover files, and videos on YouTube and TikTok, are not touched.</p>{wipe.error && <Problem error={wipe.error} />}<div className="actions"><button className="button danger" disabled={wipe.busy} onClick={() => wipe.run()}>Delete everything</button><button className="button" onClick={() => setWiping(false)}>Keep it</button></div></Confirm>}
  </Page>
}

export function About() {
  return <Page title="About and privacy" lead="Swellmark runs on your own computer. It has no server, accounts, ads or tracking.">
    <Section title="YouTube"><p>Swellmark uses YouTube API Services. By using it with real data you agree to the <Out href="https://www.youtube.com/t/terms">YouTube Terms of Service</Out>, and the <Out href="https://policies.google.com/privacy">Google Privacy Policy</Out> applies. Swellmark is independent and is not made or endorsed by YouTube.</p></Section>
    <Section title="TikTok"><p>Searches open on TikTok’s own site. If you connect TikTok, Swellmark can see your display name and send drafts to your inbox. It cannot post for you or read your messages. TikTok’s <Out href="https://www.tiktok.com/legal/terms-of-service">terms</Out> and <Out href="https://www.tiktok.com/legal/privacy-policy">privacy policy</Out> apply.</p></Section>
    <Section title="What is stored, and where"><ul className="plain"><li>Tracked channels, saved keywords, saved TikToks, recent answers from YouTube and your Google and TikTok sign-ins are kept in the <code>data</code> folder on this computer.</li><li>YouTube statistics are deleted after 30 days.</li><li>Your Google sign-in lets Swellmark read your channel’s statistics, upload videos and change videos you uploaded here. It is used only when you ask.</li></ul></Section>
    <Section title="What is sent to others"><ul className="plain"><li><b>Google:</b> your searches, the channels you look up, and videos you upload.</li><li><b>TikTok:</b> videos you send as drafts, and your sign-in.</li><li><b>Anthropic:</b> when you press a Claude button, your text or thumbnail and a short summary of your channel’s public numbers and tracked channels. Watch time and other private statistics are not included. Anthropic keeps requests to this model for 30 days.</li><li><b>GitHub:</b> the installed app asks for the newest version when it opens and every hour. Nothing about you or your channel is sent, but GitHub sees your internet address, as any website does.</li><li><b>Voicebox:</b> your script goes to the Voicebox app on this computer, not to the internet.</li><li><b>The Claude app:</b> if you connect it, Claude can read whatever you ask it about, including private statistics from your own channel.</li></ul></Section>
    <Section title="Stop at any time"><p>Disconnect or delete everything in Settings. You can also remove access from your <Out href="https://security.google.com/settings/security/permissions">Google account permissions</Out>.</p></Section>
    <Section title="Credits"><p>Typeface: Schibsted Grotesk, SIL Open Font License. Icons: Lucide, ISC License.</p></Section>
  </Page>
}
