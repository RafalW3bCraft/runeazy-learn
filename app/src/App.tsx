import { Suspense, lazy, useEffect, type ComponentType } from 'react'
import { cameraBridge } from '@runeazy/learn-engine/cameraBridge'
import { askFullScreen } from './lib/fullscreen'
import { useHomeView } from './lib/homePlace'
import { loadSoftware } from './lib/softwareLoad'
import { screenNow, useAppStore } from './store/useAppStore'
import { ScreenGuard } from './ui/ErrorBoundary'
import { Loading } from './ui/Loading'
import { usePageTitle } from './ui/usePageTitle'
/**
 * A screen loaded on demand that can also be loaded ahead. Once loaded, lazy's first read gets a result that is already
 * settled, so React draws the screen in that render. Without it the first visit shows the fallback while the screen
 * downloads, and React then keeps the fallback up until 300 ms after it first showed (its rule against flicker): the
 * Learn page sat finished but undrawn for a quarter of a second.
 */
function screen<T extends ComponentType>(load: () => Promise<{ default: T }>) {
  let loaded: { default: T } | undefined
  const Component = lazy(() => (loaded ? ({ then: (done: (m: { default: T }) => void) => done(loaded!) } as unknown as Promise<{ default: T }>) : load()))
  return { Component, preload: () => load().then((m) => void (loaded = m)) }
}

/** Home: Learn by topic, and Behind the screen (src/ui/explore/). */
const home = screen(() => import('./ui/explore/Explore'))
const topic = screen(() => import('./ui/frame/TopicFrame'))
const Explore = home.Component
const TopicFrame = topic.Component

/**
 * Loads the screen the visit opens on, before the first render (bootstrap.tsx), so the first render draws it rather
 * than a fallback. The splash in index.html shows meanwhile. A failed download is left to the render to report.
 */
export function preloadFirstScreen() {
  const name = screenNow(useAppStore.getState())
  if (name !== 'home' && name !== 'landing') return topic.preload().catch(() => {})
  // A Tools, Internals or Build a cloud page also needs the software data, which the Learn page goes without.
  const software = name === 'home' && useHomeView.getState().view.view === 'software' ? loadSoftware() : undefined
  return Promise.all([home.preload(), software]).catch(() => {})
}

/**
 * The app: the landing page (outside the frame, as it always was), or the frame that fits the screen on show
 * (screenNow): home in HomeFrame, the design canvas in CanvasFrame, every topic step in AppFrame, and any of them in
 * PhoneFrame below 600 px. The screen modules (src/ui/screens/) fill the frame's regions.
 */
export default function App() {
  const name = useAppStore(screenNow)
  const fullStage = useAppStore((s) => s.fullStage)
  const setFullStage = useAppStore((s) => s.setFullStage)
  const loading = useAppStore((s) => s.loadingLesson)
  const error = useAppStore((s) => s.lessonLoadError)
  const navigate = useAppStore((s) => s.navigate)
  usePageTitle()

  // Full screen: the window goes full screen. Where the browser cannot or will not, the flag is let go again
  // at once. Esc, or leaving the browser's full screen, undoes it.
  useEffect(() => {
    if (fullStage) askFullScreen(document.documentElement, () => setFullStage(false))
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
  }, [fullStage, setFullStage])
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFullStage(false)
    }
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const state = useAppStore.getState()
      const walking = state.mode === 'walkthrough'
      if (e.key === '+' || e.key === '=') {
        if (walking) state.setAutoFocus(false)
        cameraBridge.zoomBy(1.3)
      } else if (e.key === '-' || e.key === '_') {
        if (walking) state.setAutoFocus(false)
        cameraBridge.zoomBy(1 / 1.3)
      } else if (e.key === '0') {
        if (walking) state.setAutoFocus(false)
        cameraBridge.fitAll()
      } else if ((e.key === 'a' || e.key === 'A') && walking) {
        state.setAutoFocus(!state.autoFocus)
        if (!state.autoFocus) cameraBridge.fit()
      }
      if (e.key === 'Escape') setFullStage(false)
      else if (e.key === 'f' || e.key === 'F') setFullStage(!useAppStore.getState().fullStage)
    }
    document.addEventListener('fullscreenchange', onChange)
    addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      removeEventListener('keydown', onKey)
    }
  }, [setFullStage])

  if (loading || error) return (
    <main className="lesson-loading" aria-busy={Boolean(loading)}>
      {error ? <><h1>This lesson could not load</h1><p>{error.message}</p><button onClick={() => void navigate(error.route, error.options)}>Try again</button></> : <Loading label="Loading lesson…" />}
      <button onClick={() => void navigate({ home: { view: 'topics' } })}>Back to Learn</button>
    </main>
  )
  return (
    <ScreenGuard>
      <Suspense fallback={<main><Loading /></main>}>
        {name === 'home' || name === 'landing' ? <Explore /> : <TopicFrame />}
      </Suspense>
    </ScreenGuard>
  )
}
