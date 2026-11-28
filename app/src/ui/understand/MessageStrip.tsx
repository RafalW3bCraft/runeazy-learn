import { type CSSProperties } from 'react'
import { cellStates, cellWindow, messageNow } from '@runeazy/learn-content/lessons/ideas'
import { useAppStore, walkNow } from '../../store/useAppStore'
import { useTopic } from '../screens/shared/topic'
import { MessageCell } from './MessageCell'
import { routeOf, useNarration } from './useUnderstand'

/** At most this many cells side by side; a longer scene shows a window that keeps the message in flight in view. */
const ROOM = 4

/**
 * The scene's (or the step's) messages, done, in flight and to come (02, 10): one cell each. The in-flight cell is the
 * message the narration card shows on the stage; when the card is folded to a balloon its sentence is read here.
 * `columns` sets the cells side by side (the strip) or one under another (1, the phone).
 */
export function MessageStrip({ columns, room = ROOM }: { columns?: number; room?: number }) {
  const t = useTopic()
  const walk = useAppStore(walkNow)
  const narration = useNarration()
  if (!t?.walkthrough) return null
  const step = t.walkthrough.steps[walk.overview ? 0 : walk.step]
  const packets = step?.packets ?? []
  if (!packets.length) return <p className="mstrip is-none">No messages in this step: what happens is in the words beside the drawing.</p>
  const states = cellStates(packets.length, walk)
  const now = messageNow(walk)
  const [first, end] = cellWindow(packets.length, now, room)
  const shown = packets.slice(first, end)
  return (
    <ol className={columns === 1 ? 'mstrip is-list' : 'mstrip'} aria-label="Messages of this scene" style={{ '--n': columns ?? Math.max(4, shown.length) } as CSSProperties}>
      {shown.map((p, i) => {
        const at = first + i
        return <MessageCell key={at} no={at + 1} packet={p} state={states[at]} route={routeOf(t.stage, p.path)} folded={narration.folded && (narration.message === null || narration.message === at + 1)} />
      })}
    </ol>
  )
}
