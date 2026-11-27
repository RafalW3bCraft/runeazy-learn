/**
 * The narration card folded (DESIGN.md 8): a numbered balloon at the message in flight, when the card finds no place
 * within 48 px of it. The message's sentence then shows in the strip's in-flight cell (lib/narration.ts). The stage
 * moves it with the message and shows it only while the card is folded.
 */
export function MessageBalloon({ n, setRef }: { n: number | null; setRef: (el: HTMLSpanElement | null) => void }) {
  return (
    <span ref={setRef} className="mbal" aria-hidden>
      {n ?? ''}
    </span>
  )
}
