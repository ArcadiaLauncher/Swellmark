// Picks up a key the user has just copied or downloaded. It looks only while the user has asked it to, only for the kind of
// key they asked for, and only at things newer than that moment. The page is told how it went, never what was found.
import { clipboard, app as desktop } from 'electron'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { complete, findKeys, type FoundKeys, type Wanted } from '../shared/keys.ts'
import type { Catch } from '../shared/types.ts'
import { AppError } from '../server/config.ts'
import { saveKeys } from '../server/keys.ts'

const MINUTES = 15
export let caught: Catch = { state: 'off', want: null, message: null }
let timer: NodeJS.Timeout | undefined

export function stopCatch() { clearInterval(timer); caught = { state: 'off', want: null, message: null } }

const newestFile = (since: number) => {
  const dir = desktop.getPath('downloads')
  try {
    const [newest] = readdirSync(dir).filter((f) => /^client_secret.*\.json$/i.test(f)).map((f) => ({ f: path.join(dir, f), s: statSync(path.join(dir, f)) }))
      .filter(({ s }) => s.isFile() && s.mtimeMs >= since && s.size < 20_000).sort((a, b) => b.s.mtimeMs - a.s.mtimeMs)
    return newest ? readFileSync(newest.f, 'utf8') : ''
  } catch { return '' } // no such folder, or a file still being written: the next look gets it
}

export function startCatch(want: Wanted) {
  clearInterval(timer)
  const since = Date.now() - 1000
  const before = clipboard.readText() // what was copied before is not ours to use
  let last: string | null = null
  let held: FoundKeys = {}, file = '', tried = '', again = 0, busy = false
  caught = { state: 'waiting', want, message: null }
  const run = timer = setInterval(async () => {
    if (busy) return
    busy = true
    try { await look() } catch (e) { console.error(e) } finally { busy = false }
  }, 1000)
  const look = async () => {
    if (Date.now() - since > MINUTES * 60_000) { stopCatch(); return }
    last ??= await before
    const now = await clipboard.readText()
    if (timer !== run) return // stopped or started again meanwhile
    if (now !== last) { last = now; held = { ...held, ...findKeys(want, now) } }
    const text = want === 'google' ? newestFile(since) : ''
    if (text !== file) { file = text; const k = findKeys(want, text); if (complete(want, k)) held = k }
    const id = JSON.stringify(held)
    if (!complete(want, held) || (id === tried && Date.now() < again)) return
    tried = id
    caught = { state: 'checking', want, message: null }
    let next: Catch
    try { await saveKeys(held); next = { state: 'saved', want, message: null } } catch (e) {
      const known = e instanceof AppError
      if (!known) console.error(e)
      // A key made a moment ago can be unknown for a few minutes, so a refusal is tried again.
      next = known && e.code !== 'set_outside'
        ? { state: 'waiting', want, message: `Found it, but it does not work yet: ${e.message} New keys can take a few minutes, so Swellmark keeps trying.` }
        : { state: 'failed', want, message: known ? e.message : 'The key could not be saved. The details are in swellmark.log in the Swellmark folder.' }
      again = Date.now() + 20_000
    }
    if (timer !== run) return
    caught = next
    if (next.state !== 'waiting') clearInterval(run)
  }
}
