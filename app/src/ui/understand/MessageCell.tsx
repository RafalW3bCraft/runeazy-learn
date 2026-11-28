import { ArrowUpLeft } from 'lucide-react'
import type { WalkPacket } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import type { CellState } from '@runeazy/learn-content/lessons/ideas'
import { kindOf } from '@runeazy/learn-engine/lib/walkthrough'
import { MessageShape } from '@runeazy/learn-engine/stage/KeyItem'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'

/**
 * One message of a scene in the strip (strip.css .mc, DESIGN.md 7): done (its number, kind shape, label and
 * sentence), in flight (the highlighter wash, its route and "On the stage now"; its sentence too when the narration
 * card is folded, and always at 1280), to come (dashed, "What will it say?", so it can be guessed).
 */
export function MessageCell({ no, packet, state, route, folded }: { no: number; packet: WalkPacket; state: CellState; route: string; folded?: boolean }) {
  if (state === 'todo')
    return (
      <li className="mc is-todo" aria-label={`Message ${no}, to come`}>
        <div className="mc-h">
          <Balloon state="todo">{no}</Balloon>
          <b>To come</b>
        </div>
        <p>What will it say?</p>
      </li>
    )
  const shape = <MessageShape kind={kindOf(packet)} />
  if (state === 'done')
    return (
      <li className="mc is-done" title={route}>
        <div className="mc-h">
          <Balloon state="done">{no}</Balloon>
          {shape}
          <b>{packet.label}</b>
        </div>
        <p>{packet.info}</p>
      </li>
    )
  return (
    <li className={cls('mc is-here', folded && 'is-folded')} aria-current="step" aria-live="polite">
      <div className="mc-h">
        <Balloon state="on">{no}</Balloon>
        {shape}
        <b>{packet.label}</b>
      </div>
      <span className="mc-r">{route}</span>
      <p className="mc-say">{packet.info}</p>
      <p className="mc-now">
        <ArrowUpLeft className="ic is-s" aria-hidden />
        On the stage now
      </p>
    </li>
  )
}
