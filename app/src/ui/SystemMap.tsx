import type { Lesson } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { COURSE } from '../lib/course'
import { MAP, MAP_EDGES, MAP_NODES } from '../lib/systemMap'
import { useAppStore } from '../store/useAppStore'

/**
 * The full picture: a small map of a whole web system, with the parts this topic is about filled in.
 * Every other part is a way into the topic that explains it.
 */
export function SystemMap({ lesson }: { lesson: Lesson }) {
  const navigate = useAppStore((s) => s.navigate)
  const here = new Set(lesson.real?.parts ?? [])
  const node = (id: string) => MAP_NODES.find((n) => n.id === id)!
  const h = MAP.nodeHeight

  return (
    <svg className="system-map" viewBox={`0 0 ${MAP.width} ${MAP.height}`} role="group" aria-label="A whole web system, with this topic's part highlighted">
      <defs>
        <marker id="map-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0.5 L7,4 L0,7.5 z" />
        </marker>
      </defs>
      {MAP_EDGES.map(({ from, to, side }) => {
        const a = node(from)
        const b = node(to)
        // Side by side: join the facing edges. Otherwise from the bottom of one to the top of the other.
        const level = a.y === b.y
        const [x1, y1] = level ? [a.x + a.w, a.y + h / 2] : [a.x + a.w / 2, a.y + h]
        const [x2, y2] = level ? [b.x - 2, b.y + h / 2] : [b.x + b.w / 2, b.y - 2]
        return <line key={`${from}-${to}`} className={cls(side && 'is-side')} x1={x1} y1={y1} x2={x2} y2={y2} markerEnd="url(#map-arrow)" />
      })}
      {MAP_NODES.map((n) => {
        const topic = COURSE.find((c) => c.id === n.topic)
        const on = here.has(n.id)
        const open = () => !on && topic && navigate({ lessonId: n.topic, path: 'learn' })
        return (
          <g
            key={n.id}
            className={cls('map-node', on && 'is-here')}
            role={on ? undefined : 'button'}
            tabIndex={on ? undefined : 0}
            onClick={open}
            onKeyDown={(e) => e.key === 'Enter' && open()}
          >
            <title>{on ? `${n.label}: this topic` : `${n.label}: ${topic?.title}. Click to open it.`}</title>
            <rect x={n.x} y={n.y} width={n.w} height={h} rx={8} />
            <text x={n.x + n.w / 2} y={n.y + h / 2 + 4} textAnchor="middle">
              {n.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
