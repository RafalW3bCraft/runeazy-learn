import { create } from 'zustand'
import type { MessageKind } from '../types'
import { KIND_NAME } from '../lib/messageKinds'
import { Balloon } from '../parts/Balloon'
import { MessageShape } from './MessageShape'

/** The message the card tells of: written by the engine (WalkPackets) when a message sets off. */
export interface CardMessage {
  /** Which flight it belongs to; the engine places the card once the card shows this key. */
  key: string
  /** Its number in its scene or step, from 1. */
  n: number
  kind: MessageKind
  label: string
  sentence: string
}

export const useCardMessage = create<{ message: CardMessage | null }>(() => ({ message: null }))

/**
 * The narration card (DESIGN.md 8): the message in flight carries its own words beside it: its number in a balloon,
 * its kind by shape and name, its label in mono and its sentence in the narrator's serif. The engine places it
 * within 48 px of the message on the first free side, or on free floor with a short leader, or folds it to a
 * balloon (lib/placement.ts placeCard); this draws it.
 */
export function NarrationCard({ setRef }: { setRef: (el: HTMLDivElement | null) => void }) {
  const m = useCardMessage((s) => s.message)
  return (
    <div ref={setRef} className="ncard" data-key={m?.key ?? ''} aria-live="polite" hidden={!m}>
      {m && (
        <>
          <div className="nc-h">
            <Balloon state="on">{m.n}</Balloon>
            <MessageShape kind={m.kind} />
            <span className="nc-k">{KIND_NAME[m.kind]}</span>
          </div>
          <p className="nc-l">{m.label}</p>
          {m.sentence && <p className="nc-s">{m.sentence}</p>}
        </>
      )}
    </div>
  )
}
