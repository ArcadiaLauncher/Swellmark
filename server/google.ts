// Google sign-in (OAuth with PKCE) and signed-in requests.
import { createHash, randomBytes } from 'node:crypto'
import { AppError, config } from './config.ts'
import { getSetting, setSetting } from './db.ts'

export const SCOPES = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.upload', // only adds videos: it cannot change or delete any
  'https://www.googleapis.com/auth/yt-analytics.readonly',
]
/** scope: what the user allowed. Missing on sign-ins from before 0.11 until the next refresh. */
interface Tokens { access: string; refresh: string; expires: number; scope?: string }
const redirect = () => `http://localhost:${config.port}/auth/callback`
const pending = new Map<string, { verifier: string; at: number }>()

export const googleConfigured = () => Boolean(config.googleClientId && config.googleClientSecret)
export const googleConnected = () => config.demo || getSetting('google') !== null

export function signInUrl() {
  if (!googleConfigured()) throw new AppError('google_not_set_up', 'Add your Google client ID and client secret in Settings first.')
  const verifier = randomBytes(32).toString('base64url')
  const state = randomBytes(16).toString('hex')
  for (const [k, v] of pending) if (Date.now() - v.at > 600_000) pending.delete(k)
  pending.set(state, { verifier, at: Date.now() })
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: config.googleClientId, redirect_uri: redirect(), response_type: 'code', scope: SCOPES.join(' '), state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', access_type: 'offline', prompt: 'select_account consent', // a Personal mode client only works for the account that made it
  })}`
}

async function tokenCall(body: Record<string, string>) {
  const res = await fetch(`${config.oauthBase}/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: config.googleClientId, client_secret: config.googleClientSecret, ...body }), signal: AbortSignal.timeout(20_000),
  }).catch(() => { throw new AppError('offline', 'Could not reach Google. Check your internet connection.', 502) })
  const json = await res.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string }
  if (!res.ok || !json.access_token) {
    if (json.error === 'invalid_grant') setSetting('google', null)
    throw new AppError('google_sign_in', json.error === 'invalid_grant' ? 'Your Google sign-in has expired. Connect again in Settings.' : `Google refused the sign-in (${json.error ?? res.status}).`, 401)
  }
  return json as { access_token: string; refresh_token?: string; expires_in: number; scope?: string }
}

/** Asks Google about a made-up sign-in. It only says "invalid_client" when the ID or secret is wrong. */
export async function checkGoogleClient(id: string, secret: string) {
  let res: Response
  try { res = await fetch(`${config.oauthBase}/token`, { method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'authorization_code', code: 'check', redirect_uri: redirect() }), signal: AbortSignal.timeout(20_000) }) } catch { throw new AppError('offline', 'Could not reach Google to check the client ID, so it was not saved. Check your internet connection and try again.', 502) }
  const json = await res.json().catch(() => ({})) as { error?: string }
  if (json.error === 'invalid_client') throw new AppError('key_refused', 'Google does not accept that client ID and secret together. Copy both again from Google Cloud Console.')
}

export async function finishSignIn(code: string, state: string) {
  const p = pending.get(state)
  pending.delete(state)
  if (!p) throw new AppError('google_sign_in', 'That sign-in link is no longer valid. Start again from Settings.')
  const t = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect(), code_verifier: p.verifier })
  if (!t.refresh_token) throw new AppError('google_sign_in', 'Google did not return a lasting sign-in. Remove Swellmark from your Google account permissions and connect again.')
  setSetting('google', JSON.stringify({ access: t.access_token, refresh: t.refresh_token, expires: Date.now() + t.expires_in * 1000, scope: t.scope } satisfies Tokens))
}

let refreshing: Promise<string> | null = null
export async function accessToken(renew = false): Promise<string> {
  const raw = getSetting('google')
  if (!raw) throw new AppError('not_connected', 'Sign in with Google in Settings first.', 401)
  const t = JSON.parse(raw) as Tokens
  if (!renew && t.expires - Date.now() > 60_000) return t.access
  refreshing ??= (async () => {
    const n = await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh })
    setSetting('google', JSON.stringify({ access: n.access_token, refresh: n.refresh_token ?? t.refresh, expires: Date.now() + n.expires_in * 1000, scope: n.scope ?? t.scope ?? '' } satisfies Tokens))
    return n.access_token
  })().finally(() => { refreshing = null })
  return refreshing
}

/** Stands for the current sign-in without revealing it, so answers about one account are never used for another. */
export function signedInTo() {
  const raw = getSetting('google')
  return raw && createHash('sha256').update((JSON.parse(raw) as Tokens).refresh).digest('hex').slice(0, 16)
}
/** Whether the user allowed uploads when signing in. */
export async function mayUpload(): Promise<boolean> {
  const scope = () => (JSON.parse(getSetting('google') ?? '{}') as Partial<Tokens>).scope
  if (scope() === undefined) await accessToken(true) // Google lists what was allowed with every new pass
  return (scope() ?? '').split(' ').some((x) => /\/auth\/youtube(\.upload|\.force-ssl)?$/.test(x))
}

/** Tells Google to cancel the sign-in, then forgets it here. */
export async function disconnect() {
  const raw = getSetting('google')
  setSetting('google', null)
  if (raw) await fetch(`${config.oauthBase}/revoke`, { method: 'POST', body: new URLSearchParams({ token: (JSON.parse(raw) as Tokens).refresh }), signal: AbortSignal.timeout(10_000) }).catch(() => {})
}

export async function googleError(res: Response): Promise<AppError> {
  const body = await res.json().catch(() => null) as { error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } } | null
  const reason = body?.error?.errors?.[0]?.reason ?? ''
  const detail = body?.error?.details?.find((d) => d.reason)?.reason ?? ''
  if (/quota|dailyLimit/i.test(reason)) return new AppError('quota', "Google says today's limit is used up. It resets at midnight Pacific time.", 429)
  if (reason === 'keyInvalid' || detail === 'API_KEY_INVALID') return new AppError('bad_key', 'Google does not accept your YouTube API key. Add it again in Settings.', 401)
  if (reason === 'accessNotConfigured' || detail === 'SERVICE_DISABLED') return new AppError('api_off', 'YouTube is not switched on in your Google project yet. In Settings, press both buttons in step 2, wait a minute, then try again.', 403)
  if (reason === 'insufficientPermissions' || detail === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT') return new AppError('google_sign_in', 'Your Google sign-in does not allow this yet. Sign in again in Settings and tick every box.', 403)
  if (reason === 'uploadLimitExceeded') return new AppError('upload_limit', 'Your channel has reached its YouTube upload limit for now. Try again tomorrow.', 429)
  if (reason === 'youtubeSignupRequired') return new AppError('no_channel', 'That Google account has no YouTube channel.', 403)
  const msg = body?.error?.message?.replace(/<[^>]+>/g, '') ?? res.statusText
  return new AppError('google', `Google answered: ${msg} (${res.status})`, res.status === 404 ? 404 : 502)
}
