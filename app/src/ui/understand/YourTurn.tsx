import { FlaskConical } from 'lucide-react'
import { counted } from '@runeazy/learn-content/lessons/ideas'

/** "After the ideas, your turn: 5 experiments on the live system, then a quiz." (02; gives way at 1280.) */
export function YourTurn({ count, what, quiz }: { count: number; what: 'experiment' | 'challenge'; quiz: boolean }) {
  if (count <= 0) return null
  return (
    <p className="then-card x-lap">
      <FlaskConical className="ic" aria-hidden />
      <span>
        After the ideas, <b>your turn</b>: {counted(count, what)} on the live system{quiz ? ', then a quiz' : ''}.
      </span>
    </p>
  )
}
