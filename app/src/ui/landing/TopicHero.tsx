import { lazy, Suspense, useEffect, useState } from 'react'
import { StageLoading } from '../Loading'
const LiveSystem = lazy(() => import('./LiveSystem').then((module) => ({ default: module.LiveSystem })))

const TOPICS = ['caching', 'load-balancer', 'dns', 'message-queues']

/**
 * After the page has painted, and the browser is idle or a second has passed. Setting up the live system (three.js,
 * the simulation and its lesson) holds the main thread for a few hundred milliseconds; started with the page, it held
 * back the frame that draws the subjects and their heading, the page's largest content.
 */
function afterFirstPaint(run: () => void) {
  let idle: number | undefined
  let timer: number | undefined
  const frame = requestAnimationFrame(() => {
    // Safari before 18 has no requestIdleCallback: a task after the frame does.
    if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(run, { timeout: 1000 })
    else timer = setTimeout(run, 0) as unknown as number
  })
  return () => {
    cancelAnimationFrame(frame)
    if (idle !== undefined) cancelIdleCallback(idle)
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** A fixed-camera preview of a different live system every twenty seconds. */
export function TopicHero() {
  const [index, setIndex] = useState(0)
  const [start, setStart] = useState(false)
  useEffect(() => afterFirstPaint(() => setStart(true)), [])
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % TOPICS.length)
    }, 20000)
    return () => clearInterval(timer)
  }, [])
  const waiting = <StageLoading label="Loading system animation" />
  if (!start) return waiting
  return (
    <Suspense fallback={waiting}>
      <LiveSystem key={TOPICS[index]} topic={TOPICS[index]} quiet interactive={false} />
    </Suspense>
  )
}
