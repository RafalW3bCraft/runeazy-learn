import { memo, useMemo } from 'react'
import { Line } from '@react-three/drei'
import type { Vec3 } from './types'

const Y = 0.02
/** Connections stop short of the parts they join, so the line never runs under a model. */
const INSET = 0.95

/**
 * The connection between two parts: a fine dashed line on the floor.
 * `cut` draws it in the failure's colour with a break in the middle. The colours are the stage palette's (lib/theme STAGE). It never changes while a
 * message travels (the message draws its own trail), so it is built once.
 */
export const Edge = memo(function Edge({ from, to, cut, color = '#7a8596', cutColor = '#df3340' }: { from: Vec3; to: Vec3; cut?: boolean; color?: string; cutColor?: string }) {
  const segments = useMemo(() => {
    const dx = to[0] - from[0]
    const dz = to[2] - from[2]
    const length = Math.hypot(dx, dz) || 1
    const at = (d: number): Vec3 => [from[0] + (dx / length) * d, Y, from[2] + (dz / length) * d]
    const a = Math.min(INSET, length * 0.3)
    const whole: [Vec3, Vec3][] = [[at(a), at(length - a)]]
    const broken: [Vec3, Vec3][] = [
      [at(a), at(length / 2 - 0.35)],
      [at(length / 2 + 0.35), at(length - a)],
    ]
    return cut ? broken : whole
  }, [from, to, cut])

  return (
    <>
      {segments.map((points, i) => (
        <Line key={i} points={points} color={cut ? cutColor : color} lineWidth={1.5} dashed dashSize={0.16} gapSize={0.12} />
      ))}
    </>
  )
})
