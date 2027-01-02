import { useSyncExternalStore } from 'react'
import { go } from './lib.ts'

/** The video being worked on. Shared by Workshop, Thumbnail and Upload, and kept on this computer until it is cleared. */
export interface DraftState { topic: string; keyword: string; audience: string; title: string; description: string; tags: string; script: string; short: boolean; thumb: File | null }
const empty: DraftState = { topic: '', keyword: '', audience: '', title: '', description: '', tags: '', script: '', short: false, thumb: null }
let state = empty
try { state = { ...empty, ...JSON.parse(localStorage.getItem('draft') ?? '{}'), thumb: null } } catch { /* start fresh */ }
const listeners = new Set<() => void>()
export function setDraft(p: Partial<DraftState>) {
  state = { ...state, ...p }
  try { localStorage.setItem('draft', JSON.stringify({ ...state, thumb: null })) } catch { /* memory only */ }
  listeners.forEach((f) => f())
}
export const getDraft = () => state
/** Opens the Workshop with an idea from another page. */
export const planVideo = (topic: string, keyword = '') => { setDraft({ topic, keyword }); go('/workshop') }
export const planLike = (v: { title: string; channelTitle: string }) => planVideo(`My own take on "${v.title}" by ${v.channelTitle}. What I will do differently: `)
export const clearDraft = () => setDraft(empty)
export const useDraft = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => state)
/** YouTube details from a TikTok caption: its words become the title, or the first sentence of them, and its hashtags the tags. */
export function fromCaption(caption: string) {
  const words = caption.replace(/#[\p{L}\p{N}_]+/gu, ' ').replace(/\s+/g, ' ').trim()
  const title = words.length <= 100 ? words : /^.{20,99}?[.!?](?=\s)/.exec(words)?.[0] ?? words.slice(0, 100).replace(/\s+\S*$/, '')
  return { title, description: caption, tags: (caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.slice(1)).join(', ') }
}
export const splitTags = (s: string) => [...new Set(s.split(/[,\n]/).map((t) => t.trim()).filter(Boolean))]
