import { lazy, Suspense, useEffect, useState } from 'react'
const LiveSystem = lazy(() => import('./LiveSystem').then((module) => ({ default: module.LiveSystem })))

const TOPICS = ['caching', 'load-balancer', 'dns', 'message-queues']

/** A fixed-camera preview of a different live system every twenty seconds. */
export function TopicHero() {
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % TOPICS.length)
    }, 20000)
    return () => clearInterval(timer)
  }, [])
  return <Suspense fallback={<div className="hero-loading" aria-label="Loading system animation" />}><LiveSystem key={TOPICS[index]} topic={TOPICS[index]} quiet interactive={false} /></Suspense>
}
