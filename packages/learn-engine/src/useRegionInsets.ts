import { useEffect, useState, useSyncExternalStore } from 'react'
import { useThree } from '@react-three/fiber'
import { NO_INSETS, canvasBox, followBox, regionInsets, stageRegion, subscribeStageRegion, type Box, type Insets } from './lib/stageRegion'

/**
 * Used inside a <Canvas>: how much of each edge of this canvas lies outside the layout's stage region, in CSS
 * pixels of the canvas. NO_INSETS (the very object) while no region is registered. The same object until a
 * number changes, so it can be read field by field in effect dependencies.
 */
export function useRegionInsets(): Insets {
  const region = useSyncExternalStore(subscribeStageRegion, stageRegion, stageRegion)
  const gl = useThree((s) => s.gl)
  const width = useThree((s) => s.size.width)
  const height = useThree((s) => s.size.height)
  // Where the canvas is drawn, followed while a region is registered: the canvas moving without resizing (a
  // scroll, something beside it opening, a transition) also counts.
  const [drawn, setDrawn] = useState<Box | null>(null)
  useEffect(() => {
    if (!region) return
    return followBox(() => gl.domElement.getBoundingClientRect(), setDrawn)
  }, [region, gl])
  const [insets, setInsets] = useState<Insets>(NO_INSETS)
  useEffect(() => {
    const next = region ? regionInsets(canvasBox(drawn ?? gl.domElement.getBoundingClientRect(), width, height), region) : NO_INSETS
    // NO_INSETS itself means "no region" (Labels tells the two apart), so it is always kept as given.
    setInsets((was) => (next !== NO_INSETS && was !== NO_INSETS && was.top === next.top && was.right === next.right && was.bottom === next.bottom && was.left === next.left ? was : next))
  }, [region, gl, width, height, drawn])
  return insets
}
