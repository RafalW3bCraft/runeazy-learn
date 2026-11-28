import { Copy } from 'lucide-react'
import type { Lesson } from '@runeazy/learn-engine/types'
import { clock, runLog, runLogText, shownLines } from '../../lib/runlog'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../parts'
import { usePractise } from './state'
import { useCopy } from './useCopy'

/**
 * The run log (DESIGN.md 3, Workbench and the Sandbox): what you did and what the system did, newest first, at the
 * live system's clock, with Copy. At 1280 only the newest line stays.
 */
export function RunLog({ lesson, lines: max = 4 }: { lesson: Lesson; lines?: number }) {
  const events = useAppStore((s) => s.events)
  const notes = usePractise((s) => s.notes)
  const { done, copy } = useCopy()
  const names = { controls: lesson.scene.sim?.controls ?? [], nodes: lesson.scene.nodes }
  const lines = runLog(events, names, notes.filter((n) => n.lesson === lesson.meta.id))
  return (
    <div className="runlog-w">
      <div className="rl-h">
        <b>Run log</b>
        <span className="hint">what you did, what the system did</span>
        <Button size="s" variant="quiet" aria-label="Copy the run log" disabled={!lines.length} onClick={() => copy(runLogText(lines))}>
          <Copy className="ic is-s" aria-hidden />
          <span className="rl-w">{done ? 'Copied' : 'Copy'}</span>
        </Button>
      </div>
      <ol className="runlog" aria-label="Run log, newest first">
        {lines.length === 0 && (
          <li>
            <time>{clock(0)}</time>
            <span>Nothing yet</span>
          </li>
        )}
        {shownLines(lines, max).map((l, i) => (
          <li key={i}>
            <time>{clock(l.t)}</time>
            <span>{l.text}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
