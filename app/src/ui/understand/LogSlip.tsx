import { ChevronDown, SquareTerminal } from 'lucide-react'
import { useState } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { logLines } from '@runeazy/learn-content/lessons/ideas'

/** Lines kept when the margin is short of room (ExampleStep's second level of giving way); a button shows the rest. */
const SHORT = 4

/**
 * The real output of a step (10): a command, a log or a config, its lines numbered, what came back lit in the
 * highlighter (lib/ideas.ts logLines). The title is the command or file it is from.
 */
export function LogSlip({ artefact }: { artefact: { title: string; text: string } | undefined }) {
  const [open, setOpen] = useState(false)
  if (!artefact) return null
  const lines = logLines(artefact.text)
  const hidden = lines.length - SHORT
  return (
    <figure className={cls('code is-log', open && 'is-open')} aria-label={`Real output: ${artefact.title}`}>
      <figcaption className="code-head">
        <SquareTerminal className="ic is-s" aria-hidden />
        <span className="lg-t">{artefact.title}</span>
        <span className="micro2">real output</span>
      </figcaption>
      <pre>
        {lines.map((l) => (
          <span key={l.n} className={cls('l', l.lit && 'is-run')}>
            <i className="n">{l.n}</i>
            <code>{l.text}</code>
          </span>
        ))}
      </pre>
      {hidden > 0 && !open && (
        <button type="button" className="btn is-s is-quiet lg-more" onClick={() => setOpen(true)}>
          <ChevronDown className="ic is-s" aria-hidden />
          {`All ${lines.length} lines`}
        </button>
      )}
    </figure>
  )
}
