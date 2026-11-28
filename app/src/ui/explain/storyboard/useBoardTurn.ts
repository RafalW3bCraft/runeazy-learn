import { useEffect, useRef, useState } from 'react'

export function useBoardTurn() {
  const [angle, setAngle] = useState(0)
  const [target, setTarget] = useState(0)
  const previous = useRef(0)

  useEffect(() => {
    const from = previous.current
    if (from === target) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      previous.current = target
      setAngle(target)
      return
    }
    let frame = 0
    const start = performance.now()
    const draw = (time: number) => {
      const elapsed = Math.max(0, Math.min(1, (time - start) / 280))
      const current = from + (target - from) * (1 - (1 - elapsed) ** 3)
      previous.current = current
      setAngle(current)
      if (elapsed < 1) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [target])

  return { angle, target, rotate: (delta: number) => setTarget(value => Math.max(-24, Math.min(24, value + delta))) }
}
