import type { SimControl } from '@runeazy/learn-engine/types'
import { taskTitle } from '@runeazy/learn-engine/lib/loop'

/** The task's words (experiments.json `do`), the control's name on the highlighter, parts in bold. */
export function TaskTitle({ lines, controls }: { lines: readonly string[]; controls: readonly SimControl[] }) {
  return (
    <>
      {taskTitle(lines, controls).map((p, i) =>
        p.kind === 'hl' ? (
          <span key={i} className="hl">
            {p.text}
          </span>
        ) : p.kind === 'b' ? (
          <b key={i}>{p.text}</b>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  )
}
