import type { ReactNode } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'

/** A bracket over its steps: the group's name in mono capitals (Understand, Practise, Go deeper). */
export function StepGroup({ name, here, children }: { name: string; here: boolean; children: ReactNode }) {
  return (
    <div className={cls('group', here && 'is-here')}>
      <span className="group-name micro">{name}</span>
      <div className="group-steps">{children}</div>
    </div>
  )
}
