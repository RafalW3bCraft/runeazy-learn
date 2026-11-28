import { Canvas, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Edge } from '@runeazy/learn-engine/Edge'
import { frame } from '@runeazy/learn-engine/FitCamera'
import { Node } from '@runeazy/learn-engine/Node'
import { StageFloor } from '@runeazy/learn-engine/StageFloor'
import type { Lesson, SceneNode } from '@runeazy/learn-engine/types'
import { getLesson } from '@runeazy/learn-content/lessons'
import { whenAgo, type ContinueItem } from '../../lib/home'
import { outline } from '../../lib/outline'
import { STAGE } from '../../lib/theme'
import { useAppStore } from '../../store/useAppStore'
import { CoreMeter } from '../lane/CoreMeter'
import { LoopStop } from '../parts/LoopStop'
import { PositionLine } from '../frame/TitleBlock'
import { goContinue } from './resume'
import { OffRoadLine } from './OffRoadLine'
import { useHome } from './useHome'

/** Frames the thumbnail's parts once for its size; the picture does not move. */
function StillCamera({ nodes }: { nodes: SceneNode[] }) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  useLayoutEffect(() => {
    if (!(camera instanceof THREE.OrthographicCamera) || !size.width || !nodes.length) return
    const goal = frame(nodes, size, 8, 8, 8, 8)
    camera.position.copy(goal.position)
    camera.lookAt(goal.target)
    camera.zoom = goal.zoom
    camera.updateProjectionMatrix()
  }, [camera, size, nodes])
  return null
}

/** A still picture of a topic's stage: its parts and wires as the system starts, on the sheet's floor. */
export function StageThumb({ lesson }: { lesson: Lesson }) {
  const theme = useAppStore((s) => s.theme)
  const nodes = useMemo(() => lesson.scene.nodes.filter((n) => !n.when), [lesson])
  const edges = useMemo(() => {
    const at = new Map(nodes.map((n) => [n.id, n.pos]))
    return lesson.scene.edges.filter((e) => !(e[2]?.walkOnly) && at.has(e[0]) && at.has(e[1])).map((e) => [at.get(e[0])!, at.get(e[1])!] as const)
  }, [lesson, nodes])
  const colors = STAGE[theme]
  return (
    <Canvas orthographic dpr={[1, 2]} resize={{ offsetSize: true }} camera={{ position: [10, 10, 10], zoom: 30, near: -100, far: 300 }} style={{ pointerEvents: 'none' }}>
      <StillCamera nodes={nodes} />
      <StageFloor colors={colors} />
      {edges.map(([a, b], i) => (
        <Edge key={i} from={a} to={b} color={colors.edge} />
      ))}
      {nodes.map((n) => (
        <Node key={n.id} node={n} down={false} />
      ))}
    </Canvas>
  )
}

/**
 * The A and B numbers of the experiment with their values: live when the topic is still open under home, else the
 * last values the learner saw (kept with the resume record). Where they settle is the tag's title, not its value.
 */
function WatchTags({ id, watch, settles = [], kept = [] }: { id: string; watch: string[]; settles?: (string | undefined)[]; kept?: string[] }) {
  const values = useAppStore((s) => (s.lessonId === id ? watch.map((w) => s.stats.find((x) => x.label === w)?.value ?? '').join('|') : ''))
  const v = values.split('|')
  return (
    <>
      {watch.map((w, i) => {
        const value = v[i] || kept[i]
        return (
          <span key={w} className={i === 0 ? 'tl is-watch tl-a' : 'tl is-watch tl-b'} title={settles[i] ? `Settles ${settles[i]}` : undefined}>
            <span className="bal is-on">{i === 0 ? 'A' : 'B'}</span>
            {w}
            {value && <b>{value}</b>}
          </span>
        )
      })}
    </>
  )
}

/**
 * Continue where you were (01): when, a still of the topic's stage with A and B, the position, the task, the loop's
 * stops (Try it), the core meter, and the off-road line when the topic is not on the visitor's road. The picture and
 * the task open the same place as Next.
 */
export function ContinueCard({ cont }: { cont: ContinueItem }) {
  const home = useHome()
  const lesson = getLesson(cont.id)!
  const p = home.progress[cont.id]
  const out = useMemo(() => outline(lesson, p), [lesson, p])
  const r = home.resume?.topic === cont.id ? home.resume : undefined
  const mins = r ? Math.round((r.at - r.since) / 60_000) : 0
  const go = () => goContinue(cont)
  return (
    <section className="cont" aria-label="Continue where you were">
      <div className="y-h">
        Continue where you were
        {r && (
          <span>
            {whenAgo(r.at, Date.now())}
            {mins > 0 ? `, ${mins} min` : ''}
          </span>
        )}
      </div>
      <button type="button" className="thumb" aria-label={`Continue: ${cont.large}`} onClick={go}>
        <StageThumb lesson={lesson} />
        {cont.watch && <WatchTags id={cont.id} watch={cont.watch} settles={cont.settles} kept={r && !r.sandbox && r.experiment === cont.experiment ? r.readings : undefined} />}
      </button>
      <PositionLine parts={cont.position} />
      {cont.task && <p className="cont-t">{cont.task}</p>}
      {cont.stop && <LoopStop here={cont.stop} />}
      <CoreMeter outline={out} />
      {home.off && <OffRoadLine title={cont.title} next={home.next} />}
    </section>
  )
}
