import type { Experiment, QuizQuestion } from '../types'
import type { Stat } from '../sim/types'
import { statKey } from './metrics'

/** The two numbers marked A and B (DESIGN.md 5, the third thing the highlighter marks), as statKeys. */
export interface WatchKeys {
  A?: string
  B?: string
}

/**
 * A live number named as the experiments name it ("Cache hit rate", on part `node` when given), as the statKey its
 * history is kept under: the stat on the stage with that name, or `node|name` while there is none yet.
 */
export function keyFor(name: string, stats: readonly Stat[], node?: string): string {
  const stat = stats.find((s) => s.label === name && (!node || s.node === node))
  return stat ? statKey(stat) : `${node ?? ''}|${name}`
}

/** The quiz replay's number, as A: the metric the replay watches (DESIGN.md 4, Quiz). Nothing when the question has no replay. */
export function quizWatch(q: QuizQuestion | undefined, stats: readonly Stat[] = []): WatchKeys {
  const metric = q?.replay?.metric
  return metric ? { A: keyFor(metric, stats) } : {}
}

export function experimentWatch(experiment: Experiment | undefined, stats: readonly Stat[]): WatchKeys {
  if (!experiment) return {}
  const node = (name: string) => experiment.expect?.find((expected) => expected.stat === name)?.node
  const [A, B] = experiment.watch.slice(0, 2).map(name => keyFor(name, stats, node(name)))
  return { A, B }
}

/**
 * The topic's headline pair: the numbers its experiments watch most often, the first watched first when they tie
 * (Caching: Cache hit rate and Database reads / s, the pair that tells the caching story, 14).
 */
export function headlineNames(watches: readonly (readonly string[])[]): string[] {
  const count = new Map<string, { n: number; first: number }>()
  watches.flat().forEach((name, i) => {
    const c = count.get(name)
    if (c) c.n++
    else count.set(name, { n: 1, first: i })
  })
  return [...count.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first).map(([name]) => name)
}
