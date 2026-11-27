/**
 * A note on the drawing (DESIGN.md 8): one thing to notice at a part, on a paper slip with an ink rule. The stage
 * places it near its part (lib/placement.ts placeNote) and draws its leader; this draws the slip.
 */
export function Note({ part, text, setRef }: { part: string; text: string; setRef: (el: HTMLDivElement | null) => void }) {
  return (
    <div ref={setRef} className="note" data-part={part} data-note="">
      {text}
    </div>
  )
}
