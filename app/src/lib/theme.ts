// The visitor's theme: saved, applied to the page. The stage's own colours, and the Theme type, are the engine's.
import type { Theme } from '@runeazy/learn-engine/theme'

export * from '@runeazy/learn-engine/theme'

/**
 * The theme to start in: the visitor's saved choice, else dark (the server room), whatever the system prefers.
 * index.html sets the same before the first paint, so this only agrees with it.
 */
export function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem('theme')
    if (saved === 'light' || saved === 'dark') return saved
    return 'dark'
  } catch {
    return 'dark'
  }
}

/** Switches the sheet and remembers the choice. */
export function applyTheme(theme: Theme) {
  try {
    document.documentElement.dataset.theme = theme
    document.documentElement.classList.toggle('dark', theme === 'dark') // shadcn's dark mode (Tailwind's dark: variant)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0a0b12' : '#f5f6fa')
    localStorage.setItem('theme', theme)
  } catch {
    // No DOM (tests) or storage blocked: the sheet simply is not remembered.
  }
}
