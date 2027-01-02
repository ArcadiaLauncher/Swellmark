export interface Video {
  id: string
  title: string
  description: string
  tags: string[]
  channelId: string
  channelTitle: string
  publishedAt: string
  durationSec: number
  /** YouTube gives no reliable Shorts flag, so this means "3 minutes or shorter". */
  isShort: boolean
  views: number | null
  likes: number | null
  comments: number | null
  thumb: string
  hd: boolean
  captions: boolean
}

export interface Channel {
  id: string
  title: string
  handle: string
  description: string
  thumb: string
  subs: number | null
  views: number | null
  videoCount: number | null
  createdAt: string
  uploads: string
}

export interface CheckItem {
  id: string
  label: string
  ok: boolean
  detail: string
  fix: string
  weight: number
}

export interface Checklist { score: number; items: CheckItem[] }

/** Swellmark's own numbers. Never from YouTube, and labelled that way on screen. */
export interface VideoScores {
  viewsPerHour: number | null
  recentPerHour: number | null
  engagementPct: number | null
  usualViews: number | null
  multiple: number | null
  sample: number
}

export interface ScoredVideo extends Video { scores: VideoScores | null }

export interface KeywordScores {
  demand: number
  competition: number
  overall: number
  medianViewsPerDay: number
  bigChannelShare: number
  exactTitleShare: number
  sample: number
}

export interface RelatedTerm { term: string; videos: number; medianViews: number | null }

export interface KeywordReport {
  query: string
  scores: KeywordScores | null
  related: RelatedTerm[]
  videos: Video[]
  fetchedAt: string
  saved: boolean
}

export interface TimeSlot { day: number; block: number; count: number; index: number | null }
export interface BestTime { slots: TimeSlot[]; best: TimeSlot[]; sample: number; timeZone: string; confident: boolean }

export interface Finding { id: string; title: string; ok: boolean; evidence: string; next: string; weight: number }
export interface Audit { score: number; findings: Finding[]; sample: number }

export interface Analytics {
  days: { date: string; views: number; minutes: number; subsGained: number; subsLost: number }[]
  traffic: { source: string; views: number }[]
  avgViewPct: number
  avgViewSec: number
}

export interface Status {
  demo: boolean
  scores: boolean
  youtubeKey: boolean
  /** Which keys are filled in. Never the keys themselves. */
  savedKeys: Record<'YOUTUBE_API_KEY' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET' | 'ANTHROPIC_API_KEY' | 'TIKTOK_CLIENT_KEY' | 'TIKTOK_CLIENT_SECRET' | 'BUFFER_API_KEY', boolean>
  /** project is the number of the user's Google Cloud project, for links that open the right one. */
  google: { configured: boolean; connected: boolean; channelTitle: string | null; project: string | null }
  /** stats: whether the user's TikTok sign-in shares their numbers. */
  tiktok: { configured: boolean; connected: boolean; name: string | null; stats: boolean }
  /** Buffer posts to TikTok for the user. */
  buffer: { configured: boolean }
  /** Who writes in the workshop, answers in the coach and reviews thumbnails. */
  ai: 'qwen' | 'claude'
  claude: { connected: boolean; model: string; spentUsd: number; limitUsd: number }
  quota: { search: Usage; general: Usage; upload: Usage }
  myChannelId: string | null
  uploadFolder: string
  desktop: boolean
  listening: boolean
  port: number
  claudeCommand: string | null
}
/** closed: Ollama is installed but not running, so it is started when needed. */
export interface QwenState { state: 'ready' | 'closed' | 'no_model' | 'missing'; model: string | null; loaded: boolean; /** The model that can look at pictures. */ eyes: string | null; eyesLoaded: boolean }
/** How picking up a copied or downloaded key is going. Never the key itself. */
export interface Catch { state: 'off' | 'waiting' | 'checking' | 'saved' | 'failed'; want: 'google' | 'youtube' | 'claude' | null; message: string | null }
/** The installed app's own version and any newer one it found. */
export interface Update { version: string; state: 'off' | 'checking' | 'current' | 'downloading' | 'ready' | 'failed'; next: string | null; percent: number }
export interface Usage { used: number; limit: number }

/** One of the user's own public TikToks. */
export interface TikTokVideo extends ScoredVideo { url: string; shares: number | null }
/** TikTok gives totals only, so Swellmark notes them once a day to show how they change. views: all views on the newest 100 public videos. Null on days from before 0.11. */
export interface GrowthDay { date: string; followers: number; likes: number | null; views: number | null }
export interface TikTokAccount { name: string; avatar: string; followers: number | null; likes: number | null; videoCount: number | null; videos: TikTokVideo[]; days: GrowthDay[]; fetchedAt: string }
export interface PostTotals { posts: number; views: number; likes: number; comments: number; shares: number }

export interface SavedTikTok { id: string; author: string; url: string; note: string; savedAt: string }
export type PostSite = 'youtube' | 'tiktok'
/** Where a post can go: the signed-in YouTube channel, or a TikTok connected in Buffer. ready is false when it has to be connected again. */
export interface PostAccount { id: string; site: PostSite; organization: string; name: string; ready: boolean }
export interface YouTubeDetails { title: string; categoryId: string; privacy: 'private' | 'unlisted' | 'public'; madeForKids: boolean; notify: boolean; tags?: string[] }
/** A posted video. posting: Buffer is being asked, once. publishing: YouTube or Buffer has it, and it goes out now or at the time in "at". */
export interface Post {
  id: string
  site: PostSite
  /** Sent straight to YouTube. Missing on TikToks, and on YouTube posts from 0.10, which went through Buffer. */
  direct?: boolean
  fileName: string
  size: number
  received: number
  /** The TikTok caption or YouTube description. */
  text: string
  youtube?: YouTubeDetails
  at: string | null
  account: { id: string; name: string }
  status: 'uploading' | 'posting' | 'publishing' | 'posted' | 'failed' | 'cancelled'
  error: string | null
  link: string | null
  /** The user posted it themself after TikTok refused it from Buffer. */
  byHand?: boolean
  /** Only in lists: nothing has come in for this upload for a while, so it probably stopped. */
  stopped?: boolean
  createdAt: string
}

export interface Voice { id: string; name: string; about: string; needsPack: boolean }
export interface Voiceover { name: string; size: number; at: string }
export interface VoiceState { open: boolean; pack: 'ready' | 'downloading' | 'missing'; voices: Voice[]; files: Voiceover[]; folder: string }
