import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audit, becomesShort, bestTime, blockedAsSpam, checklist, clearTime, comparable, freshCount, gapName, growth, halfChange, localSlot, median, missed, nextSlot, postTotals, relatedTerms, samePost, sameTikTok, slotName, scoreKeyword, scoreVideo, tagChars, tiktokAudit, tiktokTimes, tooClose } from '../shared/metrics.ts'
import type { Channel, TikTokVideo, Video } from '../shared/types.ts'

const NOW = Date.parse('2026-12-20T12:00:00Z')
const H = 3_600_000
const vid = (id: string, daysAgo: number, views: number | null, o: Partial<Video> = {}): Video => ({
  id, title: `Video ${id}`, description: '', tags: [], channelId: 'c', channelTitle: 'C', publishedAt: new Date(NOW - daysAgo * 24 * H).toISOString(),
  durationSec: 600, isShort: false, views, likes: 40, comments: 10, thumb: '', hd: true, captions: false, ...o,
})
const steady = Array.from({ length: 10 }, (_, i) => vid(`s${i}`, 5 + i * 5, 1000))

test('median', () => { assert.equal(median([]), null); assert.equal(median([3, 1, 2]), 2); assert.equal(median([4, 1, 2, 3]), 2.5) })

test('a video is compared with the channel’s other videos, not itself', () => {
  const s = scoreVideo(vid('hit', 4, 5000), [vid('hit', 4, 5000), ...steady], NOW)
  assert.equal(s.usualViews, 1000); assert.equal(s.multiple, 5); assert.equal(s.engagementPct, 1)
  assert.ok(Math.abs(s.viewsPerHour! - 5000 / 96) < 1e-9)
})
test('new videos, Shorts and hidden counts do not distort the usual', () => {
  const noise = [vid('new', 1, 5), vid('short', 9, 900_000, { isShort: true }), vid('hidden', 9, null)]
  assert.equal(scoreVideo(vid('x', 4, 2000), [...steady, ...noise], NOW).multiple, 2)
})
test('no multiple from fewer than 5 videos or a hidden count', () => {
  assert.equal(scoreVideo(vid('x', 4, 2000), steady.slice(0, 4), NOW).multiple, null)
  assert.equal(scoreVideo(vid('x', 4, null), steady, NOW).multiple, null)
})
test('keyword scores stay in range and move the right way', () => {
  const list = (views: number, title: string) => Array.from({ length: 20 }, (_, i) => vid(`${i}`, 30, views, { title, channelId: `${i}` }))
  const subs = (n: number) => new Map(Array.from({ length: 20 }, (_, i) => [`${i}`, n] as const))
  const easy = scoreKeyword('stew recipe', list(200_000, 'Dinner ideas'), subs(900), NOW)!
  const hard = scoreKeyword('stew recipe', list(200_000, 'Best Stew Recipe'), subs(5_000_000), NOW)!
  const quiet = scoreKeyword('stew recipe', list(30, 'Dinner ideas'), subs(900), NOW)!
  assert.ok(easy.overall > hard.overall && easy.demand === hard.demand && quiet.demand < easy.demand)
  for (const s of [easy, hard, quiet]) for (const n of [s.demand, s.competition, s.overall]) assert.ok(n >= 0 && n <= 100)
  assert.equal(scoreKeyword('x', [], new Map(), NOW), null)
})
test('related terms need two videos and skip the search itself', () => {
  const r = relatedTerms('beef stew', [vid('a', 1, 10, { title: 'Beef Stew in a Slow Cooker' }), vid('b', 1, 30, { title: 'Slow Cooker Beef Stew' }), vid('c', 1, 9, { title: 'Pressure pot beans' })])
  assert.ok(r.some((t) => t.term === 'slow cooker' && t.videos === 2 && t.medianViews === 20))
  assert.ok(!r.some((t) => t.term === 'beef stew' || t.term.includes('pressure')))
})
test('checklist', () => {
  const good = checklist({ title: 'Slow cooker beef stew for busy nights', description: `Slow cooker beef stew. ${'x'.repeat(200)}\n0:00 Start\n1:00 Cut\n2:00 Cook`, tags: ['a', 'b', 'c', 'd', 'e'], keyword: 'beef stew' })
  assert.equal(good.score, 100)
  assert.ok(checklist({ title: 'HUGE CRAZY', description: '', tags: [] }).score < 20)
  assert.equal(tagChars(['one', 'two words']), 3 + 9 + 2 + 1)
  assert.ok(!checklist({ title: 'x', description: '', tags: [], isShort: true }).items.some((i) => i.id === 'chapters'))
})
test('time slots use the viewer’s zone, including across midnight', () => {
  assert.deepEqual(localSlot('2026-12-20T02:00:00Z', 'America/New_York'), { day: 6, block: 5 })
  assert.deepEqual(localSlot('2026-12-20T00:10:00Z', 'UTC'), { day: 0, block: 0 })
})
test('best time finds the stronger slot and admits a thin sample', () => {
  const vs = Array.from({ length: 24 }, (_, i) => vid(`${i}`, 7 * (i % 12) + (i < 12 ? 7 : 10), i < 12 ? 3000 : 1000))
  const b = bestTime(vs, 'UTC', NOW)
  assert.equal(b.best[0].day, 0); assert.equal(b.confident, false); assert.equal(b.slots.length, 42)
  assert.equal(b.best.length, 1, 'the weaker slot is not suggested'); assert.match(slotName(b.best[0]), /^Sunday, /)
})
test('a time that did worse than usual is never suggested', () => {
  const vs = [...[7, 14, 21, 28].map((d) => vid(`low${d}`, d, 500)), ...[4, 5, 6, 8, 9, 10, 11, 12].map((d) => vid(`v${d}`, d, 1000))]
  const b = bestTime(vs, 'UTC', NOW), slow = b.slots.filter(comparable)
  assert.equal(slow.length, 1); assert.ok(slow[0].index! < 1); assert.deepEqual(b.best, [])
  assert.deepEqual(bestTime(vs.map((v) => ({ ...v, views: 1000 })), 'UTC', NOW).best, [], 'as good as usual is no reason to wait')
})
test('gaps between uploads read like words', () => {
  assert.deepEqual([0.01, 1 / 24, 0.2, 1, 1.6, 2, 12.4].map(gapName), ['under an hour', '1 hour', '5 hours', '24 hours', '1.6 days', '2 days', '12 days'])
  const twiceADay = Array.from({ length: 12 }, (_, i) => vid(`d${i}`, Math.floor(i / 2) + (i % 2) * 0.01, 1000))
  assert.match(tiktokAudit(twiceADay, NOW).findings.find((f) => f.id === 'rhythm')!.evidence, /^Usually .* apart, longest recent gap (23|24) hours$/)
})
test('a post that did not go out is told for three days, unless the file went out after all', () => {
  const at = (h: number) => new Date(NOW - h * 3_600_000).toISOString(), p = (b = {}) => ({ site: 'tiktok', fileName: 'a.mp4', status: 'failed', at: null as string | null, createdAt: at(200), ...b })
  const ids = (...posts: ReturnType<typeof p>[]) => missed(posts, NOW).length
  assert.equal(ids(p({ at: at(5) })), 1, 'set up long ago, failed today'); assert.equal(ids(p({ at: at(80) })), 0); assert.equal(ids(p({ createdAt: at(1) })), 1)
  assert.equal(ids(p({ at: at(5), status: 'posted' })), 0); assert.equal(ids(p({ at: at(5), status: 'cancelled' })), 0)
  for (const status of ['posted', 'posting', 'publishing']) assert.equal(ids(p({ at: at(5) }), p({ status, createdAt: at(2) })), 0, status)
  assert.equal(ids(p({ at: at(5) }), p({ status: 'posted', createdAt: at(2), site: 'youtube' })), 1); assert.equal(ids(p({ at: at(5) }), p({ status: 'posted', createdAt: at(300) })), 1, 'an older post is not a second try')
})
test('only the same file on the same site counts as posted before', () => {
  const p = (b = {}) => ({ site: 'tiktok', fileName: 'a.mp4', size: 9, status: 'posted', ...b }), f = { site: 'tiktok', fileName: 'a.mp4', size: 9 }
  for (const status of ['posted', 'posting', 'publishing']) assert.ok(samePost([p({ status })], f), status)
  for (const status of ['failed', 'cancelled', 'uploading']) assert.equal(samePost([p({ status })], f), undefined, status)
  for (const other of [{ site: 'youtube' }, { fileName: 'b.mp4' }, { size: 10 }]) assert.equal(samePost([p(other)], f), undefined)
})
test('audit lists problems first and handles empty channels', () => {
  const ch: Channel = { id: 'c', title: 'C', handle: '', description: '', thumb: '', subs: 1, views: 1, videoCount: 1, createdAt: '', uploads: '' }
  const a = audit(ch, steady, NOW)
  assert.ok(a.score >= 0 && a.score <= 100 && !a.findings[0].ok)
  assert.deepEqual(audit(ch, [], NOW).findings, [])
  assert.doesNotThrow(() => audit(ch, steady.map((v) => ({ ...v, views: null })), NOW))
})
test('the TikTok audit checks captions, not YouTube tags or titles', () => {
  const tt = (d: string) => Array.from({ length: 10 }, (_, i) => vid(`t${i}`, 1 + i * 3, 1000, { isShort: true, description: d }))
  const by = (d: string) => Object.fromEntries(tiktokAudit(tt(d), NOW).findings.map((f) => [f.id, f.ok]))
  assert.deepEqual(Object.keys(by('x #a')).sort(), ['cadence', 'captions_text', 'hashtags', 'hits', 'rhythm', 'trend'])
  assert.equal(by('He opened the wrong door again #roblox').captions_text, true); assert.equal(by('#roblox #viral #foryoupage #fun').captions_text, false)
  assert.equal(by('no hashtags in this one at all').hashtags, false)
  assert.equal('hashtags' in by('x'.repeat(150)), false, 'a cut-off caption cannot be judged')
  assert.deepEqual(tiktokAudit([], NOW).findings, [])
})
test('post totals count only recent posts and skip hidden numbers', () => {
  const v = (d: number, views: number | null): TikTokVideo => ({ ...vid(`p${d}`, d, views), scores: null, url: '', shares: 2 })
  assert.deepEqual(postTotals([v(1, 10), v(27, null), v(29, 500)], 28, NOW), { posts: 2, views: 10, likes: 80, comments: 20, shares: 4 })
})
test('TikTok growth compares the first and last note in the time range', () => {
  const d = (date: string, followers: number, likes: number | null = null) => ({ date, followers, likes, views: null })
  const days = [d('2026-10-01', 50), d('2026-11-22', 80), d('2026-12-13', 100, 10), d('2026-12-20', 130, 8)]
  assert.equal(growth(days, 'followers', 28, NOW).change, 50); assert.equal(growth(days, 'followers', 7, NOW).change, 30)
  assert.equal(growth(days, 'followers', 365, NOW).points.length, 4); assert.equal(growth(days, 'likes', 365, NOW).change, -2)
  assert.deepEqual(growth(days, 'views', 365, NOW), { points: [], change: null }); assert.equal(growth(days.slice(3), 'followers', 28, NOW).change, null)
})
test('an audit to-do says what to do', () => {
  const ch: Channel = { id: 'c', title: 'C', handle: '', description: '', thumb: '', subs: 1, views: 1, videoCount: 1, createdAt: '', uploads: '' }
  const titles = (a: ReturnType<typeof audit>) => a.findings.find((f) => f.id === 'about')!.title
  assert.equal(titles(audit(ch, steady, NOW)), 'Write a channel description')
  assert.equal(titles(audit({ ...ch, description: 'x'.repeat(100) }, steady, NOW)), 'Channel description')
})
test('the next slot is always ahead, even on the same day', () => {
  const thu = new Date(2026, 11, 24, 15, 30) // a Thursday
  assert.deepEqual(nextSlot({ day: 4, block: 5 }, thu), new Date(2026, 11, 24, 20))
  assert.deepEqual(nextSlot({ day: 4, block: 4 }, thu), new Date(2026, 11, 31, 16), 'less than an hour away')
  assert.deepEqual(nextSlot({ day: 2, block: 0 }, thu), new Date(2026, 11, 29, 0))
})
test('change between two halves', () => {
  assert.equal(halfChange([10, 10, 15, 15]), 50); assert.equal(halfChange([99, 10, 5]), -50)
  assert.equal(halfChange([0, 0, 5, 5]), null); assert.equal(halfChange([]), null)
})
test('fresh videos are counted in the top 20 only', () => {
  assert.equal(freshCount([vid('a', 10, 1), vid('b', 400, 1), ...Array.from({ length: 30 }, (_, i) => vid(`${i}`, 5, 1))], NOW), 19)
})

test('only a TikTok refused as spam gets the post-by-hand help', () => {
  const r = { site: 'tiktok', status: 'failed', error: 'TikTok did not take it: TikTok flagged this post as potential spam and blocked it from publishing.' }
  assert.equal(blockedAsSpam(r), true)
  assert.equal(blockedAsSpam({ ...r, error: 'TikTok did not take it: Bad video' }), false)
  assert.equal(blockedAsSpam({ ...r, site: 'youtube' }), false)
  assert.equal(blockedAsSpam({ ...r, status: 'publishing' }), false)
  assert.equal(blockedAsSpam({ ...r, error: null }), false)
})

test('a TikTok needs an hour clear of the others, spam blocks included', () => {
  const now = Date.parse('2026-12-30T18:00:00Z'), min = 60_000
  const p = (status: string, ago: number, error: string | null = null, site = 'tiktok') => ({ site, status, error, at: null, createdAt: new Date(now - ago * min).toISOString() })
  const times = tiktokTimes([p('posted', 5), p('publishing', 59), p('failed', 2, 'flagged as spam'), p('failed', 1, 'Bad video'), p('uploading', 1), p('cancelled', 1), p('posted', 1, null, 'youtube')], [{ publishedAt: new Date(now - 90 * min).toISOString() }])
  assert.deepEqual(times.map((t) => (now - t) / min), [5, 59, 2, 90])
  assert.deepEqual(tiktokTimes([{ ...p('publishing', 5), at: new Date(now + 30 * min).toISOString() }]), [now + 30 * min], 'a scheduled one counts at its own time')
  assert.equal(tooClose(times, now), now - 2 * min); assert.equal(tooClose(times, now + 60 * min), null); assert.equal(tooClose([], now), null)
  assert.equal(clearTime([], now), now); assert.equal(clearTime([], now + 1), now + 5 * min)
  assert.equal(clearTime(times, now), now + 60 * min, '58 minutes, rounded up to 5')
  assert.equal(clearTime([now - 20 * min, now + 70 * min], now), now + 130 * min, 'a gap that is too small is skipped')
})
test('a TikTok on the profile is matched by how its caption starts', () => {
  const long = 'In this town every house has a monster '.repeat(6), post = { text: `${long}#roblox #story`, createdAt: '2026-12-30T10:00:00Z' }
  const on = (description: string, publishedAt = '2026-12-30T11:00:00Z') => sameTikTok(post, { description, publishedAt })
  assert.equal(on(long.slice(0, 150)), true, 'TikTok cuts long captions off for apps')
  assert.equal(on(long.slice(0, 150).replaceAll(' ', '\n')), true)
  assert.equal(on('In this town nobody sleeps'), false); assert.equal(on(long.slice(0, 150), '2026-12-30T09:00:00Z'), false, 'it was up before')
  assert.equal(sameTikTok({ ...post, text: '#fyp' }, { description: '#fyp', publishedAt: '2026-12-30T11:00:00Z' }), false, 'too short to tell')
})
test('upright and square videos of up to three minutes become Shorts', () => {
  const f = (seconds: number, width: number, height: number) => becomesShort({ seconds, width, height })
  assert.deepEqual([f(62, 1080, 1920), f(180, 1080, 1080), f(181, 1080, 1920), f(62, 1920, 1080)], [true, true, false, false])
})
