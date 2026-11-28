import type { PropsWithChildren } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { ExampleStep } from './ExampleStep'
import { IdeaPanel } from './IdeaPanel'
import { MessageStrip } from './MessageStrip'

/**
 * Phones use the same authored reading, evidence and navigation as desktop. The stage owns the scene caption.
 */
export function PhoneWords({ children }: PropsWithChildren) {
  const idea = useAppStore((s) => s.step === 'idea')
  return idea ? <IdeaPanel>{children}</IdeaPanel> : <ExampleStep>{children}</ExampleStep>
}

/** The phone's controls region: the scene's messages one under another. */
export function PhoneMessages() {
  return <MessageStrip columns={1} room={4} />
}
