import './styles/tailwind.css'
import './styles/index.css'
// The engine's host (its store, lessons and workers), before anything draws the stage.
import './lib/stageHost'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App, { preloadFirstScreen } from './App'
import { followAddress } from './lib/address'
import { runTeacher } from './lib/teacher'
import { runTopic } from './lib/topic'
import { finishSplash } from './lib/splash'
import { ScreenGuard } from './ui/ErrorBoundary'

// The address says where the visit starts. It is applied before the first render, so a link straight to a topic
// never draws the home page first; from then on the address bar and what is on screen follow each other.
followAddress()
// What plays in a topic moves on by itself, things to try tick themselves and the playback keys work, whichever
// screens are drawn.
runTopic()
runTeacher()
// The first screen's code, before the first render: the page then draws whole in one go, not a fallback first. The
// splash stays meanwhile, for at least a moment on the first page of a visit, then fades (lib/splash.ts).
await Promise.all([preloadFirstScreen(), finishSplash()])

// The app's own guard keeps the top bar when a screen fails; this one catches whatever fails outside it (the top bar,
// the landing page), so the page is never left blank.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ScreenGuard>
      <App />
    </ScreenGuard>
  </StrictMode>,
)
