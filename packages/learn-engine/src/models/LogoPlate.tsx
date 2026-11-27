import { useMemo } from 'react'
import * as THREE from 'three'
import type { Vec3 } from '../types'
import { getTech } from '../tech'
import { STAGE } from '../theme'
import { useStage } from '../host'

const SIZE = 256
const cache = new Map<string, THREE.MeshBasicMaterial>()

/**
 * The product's mark printed on a part, as a stamp in the drawing's ink (DESIGN.md 5: hue belongs to messages and
 * status; the brand colour is kept for the logo tile on the part's label). A rounded plate a shade darker than the
 * top face, an ink ring, and the glyph in ink. One per product, ink and plate colour.
 */
function plateMaterial(id: string, ink: string, plate: string) {
  const key = `${id}|${ink}|${plate}`
  const cached = cache.get(key)
  if (cached) return cached
  const tech = getTech(id)
  if (!tech) return null

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const g = canvas.getContext('2d')!
  g.fillStyle = plate
  g.strokeStyle = ink
  g.lineWidth = SIZE * 0.035
  g.beginPath()
  g.roundRect(10, 10, SIZE - 20, SIZE - 20, SIZE * 0.24)
  g.fill()
  g.stroke()
  // Glyph: simple-icons paths use a 24×24 box.
  const pad = SIZE * 0.25
  const s = (SIZE - pad * 2) / 24
  g.translate(pad, pad)
  g.scale(s, s)
  g.fillStyle = ink
  g.fill(new Path2D(tech.path))

  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.4, toneMapped: false })
  cache.set(key, material)
  return material
}

/** The product's logo, printed flat on a model in the drawing's ink. `ink` and `plate` override the sheet's (a failed part). */
export function LogoPlate({
  tech,
  position,
  rotation = [0, 0, 0],
  size = 0.5,
  ink,
  plate,
}: {
  tech: string | undefined
  position: Vec3
  rotation?: Vec3
  size?: number
  ink?: string
  plate?: string
}) {
  const colors = STAGE[useStage((s) => s.theme)]
  const material = useMemo(() => (tech ? plateMaterial(tech, ink ?? colors.ink, plate ?? colors.faces[1]) : null), [tech, ink, plate, colors])
  if (!material) return null
  return (
    <mesh position={position} rotation={rotation} material={material} dispose={null}>
      <planeGeometry args={[size, size]} />
    </mesh>
  )
}
