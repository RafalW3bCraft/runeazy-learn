import { Copy, Link2 } from 'lucide-react'
import type { Lesson } from '@runeazy/learn-engine/types'
import { stateQuery } from '../../lib/address'
import { formatRoute, routeOf } from '../../lib/route'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../parts'
import { useCopy } from './useCopy'

/**
 * Share the current control settings in the topic's Try It URL.
 */
export function StateAddress({ lesson }: { lesson: Lesson }) {
  const params = useAppStore((s) => s.params)
  const { done, copy } = useCopy()
  const path = useAppStore(s => formatRoute(routeOf(s)))
  const address = path + stateQuery(params, lesson.scene.sim)
  const full = () => typeof location === 'undefined' ? address : location.origin + address
  return (
    <p className="address">
      <Link2 className="ic is-s" aria-hidden />
      <code>{address}</code>
      <Button size="s" variant="ghost" aria-label="Copy the address of this state" onClick={() => copy(full())}>
        <Copy className="ic is-s" aria-hidden />
        {done ? 'Copied' : 'Copy'}
        {!done && <span className="lbl-a"> address</span>}
      </Button>
    </p>
  )
}
