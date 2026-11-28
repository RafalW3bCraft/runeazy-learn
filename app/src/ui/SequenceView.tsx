import type { CSSProperties } from 'react'
import type { Lesson, Walkthrough } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { cellStates } from '@runeazy/learn-content/lessons/ideas'
import { plain } from '@runeazy/learn-engine/lib/text'
import { kindOf, visibleAt } from '@runeazy/learn-engine/lib/walkthrough'
import { useAppStore, walkNow } from '../store/useAppStore'
import { MessageShape } from '@runeazy/learn-engine/stage/KeyItem'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'
import { TechIcon } from './TechIcon'

/**
 * The key line's Sequence mode (DESIGN.md 4): the scene or step on the stage as a sequence diagram. One lifeline per
 * part it uses, time running down, one arrow per hop in the kind's colour with the kind's shape at its head (DESIGN.md
 * 5). Messages done and in flight carry their labels; the one on the stage now lies on the highlighter wash; the ones
 * to come are only numbered, so they can be guessed, as in the strip.
 */
export function SequenceView({ lesson, walkthrough }: { lesson: Lesson; walkthrough: Walkthrough }) {
  const walk = useAppStore(walkNow)
  const at = walk.overview ? 0 : walk.step
  const step = walkthrough.steps[at]
  const packets = step?.packets ?? []
  const used = new Set(packets.flatMap((p) => p.path))
  const ids = used.size ? [...used] : visibleAt(walkthrough, at)
  // The parts in the order the scene lists them, so the diagram keeps the drawing's left-to-right sense.
  const parts = lesson.scene.nodes.filter((n) => ids.includes(n.id))
  const column = (id: string) => ((parts.findIndex((n) => n.id === id) + 0.5) / Math.max(1, parts.length)) * 100
  const states = cellStates(packets.length, walk)
  const name = (id: string) => plain(lesson.scene.nodes.find((n) => n.id === id)?.label ?? id)

  return (
    <div className="sqv">
      <div className="sqv-in" role="region" aria-label="The messages as a sequence diagram" tabIndex={0}
        onKeyDown={event => { if (event.key.startsWith('Arrow')) event.stopPropagation() }}>
        <div className="sqv-sheet" style={{ '--sequence-parts': Math.max(1, parts.length) } as CSSProperties}>
          <div className="sqv-cols sqv-heads">
            {parts.map((n) => (
              <span key={n.id} className="sqv-part">
                <TechIcon id={n.tech} size={18} />
                <b>{plain(n.label ?? n.id)}</b>
              </span>
            ))}
          </div>
          <div className="sqv-body">
            <div className="sqv-cols sqv-lines" aria-hidden>
              {parts.map((n) => (
                <i key={n.id} className="sqv-life" style={{ left: `${column(n.id)}%` }} />
              ))}
            </div>
            {packets.length === 0 && <p className="sqv-none">No messages in this step.</p>}
            <ol className="sqv-rows">
              {packets.flatMap((p, m) => {
                const state = states[m]
                const kind = kindOf(p)
                // A message to come is one numbered row: how far it goes is part of what is to be guessed.
                return (state === 'todo' ? p.path.slice(1, 2) : p.path.slice(1)).map((to, h) => {
                  const from = p.path[h]
                  const a = column(from)
                  const b = column(to)
                  const last = h === p.path.length - 2
                  const shown = state !== 'todo'
                  const say = h === 0 ? p.label : 'passed on'
                  return (
                    <li
                      key={`${m}-${h}`}
                      className={cls('sqv-row', `is-${state}`, `k-${kind}`, p.drop && last && 'is-drop')}
                      aria-label={shown ? `Message ${m + 1}, ${name(from)} to ${name(to)}: ${say}` : `Message ${m + 1}, to come`}
                      aria-current={state === 'here' && h === 0 ? 'step' : undefined}
                    >
                      {h === 0 ? <Balloon state={state === 'here' ? 'on' : state === 'done' ? 'done' : 'todo'}>{m + 1}</Balloon> : <span className="bal-sp" />}
                      <span className="sqv-cols">
                        {shown ? (
                          <>
                            <span className="sqv-say">{say}</span>
                            <span className={cls('sqv-arrow', b < a && 'is-left')} style={{ left: `${Math.min(a, b)}%`, width: `${Math.abs(b - a)}%` }}>
                              <MessageShape kind={p.drop && last ? 'failed' : kind} className="sqv-head" />
                            </span>
                          </>
                        ) : (
                          h === 0 && <span className="sqv-todo">What will it say?</span>
                        )}
                      </span>
                    </li>
                  )
                })
              })}
            </ol>
          </div>
        </div>
      </div>
    </div>
  )
}
