// How new the numbers in one answer have to be, and how old they turned out to be.
import { AsyncLocalStorage } from 'node:async_hooks'

const MINUTE = 60_000
/** The user's own channel and TikTok are asked about again after this long. A little under the 5 minutes an open page waits. */
export const OWN = 4.5 * MINUTE
/** The Refresh button gets new numbers, but not more than once a minute. */
export const PRESSED = MINUTE

export interface Fresh { maxAge: number; oldest: number | null; problem: string | null }
const asked = new AsyncLocalStorage<Fresh>()
export const freshAnswer = (maxAge = Infinity): Fresh => ({ maxAge, oldest: null, problem: null })
export const answering = <T>(f: Fresh, run: () => Promise<T>) => asked.run(f, run)
export const maxAge = () => asked.getStore()?.maxAge ?? Infinity
/** For the user's own numbers: newer than what other channels get. */
export async function newer<T>(run: () => Promise<T>): Promise<T> {
  const f = asked.getStore()
  if (!f) return asked.run(freshAnswer(OWN), run)
  f.maxAge = Math.min(f.maxAge, OWN)
  return run()
}
export function noteAge(at: number) { const f = asked.getStore(); if (f) f.oldest = Math.min(f.oldest ?? at, at) }
export function noteProblem(e: unknown) { const f = asked.getStore(); if (f) f.problem = (e as Error).message }
