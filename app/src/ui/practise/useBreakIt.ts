import type { Lesson } from '@runeazy/learn-engine/types'
import { presentScene } from '@runeazy/learn-engine/sceneData'
import { simBridge } from '@runeazy/learn-engine/sim/bridge'
import { failActions } from '../../lib/controls'
import { plain } from '@runeazy/learn-engine/lib/text'
import { useAppStore } from '../../store/useAppStore'

/** One Break it button, ready to press: its words, whether its parts are down, and what pressing it does. */
export interface BreakButton {
  label: string
  parts: string[]
  down: boolean
  title: string
  run: () => void
}

/**
 * The Break it actions of the live system now (from its scene: lib/controls.ts failActions): a Fail button per part
 * or group (taking down one that is up; once all are down it brings one back), a traffic spike, one part at random.
 * Shared by the strip's toolbar and the phone's Break it menu. Each press is one store write.
 */
export function useBreakIt(lesson: Lesson) {
  const params = useAppStore((s) => s.params)
  const failed = useAppStore((s) => s.failedNodes)
  const nodes = presentScene(lesson.scene, params).nodes
  const name = (id: string) => plain(nodes.find((n) => n.id === id)?.label ?? id)
  const s = useAppStore.getState
  const fails: BreakButton[] = failActions(nodes).map((a) => {
    const up = a.parts.filter((id) => !failed.includes(id))
    const down = up.length === 0
    return {
      label: down ? a.label.replace(/^Fail /, 'Bring back ') : a.label,
      parts: a.parts,
      down,
      title: down ? `Bring ${name(a.parts[0])} back` : `Take ${a.parts.length > 1 ? `one of ${a.parts.length}` : name(a.parts[0])} down`,
      run: () => {
        const id = down ? a.parts[0] : up[0]
        s().toggleFailed(id)
        s().setPlaying(true)
      },
    }
  })
  const breakable = nodes.filter((n) => n.failable && !n.walkOnly && !failed.includes(n.id))
  return {
    fails,
    canBreak: breakable.length > 0,
    spike: () => {
      simBridge.current?.spike()
      s().setPlaying(true)
    },
    breakOne: () => {
      const part = breakable[Math.floor(Math.random() * breakable.length)]
      if (part) s().toggleFailed(part.id)
    },
  }
}
