export type Theme = 'system' | 'light' | 'dark'
export const getTheme = (): Theme => { try { return (localStorage.getItem('theme') as Theme) || 'system' } catch { return 'system' } }
export function setTheme(t: Theme) {
  try { localStorage.setItem('theme', t) } catch { /* private window: applies for this visit only */ }
  if (t === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = t
}
setTheme(getTheme())
