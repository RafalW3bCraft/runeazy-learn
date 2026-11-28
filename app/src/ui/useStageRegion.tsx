import { useEffect, useSyncExternalStore, type RefObject } from 'react'
import { followBox, registerStageRegion, showsRegions, stageRegion, subscribeStageRegion } from '@runeazy/learn-engine/lib/stageRegion'

/**
 * Registers an element as the stage region: the rectangle of the window the layout leaves free for the 3D
 * stage. Every stage then frames its system inside it and glides when it moves or changes size. It follows the
 * element's size and position, whatever changes them, once a frame for as long as it is mounted.
 * When several are mounted, the one mounted last counts.
 */
export function useStageRegion(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const region = registerStageRegion()
    const stop = followBox(() => el.getBoundingClientRect(), region.set)
    return () => {
      stop()
      region.remove()
    }
  }, [ref])
}

/** With `?regions=1` in the address: a dashed outline round the registered region. Draws nothing otherwise. */
export function RegionOutline() {
  const region = useSyncExternalStore(subscribeStageRegion, stageRegion, stageRegion)
  if (!region || typeof window === 'undefined' || !showsRegions(window.location.search)) return null
  return (
    <div
      className="stage-region-outline"
      aria-hidden
      style={{
        position: 'fixed',
        left: region.left,
        top: region.top,
        width: region.width,
        height: region.height,
        outline: '2px dashed #e5484d',
        outlineOffset: -2,
        pointerEvents: 'none',
        zIndex: 1000,
      }}
    />
  )
}
