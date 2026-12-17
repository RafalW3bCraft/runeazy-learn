import '../../styles/tailwind.css'
import '../../styles/tokens.css'
import '../../styles/base.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { isStudioPath, STUDIO_OPEN } from '../../lib/coursesPath'
import CoursePage from './CoursePage'
import StudioPage from './StudioPage'

// The player and the studio: pages of their own, like the checkout case: no stage, no topic frame. The splash in index.html is replaced at once.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {STUDIO_OPEN && isStudioPath(location.pathname) ? <StudioPage /> : <CoursePage />}
  </StrictMode>,
)
