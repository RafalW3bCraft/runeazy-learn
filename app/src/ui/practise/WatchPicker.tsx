import { Plus } from 'lucide-react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { statKey, statNumber } from '@runeazy/learn-engine/lib/metrics'
import { useAppStore } from '../../store/useAppStore'
import { watchKeysNow } from '../../lib/watchNow'
import { Balloon } from '../parts'

/**
 * The Sandbox's Watch picker (DESIGN.md 4, Sandbox): the live numbers on the parts as chips; two are picked and keyed
 * A and B on the stage. Pressing a picked one lets it go; pressing another picks it (in place of B when two are).
 * At 1280 the unpicked chips give way.
 */
export function WatchPicker() {
  const stats = useAppStore((s) => s.stats)
  const keys = useAppStore(watchKeysNow)
  const picked = [keys.A, keys.B].filter((k): k is string => Boolean(k))
  const numbers = stats.filter((s) => statNumber(s) !== undefined)
  const seen = new Set<string>()
  const chips = numbers.filter((s) => {
    const k = statKey(s)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const twice = (label: string) => chips.filter((c) => c.label === label).length > 1
  const pick = (k: string) => {
    const set = useAppStore.getState().setWatchPick
    if (picked.includes(k)) set(picked.filter((x) => x !== k))
    else set(picked.length < 2 ? [...picked, k] : [picked[0], k])
  }
  return (
    <div className="wpicks" role="group" aria-label="Numbers to watch">
      {chips.map((s) => {
        const k = statKey(s)
        const at = picked.indexOf(k)
        const name = twice(s.label) ? `${s.label} (${s.node})` : s.label
        return (
          <button key={k} type="button" className={cls('wpick', at >= 0 && 'is-on')} aria-pressed={at >= 0} onClick={() => pick(k)}>
            {at >= 0 ? <Balloon state="on">{at === 0 ? 'A' : 'B'}</Balloon> : <Plus className="ic is-s" aria-hidden />}
            {name}
          </button>
        )
      })}
    </div>
  )
}
