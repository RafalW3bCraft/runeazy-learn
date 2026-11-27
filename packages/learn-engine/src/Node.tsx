import { memo, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { SceneNode } from './types'
import { NodeModel } from './models'
import { MESSAGE, STAGE } from './theme'
import { useStage } from './host'

/** One soft round shadow image, shared by every part: far cheaper than rendering real shadows each frame. */
let shadowMap: THREE.Texture | null = null
function shadowTexture() {
  if (shadowMap) return shadowMap
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const g = canvas.getContext('2d')!
  const fade = g.createRadialGradient(64, 64, 6, 64, 64, 64)
  // White, so the material can tint it with the stage's shadow colour.
  fade.addColorStop(0, 'rgba(255, 255, 255, 1)')
  fade.addColorStop(0.55, 'rgba(255, 255, 255, 0.38)')
  fade.addColorStop(1, 'rgba(255, 255, 255, 0)')
  g.fillStyle = fade
  g.fillRect(0, 0, 128, 128)
  shadowMap = new THREE.CanvasTexture(canvas)
  return shadowMap
}

/** One part on the stage. `down` overrides the live system's state (used by walkthroughs). */
export const Node = memo(function Node({
  node,
  down,
  onPick,
  onHover,
}: {
  node: SceneNode
  down?: boolean
  /** Replaces the default click (select the part for the inspector). */
  onPick?: (id: string) => void
  /** Told when the pointer comes onto the part (its id) and when it leaves (null). */
  onHover?: (id: string | null) => void
}) {
  const failedLive = useStage((s) => s.failedNodes.includes(node.id))
  const failed = down ?? failedLive
  const selected = useStage((s) => s.selectedNodeId === node.id)
  const select = useStage((s) => s.selectNode)
  const load = useStage((s) => s.loads[node.id])
  const people = useStage((_, q) => q.crowd(node))
  const spot = useStage((s) => s.spot.includes(node.id))
  const theme = useStage((s) => s.theme)
  const colors = STAGE[theme]
  const bad = MESSAGE[theme].failed
  const gl = useThree((s) => s.gl)
  const group = useRef<THREE.Group>(null)
  const born = useRef(-1)
  const settled = useRef(false)

  // Parts rise into place when they first appear, with a small overshoot, so the eye catches what is new.
  useFrame(({ clock }) => {
    if (settled.current || !group.current) return
    if (born.current < 0) born.current = clock.elapsedTime
    const t = Math.min(1, (clock.elapsedTime - born.current) / 0.45)
    const back = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2
    group.current.scale.setScalar(0.55 + 0.45 * back)
    if (t >= 1) settled.current = true
  })

  return (
    <group
      ref={group}
      position={node.pos}
      onClick={(e) => {
        e.stopPropagation()
        if (onPick) onPick(node.id)
        else select(node.id)
      }}
      onPointerOver={(e) => {
        e.stopPropagation()
        gl.domElement.style.cursor = 'pointer'
        onHover?.(node.id)
      }}
      onPointerOut={() => {
        gl.domElement.style.cursor = ''
        onHover?.(null)
      }}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]}>
        <planeGeometry args={[3.6, 3.6]} />
        <meshBasicMaterial map={shadowTexture()} color={colors.shadow} opacity={colors.shadowOpacity} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <NodeModel node={node} failed={failed} load={load} people={people} />
      {spot && !selected && <SelectionRing color={colors.accent} />}
      {selected && <SelectionRing color={failed ? bad : colors.accent} />}
    </group>
  )
})

/** Pulsing ring on the floor under the selected part (a part in trouble says so on its label: its numbers turn red). */
function SelectionRing({ color, fast }: { color: string; fast?: boolean }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, toneMapped: false }),
    [color],
  )
  useFrame(({ clock }) => {
    const beat = Math.sin(clock.elapsedTime * (fast ? 7 : 3))
    const s = 1 + beat * (fast ? 0.08 : 0.04)
    ref.current?.scale.set(s, s, s)
    mat.opacity = 0.55 + beat * 0.25
  })
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} material={mat}>
      <ringGeometry args={[1.1, 1.18, 64]} />
    </mesh>
  )
}
