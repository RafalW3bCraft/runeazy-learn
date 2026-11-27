import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { StageColors } from './theme'

const VERTEX = /* glsl */ `
  varying vec2 vFloor;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vFloor = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

/** One thin line at every whole step of the floor, the same weight everywhere, a pixel wide at any zoom. */
const FRAGMENT = /* glsl */ `
  uniform vec3 uInk;
  uniform float uStrength;
  varying vec2 vFloor;

  void main() {
    // Distance to the nearest grid line, measured in screen pixels.
    vec2 px = abs(fract(vFloor - 0.5) - 0.5) / fwidth(vFloor);
    float line = 1.0 - min(min(px.x, px.y), 1.0);
    float alpha = line * uStrength;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(uInk, alpha);
  }
`

/**
 * The floor of the stage, drawn like the paper of a technical drawing: a regular grid of very
 * faint thin lines in the drawing's one ink colour, across the whole view. Seen from the fixed
 * diagonal camera it reads as diamonds. Nothing on it moves or lights up; it is there to give
 * the parts a ground to stand on and a sense of scale, and otherwise to stay out of the way.
 */
export function StageFloor({ colors }: { colors: StageColors }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: { uInk: { value: new THREE.Color() }, uStrength: { value: 0.12 } },
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  useEffect(() => {
    material.uniforms.uInk.value.set(colors.ink)
    material.uniforms.uStrength.value = colors.grid
  }, [material, colors])

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.003, 0]} material={material}>
      <planeGeometry args={[400, 400]} />
    </mesh>
  )
}
