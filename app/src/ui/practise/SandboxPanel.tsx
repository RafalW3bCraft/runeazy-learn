import { useEffect, type PropsWithChildren } from 'react'
import type { Lesson } from '@runeazy/learn-engine/types'
import { statNumber } from '@runeazy/learn-engine/lib/metrics'
import { headlineNames, keyFor } from '@runeazy/learn-engine/lib/watch'
import { watchKeysNow } from '../../lib/watchNow'
import { useAppStore } from '../../store/useAppStore'
import { RunLog } from './RunLog'
import { StateAddress } from './StateAddress'
import { useMove } from './useMove'
import type { TryNow } from './useTry'
import { WatchItem, useWatched } from './WatchItem'
import { WatchPicker } from './WatchPicker'

/**
 * The Sandbox (14): every control, no task. Watch picked from the parts' numbers (A and B), two Workbench charts, the
 * run log with the way to the canvas, and the address of the state.
 */
export function SandboxPanel({ t, children }: PropsWithChildren<{ t: TryNow }>) {
  const keys = useAppStore(watchKeysNow)
  const move = useMove(t)
  const a = useWatched(t.lesson, keys.A, move)
  const b = useWatched(t.lesson, keys.B, move)
  useDefaultPick(t.lesson)
  return (
    <div className="m-body is-try">
      <h1 className="lesson-heading">Sandbox</h1>
      {children}
      <div className="panel">
        <span className="p-h">
          Watch<span>pick two numbers; they are keyed A and B on the stage</span>
        </span>
        <WatchPicker />
      </div>
      <div className="watch">
        {a && <WatchItem letter="A" w={a} move={move} pro />}
        {b && <WatchItem letter="B" w={b} move={move} pro />}
      </div>
      <RunLog lesson={t.lesson} />
      <StateAddress lesson={t.lesson} />
    </div>
  )
}

/** With nothing picked yet, the Sandbox watches the topic's headline pair: the two numbers its experiments watch most. */
export function useDefaultPick(lesson: Lesson | undefined, on = true) {
  const empty = useAppStore((s) => s.watchPick.length === 0)
  const ready = useAppStore((s) => s.stats.length > 0)
  useEffect(() => {
    if (!lesson || !on || !empty || !ready) return
    const s = useAppStore.getState()
    const names = headlineNames((lesson.experiments ?? []).map((e) => e.watch))
    const known = names.map((n) => keyFor(n, s.stats)).filter((k) => s.stats.some((x) => `${x.node ?? ''}|${x.label}` === k))
    const fallback = s.stats.filter((x) => x.node && statNumber(x) !== undefined).map((x) => `${x.node}|${x.label}`)
    const pick = [...new Set([...known, ...fallback])].slice(0, 2)
    if (pick.length) s.setWatchPick(pick)
  }, [empty, ready, lesson, on])
}
