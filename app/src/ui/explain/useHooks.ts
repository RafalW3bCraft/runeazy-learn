import { useEffect, useSyncExternalStore } from 'react'
import { hooksSnapshot, loadHooks, subscribeHooks, type HookSpec } from '@runeazy/learn-content/lessons/explain/hook'

/**
 * Every topic's hook picture, or null until they arrive. The first component that asks starts the one download;
 * a failed download is tried again the next time a component asks.
 */
export function useHooks(): Record<string, HookSpec> | null {
  const hooks = useSyncExternalStore(subscribeHooks, hooksSnapshot, hooksSnapshot)
  useEffect(() => {
    if (!hooks) loadHooks().catch(() => {})
  }, [hooks])
  return hooks
}
