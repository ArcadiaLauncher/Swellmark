import { useSyncExternalStore } from 'react'
import { go } from './lib.ts'

/** The video being worked on. Shared by Workshop, Thumbnail and Upload, and kept on this computer until it is cleared. */
export interface DraftState { topic: string; keyword: string; audience: string; title: string; description: string; tags: string; script: string; thumb: File | null }
const empty: DraftState = { topic: '', keyword: '', audience: '', title: '', description: '', tags: '', script: '', thumb: null }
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
export const splitTags = (s: string) => [...new Set(s.split(/[,\n]/).map((t) => t.trim()).filter(Boolean))]
