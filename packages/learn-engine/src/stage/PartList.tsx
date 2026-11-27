import type { Ref } from 'react'
import type { Stat } from '../sim/types'
import { cls } from '../lib/cls'
import { splitValue } from '../lib/labels'
import { statKey } from '../lib/metrics'
import type { WatchKeys } from '../lib/watch'
import { useStage } from '../host'
import { Balloon } from '../parts/Balloon'
import { useStageParts, type ListedPart } from './stageLayout'

/** One row of the part list: the part's balloon number, a name, a number and its unit, and the Watch key it carries. */
export interface PartRowView {
  n: number
  /** The part's name. */
  name: string
  value?: string
  unit?: string
  /** The Watch keys this row carries: one beside its number, or A and B on a part that has both (18 phone). */
  watch?: ('A' | 'B')[]
  down?: boolean
  /** A second watched number of the same part: its own row, named by the number, under the part's row (06). */
  sub?: boolean
}

/**
 * A part's name in the list, short so the row keeps room for its number: its product in brackets left out ("Cache"),
 * and "Server" left out between a product and its number ("Memcached 1", 15 phone).
 */
export const listName = (name: string) => name.replace(/\s*\([^)]*\)/g, '').replace(/^(\S+) Server (\w+)$/, '$1 $2').trim() || name

/**
 * The unit of a listed number: only its first clause, so a part with several numbers shows one ('1 / 4 busy', not
 * '1/4 busy · 0 waiting'; the rest is on the part's slip), with a fraction's slash spaced as in 18 phone.
 */
export function listUnit(rest: string): string | undefined {
  const first = rest.split(' · ')[0].trim().replace(/^\/\s*/, '/ ')
  return first || undefined
}

/**
 * The row of one part (DESIGN.md 8, the crowded fallback; 06, 18 phone): the part's name and one number. A part with
 * one watched number shows that number with its key ("Cache 79% A"); a part with both A and B shows the two keys and
 * no number, so a key is never put beside a number it does not name; a part with none shows its first number; a part
 * that is down says Down.
 */
export function partRows(part: Pick<ListedPart, 'id' | 'n' | 'name'>, stats: readonly Stat[], keys: WatchKeys, down: boolean): PartRowView[] {
  const name = listName(part.name)
  if (down) return [{ n: part.n, name, down: true }]
  const mine = stats.filter((s) => s.node === part.id)
  const watched = (['A', 'B'] as const).flatMap((k) => {
    const stat = mine.find((s) => statKey(s) === keys[k])
    return stat ? [{ k, stat }] : []
  })
  const row = (stat: Stat | undefined) => {
    if (!stat) return {}
    const v = splitValue(String(stat.value))
    return { value: v.n, unit: listUnit(v.rest) }
  }
  if (!watched.length) return [{ n: part.n, name, ...row(mine[0]) }]
  // A row per watched number (06): the part's row carries the first, a row under it the second, named by its number.
  const [first, second] = watched
  const rows: PartRowView[] = [{ n: part.n, name, ...row(first.stat), watch: [first.k] }]
  if (second) rows.push({ n: part.n, name: second.stat.label, ...row(second.stat), watch: [second.k], sub: true })
  return rows
}

/**
 * The parts behind the balloons, with their live numbers and Watch A and B (DESIGN.md 8, the crowded fallback; 06,
 * 18 phone). On a phone it is the Parts row under the drawing, every part listed (the row is sized to them). On a
 * desktop stage the engine lays it in a free corner of the camera rectangle when the parts wear balloons. The parts
 * in the scene or step are bold and the rest dimmed, as on the stage.
 */
export function PartList({ listRef, onStage }: { listRef?: Ref<HTMLOListElement>; onStage?: boolean }) {
  const parts = useStageParts((s) => s.parts)
  if (!parts.length) return null
  return (
    <ol ref={listRef} className={cls('p-parts', onStage && 'is-stage', parts.some((p) => p.dim) && 'has-dim')} aria-label="The parts and their live numbers">
      {parts.map((p) => (
        <PartRows key={p.id} part={p} />
      ))}
    </ol>
  )
}

/** A part's rows, read from the store as one string so they are drawn again only when they change. */
function PartRows({ part }: { part: ListedPart }) {
  const watch = useStage((_, q) => q.watchKeys())
  const down = useStage((s) => s.failedNodes.includes(part.id))
  const json = useStage((s) => JSON.stringify(partRows(part, s.stats, watch, down)))
  const rows = JSON.parse(json) as PartRowView[]
  return (
    <>
      {rows.map((r, i) => (
        <li key={i} className={cls(part.dim && 'is-dim', part.talk && 'is-talk', r.down && 'is-down', r.watch && 'is-watch', r.sub && 'is-sub')}>
          {r.sub ? <span className="bal-gap" aria-hidden /> : <Balloon>{r.n}</Balloon>}
          <span className="pn" title={r.sub ? undefined : part.name}>
            {r.name}
          </span>
          {r.down ? <b className="is-bad">Down</b> : r.value !== undefined && <b>{r.value}</b>}
          {r.unit && <i>{r.unit}</i>}
          {r.watch?.map((k) => (
            <Balloon key={k} state="on" label={`Watch ${k}`}>
              {k}
            </Balloon>
          ))}
        </li>
      ))}
    </>
  )
}
