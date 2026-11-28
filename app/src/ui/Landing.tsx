import { useEffect } from 'react'
import { landingCounts } from '../lib/landing'
import { createPortal } from 'react-dom'
import { CalmLanding } from './landing/CalmLanding'
import { LandingTop } from './landing/LandingTop'

/**
 * The landing page (#/welcome), calm: the live Caching system and one Start (Continue for a returning visitor), how
 * it works in three short cards, the ten parts, and Start again (CalmLanding).
 *
 * It is drawn outside the frame, as it always was (a portal on the body).
 */
export default function Landing() {
  useEffect(() => {
    // The page scrolls as a document (landing.css html.is-page), on the paper of body.lp.
    document.documentElement.classList.add('is-page')
    document.body.classList.add('lp')
    scrollTo(0, 0)
    return () => {
      document.documentElement.classList.remove('is-page')
      document.body.classList.remove('lp')
    }
  }, [])
  return createPortal(
    <div className="lp-page">
      <LandingTop />
      <CalmLanding />
      <p className="foot">
        <span>RunEazy</span>
        <span>{landingCounts().topics} topics of system design</span>
        <span>Keyboard: Tab moves between controls, / or Cmd K searches</span>
      </p>
    </div>,
    document.body,
  )
}
