// Small pure pieces of the web pages.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fromCaption } from '../web/src/draft.ts'
import { wentOut } from '../shared/metrics.ts'
import { capital, clock, when } from '../web/src/lib.ts'

test('times are named the way a person says them', () => {
  const now = new Date(2026, 11, 30, 21, 0), at = (...a: [number, number, number, number, number]) => when(new Date(...a), now)
  assert.match(at(2026, 11, 30, 21, 45), /^today at /); assert.match(at(2026, 11, 31, 0, 5), /^tomorrow at /); assert.match(at(2026, 11, 29, 23, 59), /^yesterday at /)
  assert.match(at(2027, 0, 2, 16, 0), /^Sat, Jan 2 at /); assert.doesNotMatch(at(2027, 0, 2, 16, 0), /2027/); assert.match(at(2028, 0, 2, 16, 0), /^Sun, Jan 2, 2028 at /)
  assert.match(capital(at(2026, 11, 31, 18, 0)), /^Tomorrow at /)
})

test('a post is as old as its set time once that has passed', () => {
  const now = Date.parse('2027-01-02T20:00:00Z'), createdAt = '2026-12-30T20:00:00Z'
  assert.equal(wentOut({ at: '2027-01-02T18:00:00Z', createdAt }, now), '2027-01-02T18:00:00Z')
  assert.equal(wentOut({ at: '2027-01-03T18:00:00Z', createdAt }, now), createdAt); assert.equal(wentOut({ at: null, createdAt }, now), createdAt)
})

test('a length never shows 60 seconds', () => {
  assert.deepEqual([59.7, 71.93, 119.6, 3599.6, 5, 3725].map(clock), ['1:00', '1:12', '2:00', '1:00:00', '0:05', '1:02:05'])
})

test('a TikTok caption becomes YouTube details, with a title that is not cut inside a word', () => {
  assert.deepEqual(fromCaption('The lamp in this town waves back #inthistown #story'), { title: 'The lamp in this town waves back', description: 'The lamp in this town waves back #inthistown #story', tags: 'inthistown, story' })
  const long = 'The baker sells one loaf nobody orders. I bought it on a Tuesday, and by Friday the whole street knew my name and where I sleep.'
  assert.equal(fromCaption(long).title, 'The baker sells one loaf nobody orders.')
  const one = fromCaption('word '.repeat(40)).title
  assert.ok(one.length <= 100 && one.endsWith('word'))
})

test('no text was garbled by saving a file the wrong way', () => {
  const files = ['server', 'shared', 'web', 'desktop', 'extension', 'scripts', 'docs', '.'].flatMap((d) => readdirSync(d, { recursive: d !== '.', encoding: 'utf8' }).map((f) => `${d}/${f}`))
    .filter((f) => /\.(ts|tsx|mjs|js|css|html|md|json|ps1)$/.test(f) && !f.includes('node_modules'))
  assert.ok(files.length > 40)
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /\ufffd|[\u00c2\u00c3\u00e2\u00f0][\u0080-\u00bf\u0152-\u0192\u02c6\u02dc\u2013-\u203a\u20ac\u2122]/, f)
})
