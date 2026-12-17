import '../../styles/tailwind.css'
import '../../styles/tokens.css'
import '../../styles/base.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import CoursePage from './CoursePage'

// A page of its own, like the checkout case: no stage, no topic frame. The splash in index.html is replaced at once.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CoursePage />
  </StrictMode>,
)
