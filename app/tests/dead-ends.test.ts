import { afterEach, describe, expect, it, vi } from 'vitest'
import { askFullScreen } from '../src/lib/fullscreen'
import { loadPrefs, savePrefs } from '../src/lib/prefs'
import { reset, storage, store } from './support/app'

/**
 * F9: dead ends and dead code. The pinned topic list is gone (it locked visitors out of the list), the
 * components nothing used are deleted, and a refused full screen leaves nothing behind.
 */
const sources = import.meta.glob(['../src/**/*.ts', '../src/**/*.tsx', '../src/**/*.css', '../../packages/*/src/**/*.ts', '../../packages/*/src/**/*.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('the pinned topic list is gone', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    reset()
  })

  it('is not in the store, the prefs, the menu or the styles', () => {
    expect('navPinned' in store.getState()).toBe(false)
    expect('setNavPinned' in store.getState()).toBe(false)
    for (const [file, text] of Object.entries(sources)) {
      expect(text.includes('navPinned') && !file.endsWith('prefs.ts'), file).toBe(false)
      expect(text, file).not.toContain('nav-pinned')
      expect(text, file).not.toContain('Pin beside the stage')
    }
  })

  it('forgets a pin and the old layout\'s choices saved by an earlier visit, and keeps the other choices', () => {
    // Changed on purpose with the redesign: the hidden panel, the log, the dock and the 3D roadmap are gone too.
    const old = { navPinned: true, panelHidden: true, logPanelOpen: true, dockOpen: false, homeView: 'road', level: 'associate' }
    const saved = storage({ layout: JSON.stringify(old) })
    for (const key of ['navPinned', 'panelHidden', 'logPanelOpen', 'dockOpen', 'homeView']) expect(key in loadPrefs(), key).toBe(false)
    expect(loadPrefs()).toMatchObject({ level: 'associate' })
    savePrefs({ last: '/learn/topic/caching/ideas' })
    expect('navPinned' in saved.prefs()).toBe(false)
  })
})

describe('the components nothing used are deleted', () => {
  it('DepthRail, RoadmapScene, StageCaption and Sidebar no longer exist, and lib/roadmap.ts stays', () => {
    const files = Object.keys(sources)
    expect(files.length).toBeGreaterThan(100)
    for (const name of ['DepthRail.tsx', 'RoadmapScene.tsx', 'StageCaption.tsx', 'Sidebar.tsx']) expect(files.some((f) => f.endsWith(`/ui/${name}`)), name).toBe(false)
    expect(files.some((f) => f.endsWith('/lib/roadmap.ts'))).toBe(true)
    for (const [file, text] of Object.entries(sources)) for (const cls of ['.depth-rail', '.stage-caption', '.sidebar']) expect(text, file).not.toContain(cls)
  })
})

describe('full screen', () => {
  it('lets the flag go when the browser has no full screen', () => {
    const refused = vi.fn()
    askFullScreen({}, refused)
    expect(refused).toHaveBeenCalledOnce()
  })

  it('lets the flag go when the browser refuses', async () => {
    const refused = vi.fn()
    askFullScreen({ requestFullscreen: () => Promise.reject(new Error('not allowed')) }, refused)
    await Promise.resolve()
    await Promise.resolve()
    expect(refused).toHaveBeenCalledOnce()
    const threw = vi.fn()
    askFullScreen(
      {
        requestFullscreen: () => {
          throw new Error('not allowed')
        },
      },
      threw,
    )
    expect(threw).toHaveBeenCalledOnce()
  })

  it('keeps it when the browser agrees', async () => {
    const refused = vi.fn()
    askFullScreen({ requestFullscreen: () => Promise.resolve() }, refused)
    await Promise.resolve()
    await Promise.resolve()
    expect(refused).not.toHaveBeenCalled()
  })
})
