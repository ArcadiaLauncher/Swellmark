// Made-up channels and videos, so every screen works before any keys are added.
// Nothing here describes a real channel.
import type { Analytics, Channel, Video } from '../shared/types.ts'
import type { Source } from './source.ts'
import { words } from '../shared/metrics.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR

function rng(seed: string) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r())

interface Seed { key: string; title: string; about: string; subs: number; usual: number; everyDays: number; hour: number; topics: string[] }
const seeds: Seed[] = [
  { key: 'you', title: 'Sample Studio (you)', about: 'Small games, built in the open. New devlog most weeks, with the messy parts left in for other solo makers.', subs: 4_820, usual: 2_100, everyDays: 6, hour: 21, topics: ['obby', 'tycoon map', 'tiny game'] },
  { key: 'pantry', title: 'Pixel Pantry', about: 'Cozy farm games and mods, explained calmly.', subs: 312_000, usual: 58_000, everyDays: 4, hour: 19, topics: ['farm mod', 'cozy game', 'co-op farm'] },
  { key: 'nightshift', title: 'Nightshift Devlog', about: 'One developer, one horror game, far too much coffee.', subs: 41_300, usual: 12_500, everyDays: 7, hour: 22, topics: ['horror game', 'horror map', 'tiny game'] },
  { key: 'kettle', title: 'Copper Kettle Games', about: 'We build a small game every month and tell you what it earned.', subs: 96_700, usual: 24_000, everyDays: 9, hour: 17, topics: ['indie game', 'jam game', 'steam page'] },
  { key: 'lowtide', title: 'Low Tide Builds', about: 'Studio builds with studs, from first block to finished map.', subs: 188_000, usual: 39_000, everyDays: 3, hour: 20, topics: ['roblox house', 'stud build', 'tycoon map'] },
  { key: 'marlow', title: 'Marlow Makes Maps', about: 'Level design, one room at a time.', subs: 18_900, usual: 6_400, everyDays: 5, hour: 18, topics: ['level design', 'tycoon map', 'obby'] },
  { key: 'tiny', title: 'Tiny Engine Club', about: 'Scripting lessons under ten minutes.', subs: 71_200, usual: 15_800, everyDays: 4, hour: 16, topics: ['lua script', 'inventory system', 'pet system'] },
]
const frames = [
  'I Built a {t} in 7 Days', 'The {t} Mistake Everyone Makes', '{T}: What I Wish I Knew First', 'How to Make a {t} (Beginner Guide)',
  'I Let My Viewers Design a {t}', 'Why This {t} Went Everywhere', '{T} in 60 Seconds', 'Fixing My Worst {t}', '5 {t} Tricks That Save Hours',
  'My {t} Finally Works', 'Can One Person Finish a {t}?', '{T} Tips Nobody Shares', 'I Spent $0 on This {t}', 'Rating Your {t} Builds', 'A Quiet Hour of {t} Building',
]
const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase())
const fill = (f: string, t: string) => (/^[aeiou]/i.test(t) ? f.replace('a {t}', 'an {t}') : f).replace('{t}', titleCase(t)).replace('{T}', titleCase(t))

function make(id: string, r: () => number, c: { id: string; title: string }, topic: string, frame: string, publishedAt: number, target: number, now: number): Video {
  const isShort = frame.includes('60 Seconds') || r() < 0.12
  const age = Math.max(0.5, (now - publishedAt) / HOUR)
  const views = Math.round(target * (isShort ? 1.6 : 1) * (1 - Math.exp(-age / 60)) * (1 + age / 9000))
  const long = r() < 0.65
  const title = fill(frame, topic)
  return {
    id, title, channelId: c.id, channelTitle: c.title,
    description: `${title}. ${long ? `In this video I go through the whole ${topic} from the empty file to the finished thing, including the parts that broke and how I fixed them. If you are building your own, the chapters below let you jump to the bit you need.\n\n0:00 The plan\n1:20 First version\n4:45 What broke\n8:10 The fix\n\n#${topic.replace(/\s/g, '')} #gamedev` : 'Thanks for watching!'}`,
    tags: r() < 0.85 ? [topic, `${topic} tutorial`, `how to make a ${topic}`, 'game dev', 'indie dev', `${topic} tips`].slice(0, 3 + Math.floor(r() * 4)) : [],
    publishedAt: new Date(publishedAt).toISOString(),
    durationSec: isShort ? 24 + Math.floor(r() * 34) : 260 + Math.floor(r() * 1100),
    isShort, views, likes: Math.round(views * (0.025 + r() * 0.05)), comments: Math.round(views * (0.002 + r() * 0.006)),
    thumb: `/demo/thumb/${id}.svg`, hd: r() < 0.95, captions: r() < 0.45,
  }
}

const channelId = (key: string) => `demo-${key}`
const toChannel = (s: Seed): Channel => ({
  id: channelId(s.key), title: s.title, handle: `@sample-${s.key}`, description: s.about, thumb: `/demo/avatar/${s.key}.svg`,
  subs: s.subs, views: s.usual * 260, videoCount: 60, createdAt: '2022-03-04T10:00:00Z', uploads: channelId(s.key),
})

function uploadsOf(s: Seed, now = Date.now()): Video[] {
  // Anchored to the calendar so IDs stay put while the newest upload is always recent.
  const today = Math.floor(now / DAY)
  const step = s.everyDays
  const latest = Math.floor(today / step)
  const out: Video[] = []
  for (let n = latest; n > latest - 60; n--) {
    const r = rng(`${s.key}:${n}`)
    const jitter = Math.floor(r() * Math.max(1, step - 1))
    const evening = r() < 0.6
    const at = (n * step + jitter) * DAY + (evening ? s.hour : Math.floor(r() * 24)) * HOUR + Math.floor(r() * 50) * 60_000
    const lift = r() < 0.11 ? 2.4 + r() * 5 : 1
    const target = s.usual * Math.exp(normal(r) * 0.38) * lift * (evening ? 1.18 : 0.9)
    const topic = s.topics[Math.floor(r() * s.topics.length)]
    const frame = frames[Math.floor(r() * frames.length)]
    if (at < now) out.push(make(`demo-${s.key}-${n}`, r, { id: channelId(s.key), title: s.title }, topic, frame, at, target, now))
  }
  return out.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
}
const all = () => seeds.flatMap((s) => uploadsOf(s))

/** Any search works: made-up results are built around the words typed. IDs carry the words so a scorecard can rebuild them. */
function invented(q: string, now = Date.now()): Video[] {
  const topic = words(q).slice(0, 6).join(' ') || 'game'
  const heat = rng(`heat:${topic}`)()
  return Array.from({ length: 28 }, (_, i) => {
    const r = rng(`q:${topic}:${i}`)
    const s = seeds[1 + Math.floor(r() * (seeds.length - 1))]
    const frame = r() < 0.75 ? frames[(i + Math.floor(heat * 15)) % frames.length] : 'What Happened to My Channel This Year'
    const at = Math.floor(now / DAY) * DAY - (2 + Math.floor(r() * r() * 500)) * DAY + s.hour * HOUR
    return make(`demo-q-${i}-${topic.replace(/ /g, '_')}`, r, { id: channelId(s.key), title: s.title }, topic, frame, at, s.usual * (0.3 + heat * 5) * Math.exp(normal(r) * 0.8), now)
  }).sort((a, b) => b.views! - a.views!)
}

export const demoSource: Source = {
  async search(q, o = {}) {
    const hits = all().filter((v) => words(q).every((w) => words(`${v.title} ${v.tags.join(' ')}`).includes(w)))
    let list = [...hits.slice(0, 22), ...invented(q)].sort((a, b) => rng(`rank:${a.id}`)() - rng(`rank:${b.id}`)())
    if (o.publishedAfter) {
      list = list.filter((v) => v.publishedAt >= o.publishedAfter!)
      if (list.length < 8) list = [...list, ...all().filter((v) => v.publishedAt >= o.publishedAfter! && !list.some((x) => x.id === v.id))]
    }
    if (o.order === 'viewCount') list.sort((a, b) => b.views! - a.views!)
    return list.slice(0, 50)
  },
  async videos(ids) {
    const pool = all()
    return ids.flatMap((id) => {
      const m = /^demo-q-\d+-(.+)$/.exec(id)
      const v = m ? invented(m[1].replace(/_/g, ' ')).find((x) => x.id === id) : pool.find((x) => x.id === id)
      return v ? [v] : []
    })
  },
  async channels(ids) { return seeds.filter((s) => ids.includes(channelId(s.key))).map(toChannel) },
  async findChannel(ref) {
    const t = ref.trim().toLowerCase().replace(/^.*\//, '')
    const s = seeds.find((x) => [channelId(x.key), `@sample-${x.key}`, `sample-${x.key}`, x.title.toLowerCase()].includes(t)) ?? seeds.find((x) => t.length > 2 && x.title.toLowerCase().includes(t))
    return s ? toChannel(s) : null
  },
  async uploads(id, max = 50) {
    const s = seeds.find((x) => channelId(x.key) === id)
    return s ? uploadsOf(s).slice(0, max) : []
  },
  async chart(category) {
    return all().filter((v) => Date.now() - Date.parse(v.publishedAt) < 14 * DAY && (category !== '10' || v.isShort)).sort((a, b) => b.views! - a.views!).slice(0, 30)
  },
}

export function demoAnalytics(now = Date.now()): Analytics {
  const days = Array.from({ length: 28 }, (_, i) => {
    const d = Math.floor(now / DAY) - 28 + i
    const r = rng(`day:${d}`)
    const views = Math.round(620 + i * 9 + r() * 380 + (d % 7 === 2 || d % 7 === 3 ? 340 : 0) + (r() < 0.08 ? 1500 : 0))
    return { date: new Date(d * DAY).toISOString().slice(0, 10), views, minutes: Math.round(views * (2.3 + r())), subsGained: Math.round(views * 0.011 + r() * 4), subsLost: Math.round(r() * 4) }
  })
  const total = days.reduce((n, d) => n + d.views, 0)
  return {
    days, avgViewPct: 41.8, avgViewSec: 171,
    traffic: [['Browse features', 0.38], ['Suggested videos', 0.24], ['YouTube search', 0.19], ['Shorts feed', 0.11], ['External', 0.05], ['Channel pages', 0.03]].map(([source, p]) => ({ source: source as string, views: Math.round(total * (p as number)) })),
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export function demoThumb(id: string, title: string) {
  const r = rng(id)
  const [bg, block, ink] = [['#0f4c5c', '#f2b134', '#ffffff'], ['#f2b134', '#143642', '#143642'], ['#8c2f39', '#f4d8cd', '#ffffff'], ['#dfe7e2', '#d9481c', '#16302e'], ['#30475e', '#9ad1c4', '#ffffff'], ['#2f5d3a', '#f4e285', '#ffffff']][Math.floor(r() * 6)]
  const big = title.split(' ').filter((w) => w.length > 2).slice(-3)
  const x = 180 + r() * 60
  const shape = r() < 0.5 ? `<circle cx="${x + 60}" cy="96" r="70" fill="${block}"/>` : `<path d="M${x} 170V70l55-35 55 35v100z" fill="${block}"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="${bg}"/>${shape}<path d="M0 150q40-14 80 0t80 0 80 0 80 0v30H0z" fill="${block}" opacity=".55"/><g font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="31" fill="${ink}">${big.map((w, i) => `<text x="16" y="${50 + i * 35}">${esc(w.toUpperCase().slice(0, 11))}</text>`).join('')}</g></svg>`
}
export function demoAvatar(key: string) {
  const r = rng(`a:${key}`)
  const hue = Math.floor(r() * 360)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="hsl(${hue} 38% 34%)"/><path d="M0 ${36 + r() * 10}q16-10 32 0t32 0v30H0z" fill="hsl(${(hue + 150) % 360} 55% 68%)"/></svg>`
}
