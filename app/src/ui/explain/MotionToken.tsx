import { useEffect, useRef } from 'react'
import type { Tone } from '@runeazy/learn-content/lessons/explain/spec'

/** One learner-triggered pass. SVG paths and tokens share coordinates even as the canvas resizes. */
export function MotionToken({ path, delay = 0, packet = false, tone }: { path: string; delay?: number; packet?: boolean; tone?: Tone }) {
  const show = useRef<SVGSetElement>(null)
  const move = useRef<SVGAnimateMotionElement>(null)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    show.current?.beginElementAt?.(delay)
    move.current?.beginElementAt?.(delay)
  }, [delay])
  return <g className="lesson-motion-token" data-tone={tone} visibility="hidden" aria-hidden="true">
    <set ref={show} attributeName="visibility" to="visible" begin="indefinite" dur="960ms" />
    <animateMotion ref={move} path={path} dur="960ms" begin="indefinite" />
    {packet ? <>
      <rect x="-12" y="-8" width="24" height="16" rx="4" className="vs-packet" />
      <path d="M-6 -2h12m-12 4h8" className="vs-packet-lines" />
    </> : <circle r="6" />}
  </g>
}
