import { memo, type CSSProperties } from 'react'
import { ScanSearch } from 'lucide-react'
import type { SceneNode } from '../types'
import { cls } from '../lib/cls'
import { moveX, numberTone, splitValue, steady, tracePoints } from '../lib/labels'
import { EVERY, formatWatch, WARM_UP, watchedNow } from '../lib/loop'
import { statKey } from '../lib/metrics'
import { plain } from '../lib/text'
import { useStage } from '../host'
import { Balloon } from '../parts/Balloon'
import { Chip } from '../parts/Chip'
import { LogoTile } from '../parts/LogoTile'
import type { LabelSide } from '../lib/placement'

/** How a label stands on the stage now (DESIGN.md 7, Part label). */
export interface LabelState {
  /** Names only: the narrated steps (Idea, Examples, Real system). */
  quiet: boolean
  /** Not what this step is about, so drawn faint: it joins the walk later, or it has nothing to do right now. */
  dim?: 'later' | 'idle'
  failed: boolean
  selected: boolean
  /** A short status for this step ("not asked"). */
  badge?: string
  /** How many of its numbers the label shows; watched and bad ones always show. */
  rows: number
  /** The part can be opened up: "Look inside". */
  dive: boolean
  /** Where it was placed, and where its leader meets it (px from its own top left). */
  side?: LabelSide
  lead?: { x: number; y: number }
  /** Placed off stage, to be measured only (the balloons are showing). */
  off?: boolean
}

/**
 * A part's label on the stage (DESIGN.md 7 and 8): its logo tile and name; on live steps its numbers, each a 30 s
 * trace and the value in 20 px mono, with the moment of the last move marked; Watch A and B in the highlighter with
 * their balloons; failed: a red outline, a Down chip and red values; dim when the scene or step does not use the
 * part; talking while a message leaves or reaches it (WalkPackets sets data-talk). The stage moves it by its
 * `transform`; everything else is drawn here.
 */
export const PartLabel = memo(function PartLabel({
  node,
  state,
  setRef,
  onPick,
  onDive,
}: {
  node: SceneNode
  state: LabelState
  setRef: (el: HTMLDivElement | null) => void
  onPick: (id: string) => void
  onDive: (id: string) => void
}) {
  const name = plain(node.label ?? node.id)
  const style = (state.lead ? { '--lx': `${state.lead.x}px`, '--ly': `${state.lead.y}px` } : {}) as CSSProperties
  return (
    <div
      ref={setRef}
      data-part={node.id}
      className={cls(
        'pl',
        `is-${state.side ?? 'above'}`,
        state.quiet && 'is-quiet',
        state.dim && 'is-dim',
        state.failed && 'is-failed',
        state.selected && 'is-sel',
        state.off && 'is-off',
      )}
      style={style}
    >
      <div className="pl-name">
        <button type="button" className="pl-pick" onClick={() => onPick(node.id)} title={node.info} aria-label={`${name}${node.info ? `: ${node.info}` : ''}`}>
          {node.tech && <LogoTile tech={node.tech} name={name} size={18} />}
          {name}
        </button>
        {state.failed && <Chip kind="failed">Down</Chip>}
        {state.dim && <small>{state.dim === 'later' ? 'comes later' : 'idle now'}</small>}
        {!state.dim && state.badge && <small>{state.badge}</small>}
        {state.dive && !state.dim && (
          <button type="button" className="pl-dive" onClick={() => onDive(node.id)} aria-label={`Look inside ${name}`} title="Look inside: its data structures, in 3D">
            <ScanSearch aria-hidden />
          </button>
        )}
      </div>
      {!state.quiet && <PartNumbers id={node.id} name={node.label ?? ''} rows={state.rows} />}
    </div>
  )
})

const TRACE_W = 48
const TRACE_H = 18

/**
 * A part's live numbers, read from the store as one string so the label is drawn again only when they change. Shown
 * where the learner has the controls (Try it, the quiz's replay, the Sandbox); see showsNumbers.
 */
function PartNumbers({ id, name, rows }: { id: string; name: string; rows: number }) {
  const list = useStage((s) =>
    s.stats
      .filter((stat) => stat.node === id)
      .map((stat) => `${stat.label}\t${stat.value}\t${stat.tone ?? ''}`)
      .join('\n'),
  )
  const watch = useStage((_, q) => q.watchKeys())
  const down = useStage((s) => s.failedNodes.includes(id))
  if (!list) return null
  const all = list.split('\n').map((row) => {
    const [label, value, tone] = row.split('\t')
    const key = statKey({ node: id, label })
    return { label, value, tone: numberTone(label, tone, down), key, watch: (watch.A === key ? 'A' : watch.B === key ? 'B' : undefined) as 'A' | 'B' | undefined }
  })
  // Its first numbers, then any that is watched or failing: those are never folded away.
  const shown = all.filter((r, i) => i < rows || r.watch || r.tone === 'bad')
  return (
    <>
      {shown.map((r) => (
        <PartNumber key={r.label} statKey={r.key} label={r.label} value={r.value} tone={r.tone} watch={r.watch} named={r.label.toLowerCase() !== name.toLowerCase()} />
      ))}
    </>
  )
}

/** One number of a part: its name, the trace of the last 30 s with the move marked, and the value. */
function PartNumber({ statKey: key, label, value, tone, watch, named }: { statKey: string; label: string; value: string; tone?: 'bad' | 'slow'; watch?: 'A' | 'B'; named: boolean }) {
  const history = useStage((s) => s.history[key])
  const now = useStage((s) => s.historyAt)
  const move = useStage((_, q) => q.lastMove())
  const paused = useStage((s) => !s.playing)
  const split = splitValue(value)
  // A watched number shows what Watch reads, in the same precision (the mean of its last 5 s): A and B are one number.
  const mean = watch && !split.words ? watchedNow(history, now, move?.t, paused) : undefined
  const { n, rest, words } = mean !== undefined ? { ...split, n: formatWatch(mean, label, value).replace(/%$/, '') } : split
  // The warm-up after a start (rates ramping from 0) is left out of the trace, so it does not read as a change.
  const warm = history ? Math.max(0, Math.min(history.length - 2, Math.ceil((WARM_UP - (now - (history.length - 1) * EVERY)) / EVERY))) : 0
  const points = history ? tracePoints(warm > 0 ? history.slice(warm) : history, TRACE_W, TRACE_H) : ''
  const mx = points ? moveX(move?.t, now, TRACE_W) : null
  return (
    <div className={cls('pl-row', watch && 'is-watch', watch && 'has-bal', tone && `is-${tone}`)}>
      <span className="pl-k">{named ? label : ''}</span>
      {points && (
        <svg className="trace" viewBox={`0 0 ${TRACE_W} ${TRACE_H}`} aria-hidden>
          <line className="base" x1="0" y1={TRACE_H - 0.5} x2={TRACE_W} y2={TRACE_H - 0.5} />
          {mx !== null && (
            <>
              <line className="ev" x1={mx} y1="3" x2={mx} y2={TRACE_H} />
              <path className="evm" d={`M${mx - 3.5} 0h7l-3.5 4.5z`} />
            </>
          )}
          <polyline className="ln" points={points} />
        </svg>
      )}
      <b className={cls('pl-v', words && 'is-words')}>
        {words || mean !== undefined ? n : steady(key, n)}
        {rest && <i>{rest}</i>}
      </b>
      {watch && (
        <Balloon state="on" label={`Watch ${watch}`}>
          {watch}
        </Balloon>
      )}
    </div>
  )
}
