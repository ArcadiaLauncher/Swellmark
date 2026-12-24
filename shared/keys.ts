// Recognises keys in text the user copied or downloaded, so nothing has to be typed.
export type Wanted = 'google' | 'youtube' | 'claude'
export type FoundKeys = Partial<Record<'YOUTUBE_API_KEY' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET' | 'ANTHROPIC_API_KEY', string>>

const first = (r: RegExp, s: string) => r.exec(s)?.[0]
/** Looks only for the kind of key asked for. Google's downloaded file, or its text, holds both the ID and the secret. */
export function findKeys(want: Wanted, text: string): FoundKeys {
  const t = text.slice(0, 20_000)
  const found: FoundKeys = want === 'youtube' ? { YOUTUBE_API_KEY: first(/\bAIza[\w-]{35}(?![\w-])/, t) }
    : want === 'claude' ? { ANTHROPIC_API_KEY: first(/\bsk-ant-[\w-]{20,300}/, t) }
      : { GOOGLE_CLIENT_ID: first(/\b\d+-[a-z0-9]+\.apps\.googleusercontent\.com\b/, t), GOOGLE_CLIENT_SECRET: first(/\bGOCSPX-[\w-]{20,60}/, t) }
  return Object.fromEntries(Object.entries(found).filter(([, v]) => v))
}
export const complete = (want: Wanted, k: FoundKeys) => want === 'google' ? Boolean(k.GOOGLE_CLIENT_ID && k.GOOGLE_CLIENT_SECRET) : Object.keys(k).length > 0
