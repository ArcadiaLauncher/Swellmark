import type { Channel, Video } from '../shared/types.ts'
import { config } from './config.ts'
import { demoSource } from './demo.ts'
import { liveSource } from './youtube.ts'

export interface SearchOptions { order?: 'relevance' | 'viewCount'; publishedAfter?: string }
export interface Source {
  search(q: string, o?: SearchOptions): Promise<Video[]>
  videos(ids: string[]): Promise<Video[]>
  channels(ids: string[]): Promise<Channel[]>
  /** Accepts a channel ID, @handle or channel link. */
  findChannel(ref: string): Promise<Channel | null>
  uploads(channelId: string, max?: number): Promise<Video[]>
  chart(category: string, region?: string): Promise<Video[]>
}
export const source: Source = config.demo ? demoSource : liveSource
