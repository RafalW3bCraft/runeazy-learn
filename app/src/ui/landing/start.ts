import { landingCounts, startLine } from '../../lib/landing'
import { openTopic } from '../../lib/next'
import { useAppStore } from '../../store/useAppStore'

/** The landing's one Start (Continue for a returning visitor): what it says, and its one move. */
export function useStart() {
  const last = useAppStore((s) => s.lastVisit)
  const line = startLine(last)
  const go = () => {
    const s = useAppStore.getState()
    if (line.kind === 'start') openTopic(line.topic)
    else if (line.kind === 'continue') s.navigate(line.route)
    else s.navigate({})
  }
  return { line, go }
}

/** All topics: the contents page, one move. */
export const openContents = () => useAppStore.getState().navigate({})

export const counts = landingCounts
