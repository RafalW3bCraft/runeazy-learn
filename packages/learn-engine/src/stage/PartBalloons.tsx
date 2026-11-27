import type { ListedPart } from './stageLayout'

/**
 * The crowded fallback (DESIGN.md 8): a numbered balloon on each part, when more than six parts are on the stage,
 * when their labels find no room, and always on a phone. Their names and numbers are in <PartList>.
 */
export function PartBalloons({ parts, setRef }: { parts: readonly ListedPart[]; setRef: (id: string, el: HTMLSpanElement | null) => void }) {
  return (
    <>
      {parts.map((p) => (
        <span key={p.id} ref={(el) => setRef(p.id, el)} className="pbal" data-part={p.id} aria-hidden>
          {p.n}
        </span>
      ))}
    </>
  )
}
