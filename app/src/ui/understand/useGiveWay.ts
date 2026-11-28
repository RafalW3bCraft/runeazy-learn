import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * How much gives way (0 to `most`) so the words fit their box (DESIGN.md 2, in a laptop window most often): one more
 * level each time the box `ref` is still too tall after drawing. The levels are the screen's own classes (is-tight-N):
 * the idea gives up room, then "to scale", then the scene counts; an example gives up room, then the long real
 * output. Measured again when the box changes size; back to nothing given way for another place (`place`).
 */
export function useGiveWay(place: string, most = 3) {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState({ place, level: 0, size: 0 })
  const level = state.place === place ? state.level : 0
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (state.place !== place) return setState({ place, level: 0, size: state.size })
    if (level < most && el.scrollHeight > el.clientHeight + 1) setState({ place, level: level + 1, size: state.size })
  })
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let last = el.clientHeight
    const ro = new ResizeObserver(() => {
      if (Math.abs(el.clientHeight - last) < 1) return
      last = el.clientHeight
      setState((s) => ({ ...s, level: 0, size: last }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, level }
}
