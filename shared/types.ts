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

export interface UploadDetails {
  title: string
  description: string
  tags: string[]
  categoryId: string
  privacy: 'private' | 'unlisted' | 'public'
  publishAt?: string
  madeForKids: boolean
  syntheticMedia: boolean
  paidPromotion: boolean
  notify: boolean
}

export interface UploadRecord {
  id: string
  fileName: string
  size: number
  received: number
  status: 'uploading' | 'done' | 'failed'
  videoId: string | null
  error: string | null
  details: UploadDetails
  createdAt: string
  demo: boolean
}

export interface Status {
  demo: boolean
  scores: boolean
  youtubeKey: boolean
  /** Which keys are filled in. Never the keys themselves. */
  savedKeys: Record<'YOUTUBE_API_KEY' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET' | 'ANTHROPIC_API_KEY', boolean>
  google: { configured: boolean; connected: boolean; channelTitle: string | null }
  claude: { connected: boolean; model: string; spentUsd: number; limitUsd: number }
  quota: { search: Usage; upload: Usage; general: Usage }
  myChannelId: string | null
  uploadFolder: string
  desktop: boolean
  listening: boolean
  port: number
  claudeCommand: string | null
}
/** The installed app's own version and any newer one it found. */
export interface Update { version: string; state: 'off' | 'checking' | 'current' | 'downloading' | 'ready' | 'failed'; next: string | null; percent: number }
export interface Usage { used: number; limit: number }
