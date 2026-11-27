import { useEffect, useMemo, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { MessageKind } from './types'
import { simBridge } from './sim/bridge'
import { kindOfColour } from './stage/KeyItem'
import { MESSAGE, STAGE } from './theme'
import { useStage } from './host'

const MAX_TAGS = 8
/** How far above its packet a tag floats, in world units. */
const LIFT = 0.45
/** Most packets drawn at once (the simulation keeps far fewer). */
const MAX_PACKETS = 400
/** The size of a message token on screen, in CSS pixels (stage.css .tok is 16 with its outline). */
export const TOKEN_PX = 15

export type TagRefs = RefObject<(HTMLElement | null)[]>

/** The order of the kinds in the shader's `kind` attribute. */
export const KIND_INDEX: Record<MessageKind, number> = { request: 0, answer: 1, slow: 2, background: 3, failed: 4 }

const kinds = new Map<number, MessageKind>()
const hex2 = (v: number) =>
  Math.round(Math.min(1, Math.max(0, v)) ** (1 / 2.2) * 255)
    .toString(16)
    .padStart(2, '0')

/**
 * The kind a live packet stands for, from its colour (linear r, g, b as the simulation sends them): the scene's
 * legend colours map to kinds by hue (kindOfColour). Remembered per colour, so it costs nothing per frame.
 */
export function kindOfLinear(r: number, g: number, b: number): MessageKind {
  const key = (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255)
  let kind = kinds.get(key)
  if (!kind) {
    kind = kindOfColour(`#${hex2(r)}${hex2(g)}${hex2(b)}`)
    kinds.set(key, kind)
  }
  return kind
}

const VERTEX = /* glsl */ `
  attribute float kind;
  attribute float size;
  attribute vec3 tint;
  varying float vKind;
  varying vec3 vTint;
  uniform float uPx;
  void main() {
    vKind = kind;
    vTint = tint;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uPx * size;
  }
`

/**
 * The five message shapes of DESIGN.md 5, each outlined in ink, drawn in one pass: a full circle (request, ink with a
 * paper rim), a square (answer), a triangle (slow path), a ring with a paper centre (background work) and a cross
 * with an ink halo (failed). Distances are in the sprite's own units (0 to 1 across); `uLine` is the outline width.
 */
const FRAGMENT = /* glsl */ `
  varying float vKind;
  varying vec3 vTint;
  uniform vec3 uInk;
  uniform vec3 uPaper;
  uniform float uLine;
  uniform float uAa;

  float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
  float tri(vec2 p) {
    // An upright equilateral triangle, centred a little low, apex at the top.
    p.y += 0.1;
    const float k = 1.7320508;
    p.x = abs(p.x) - 0.46;
    p.y = p.y + 0.46 / k;
    if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
    p.x -= clamp(p.x, -0.92, 0.0);
    return -length(p) * sign(p.y);
  }
  float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    p.y = -p.y;
    int k = int(vKind + 0.5);
    vec3 col;
    float alpha;
    if (k == 4) {
      // Failed: an ink halo, then the red cross.
      float d = min(seg(p, vec2(-0.3, -0.3), vec2(0.3, 0.3)), seg(p, vec2(-0.3, 0.3), vec2(0.3, -0.3)));
      float halo = 1.0 - smoothstep(0.19 - uAa, 0.19 + uAa, d);
      float bar = 1.0 - smoothstep(0.1 - uAa, 0.1 + uAa, d);
      col = mix(uInk, vTint, bar);
      alpha = halo;
    } else {
      float d;
      if (k == 1) d = box(p, vec2(0.38), 0.07);
      else if (k == 2) d = tri(p);
      else d = length(p) - 0.42;
      float fill = 1.0 - smoothstep(-uLine - uAa, -uLine + uAa, d);
      float shape = 1.0 - smoothstep(-uAa, uAa, d);
      // A request is ink, so its rim is paper; every other kind has an ink rim.
      vec3 rim = k == 0 ? uPaper : uInk;
      col = mix(rim, vTint, fill);
      if (k == 3) {
        // Background work: a paper centre with its own ink ring.
        float c = length(p);
        float hole = 1.0 - smoothstep(0.15 - uAa, 0.15 + uAa, c);
        float holeRim = 1.0 - smoothstep(0.15 + uLine - uAa, 0.15 + uLine + uAa, c);
        col = mix(col, uInk, holeRim);
        col = mix(col, uPaper, hole);
      }
      alpha = shape;
    }
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(col, alpha);
  }
`

/** The sheet's paper under the drawing (tokens.css --paper-0), the rim of a request token. */
const PAPER = { light: '#f5f6fa', dark: '#0a0b12' } as const

/**
 * The live system's messages as the five shapes (DESIGN.md 5 and 12.5): one sprite per packet the simulation sends,
 * all in one draw, a fixed size on screen at any zoom, each in its kind's colour on this sheet with an ink outline.
 * The kind comes from the packet's legend colour. (The simulation's own spheres are kept out of sight by the Scene.)
 */
export function LivePackets() {
  const theme = useStage((s) => s.theme)
  const dpr = useThree((s) => s.viewport.dpr)
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PACKETS * 3), 3))
    g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(MAX_PACKETS), 1))
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(MAX_PACKETS), 1))
    g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(MAX_PACKETS * 3), 3))
    g.setDrawRange(0, 0)
    return g
  }, [])
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uInk: { value: new THREE.Color() },
          uPaper: { value: new THREE.Color() },
          uPx: { value: TOKEN_PX },
          uLine: { value: 0.1 },
          uAa: { value: 0.04 },
        },
      }),
    [],
  )
  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material])
  // The shader writes its colours as they are given, so they are passed in the sheet's own (sRGB) values.
  const tints = useMemo(() => {
    const m = MESSAGE[theme]
    const out = {} as Record<MessageKind, THREE.Color>
    for (const k of Object.keys(m) as MessageKind[]) out[k] = new THREE.Color().setStyle(m[k], THREE.LinearSRGBColorSpace)
    return out
  }, [theme])
  useEffect(() => {
    material.uniforms.uInk.value.setStyle(STAGE[theme].ink, THREE.LinearSRGBColorSpace)
    material.uniforms.uPaper.value.setStyle(PAPER[theme], THREE.LinearSRGBColorSpace)
    material.uniforms.uPx.value = TOKEN_PX * dpr
    material.uniforms.uLine.value = 1.5 / TOKEN_PX
    material.uniforms.uAa.value = 0.7 / TOKEN_PX
  }, [material, theme, dpr])

  useFrame(() => {
    const frame = simBridge.current?.frame
    const count = Math.min(frame?.count ?? 0, MAX_PACKETS)
    geometry.setDrawRange(0, count)
    if (!frame || !count) return
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute
    const kind = geometry.getAttribute('kind') as THREE.BufferAttribute
    const size = geometry.getAttribute('size') as THREE.BufferAttribute
    const tint = geometry.getAttribute('tint') as THREE.BufferAttribute
    ;(pos.array as Float32Array).set(frame.positions.subarray(0, count * 3))
    const k = kind.array as Float32Array
    const sz = size.array as Float32Array
    const t = tint.array as Float32Array
    const c = frame.colors
    for (let i = 0; i < count; i++) {
      const name = kindOfLinear(c[i * 3], c[i * 3 + 1], c[i * 3 + 2])
      k[i] = KIND_INDEX[name]
      // The simulation grows a packet as it appears and shrinks it as it goes; its token follows, never larger than the key's.
      sz[i] = Math.min(1, Math.max(0, frame.scales[i]))
      const col = tints[name]
      t[i * 3] = col.r
      t[i * 3 + 1] = col.g
      t[i * 3 + 2] = col.b
    }
    pos.needsUpdate = kind.needsUpdate = size.needsUpdate = tint.needsUpdate = true
  })

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />
}

/**
 * Text riding on traced packets ("GET /products/42" → "200 OK · HIT").
 * Like the part labels, the tags are plain DOM on top of the canvas;
 * <TagProjector> runs inside the Canvas and moves them every frame.
 */
export function TagProjector({ refs }: { refs: TagRefs }) {
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    const tags = simBridge.current?.frame?.tags ?? []
    for (let i = 0; i < MAX_TAGS; i++) {
      const el = refs.current?.[i]
      if (!el) continue
      const tag = tags[i]
      if (!tag) {
        el.style.visibility = 'hidden'
        continue
      }
      v.set(tag.x, tag.y + LIFT, tag.z).project(camera)
      const x = ((v.x + 1) / 2) * size.width
      const y = ((1 - v.y) / 2) * size.height
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`
      el.style.visibility = 'visible'
      if (el.textContent !== tag.text) el.textContent = tag.text
      if (el.dataset.tone !== tag.tone) el.dataset.tone = tag.tone
    }
  })
  return null
}

export function TagLayer({ refs }: { refs: TagRefs }) {
  return (
    <div className="stage-tags" aria-hidden>
      {Array.from({ length: MAX_TAGS }, (_, i) => (
        <span
          key={i}
          className="packet-tag"
          ref={(el) => {
            if (refs.current) refs.current[i] = el
          }}
        />
      ))}
    </div>
  )
}
