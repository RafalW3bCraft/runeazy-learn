import { useEffect, useLayoutEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { SceneConfig } from '../types'
import { stageHost, useStage } from '../host'
import { simBridge } from './bridge'
import { SimClient } from './client'
import { dropSimUnless, parkSim, takeSim } from './keeper'

const MAX_PACKETS = 400
/** Longest real-time gap simulated after a slow frame or a tab switch. */
const MAX_FRAME_SECONDS = 0.1

// A simulation parked while another step of its topic is on screen is let go as soon as another topic opens.
// (Only a comparison runs here on each store change, and no action is called.) Subscribed once, when the first
// simulation draws: the host is provided by then.
let watchingLessons = false
function watchLessons() {
  if (watchingLessons) return
  watchingLessons = true
  stageHost().store.subscribe((s) => dropSimUnless(s.lessonId))
}

/**
 * Draws the lesson's packets. The simulation itself runs in a Web Worker
 * (see client.ts and engine.ts); this component steps it once per frame and
 * copies the packets it sends back into one instanced mesh. When it unmounts (another step of the topic), the
 * simulation is parked, paused, and the next one of the same topic carries on with it (keeper.ts).
 */
export function Simulation({ lessonId, scene }: { lessonId: string; scene: SceneConfig }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const client = useRef<SimClient | null>(null)
  watchLessons()
  const epoch = useStage((s) => s.simEpoch)
  const deployedCode = useStage((s) => s.deployedCode)

  useEffect(() => {
    const store = () => stageHost().store.getState()
    const { kept, stale } = takeSim(lessonId, scene, store().simEpoch, (live) =>
      new SimClient(lessonId, scene, stageHost().engineInput(), {
        // While parked, its numbers are not shown: the step on screen is about something else.
        onUi: (ui) => live() && store().applyUi(ui),
        onPolicy: (ok, error) => store().policyResult(ok, error),
        onStuck: () =>
          store().policyResult(false, 'Your code did not finish and was stopped. Is there a loop that never ends?'),
        onCrash: (message) => store().setSimError(message),
      }),
    )
    const c = kept.client
    // Reset, or a mission started, while it was parked: start it afresh, as a new one would.
    if (stale) c.reset(stageHost().engineInput())
    client.current = c
    simBridge.current = c
    return () => {
      parkSim(kept, store().simEpoch)
      if (simBridge.current === c) simBridge.current = null
      client.current = null
    }
  }, [lessonId, scene])

  // Restart when the learner presses Reset or starts a mission.
  const firstEpoch = useRef(epoch)
  useEffect(() => {
    if (epoch !== firstEpoch.current) client.current?.reset(stageHost().engineInput())
  }, [epoch])

  // Deploy (or withdraw) the learner's code.
  useEffect(() => {
    client.current?.setPolicy(deployedCode)
  }, [deployedCode, lessonId, scene])

  // Per-packet colours: allocate before the first render so the shader is built with them.
  useLayoutEffect(() => {
    const m = mesh.current
    if (m && !m.instanceColor) {
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PACKETS * 3), 3)
    }
    if (m) m.count = 0
  }, [])

  useFrame((_, rawDt) => {
    const c = client.current
    if (!c) return
    const { playing, speed } = stageHost().store.getState()
    c.step(playing ? Math.min(rawDt, MAX_FRAME_SECONDS) * speed : 0, stageHost().engineInput())

    const m = mesh.current
    const frame = c.frame
    if (!m || !frame || !m.instanceColor) return
    const count = Math.min(frame.count, MAX_PACKETS)
    const matrices = m.instanceMatrix.array as Float32Array
    for (let i = 0; i < count; i++) {
      const o = i * 16
      const s = frame.scales[i]
      matrices.fill(0, o, o + 16)
      matrices[o] = matrices[o + 5] = matrices[o + 10] = s
      matrices[o + 12] = frame.positions[i * 3]
      matrices[o + 13] = frame.positions[i * 3 + 1]
      matrices[o + 14] = frame.positions[i * 3 + 2]
      matrices[o + 15] = 1
    }
    ;(m.instanceColor.array as Float32Array).set(frame.colors.subarray(0, count * 3))
    m.count = count
    m.instanceMatrix.needsUpdate = true
    m.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, MAX_PACKETS]} frustumCulled={false}>
      <sphereGeometry args={[0.11, 16, 16]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  )
}
