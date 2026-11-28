import { Suspense, lazy, useEffect } from 'react'
import { cameraBridge } from '@runeazy/learn-engine/cameraBridge'
import { askFullScreen } from './lib/fullscreen'
import { screenNow, useAppStore } from './store/useAppStore'
import { ScreenGuard } from './ui/ErrorBoundary'
import { usePageTitle } from './ui/usePageTitle'
/** Home: Learn by topic, and Behind the screen (src/ui/explore/). */
const Explore = lazy(() => import('./ui/explore/Explore'))
const TopicFrame = lazy(() => import('./ui/frame/TopicFrame'))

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
      <h1>{error ? 'This lesson could not load' : 'Loading lesson…'}</h1>
      {error && <><p>{error.message}</p><button onClick={() => void navigate(error.route, error.options)}>Try again</button></>}
      <button onClick={() => void navigate({ home: { view: 'topics' } })}>Back to Learn</button>
    </main>
  )
  return (
    <ScreenGuard>
      <Suspense fallback={<main className="lesson-loading" role="status">Loading…</main>}>
        {name === 'home' || name === 'landing' ? <Explore /> : <TopicFrame />}
      </Suspense>
    </ScreenGuard>
  )
}
