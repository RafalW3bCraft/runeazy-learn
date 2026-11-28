import type { PropsWithChildren } from 'react'
import { useAppStore, walkNow } from '../../store/useAppStore'
import { guidedWalkWords } from '@runeazy/learn-engine/lib/loop'
import { md } from '../../lib/markdown'
import { useTopic } from '../screens/shared/topic'
import { Chip } from '@runeazy/learn-engine/parts/Chip'
import { KIND_WORD } from './useUnderstand'
import { KeyFacts } from './KeyFacts'
import { LogSlip } from './LogSlip'
import { useGiveWay } from './useGiveWay'
import './reading.css'

/**
 * The authored walkthrough on either screen size. Guided reads the explanation first. Workbench puts facts
 * and output first.
 */
export function ExampleStep({ children }: PropsWithChildren) {
  const t = useTopic()
  const walk = useAppStore(walkNow)
  const tight = useGiveWay(`${t?.lesson.meta.id}:${walk.example}:${walk.overview ? 'o' : walk.step}`, 2)
  if (!t?.walkthrough) return null
  const w = t.walkthrough
  const step = walk.overview ? undefined : w.steps[walk.step]
  const facts = step ? step.facts : w.overview?.facts
  const prose = step ? step.text : w.overview?.text
  const parts = {
    facts: <KeyFacts key="facts" facts={facts} title={step ? 'Key facts' : 'Going in'} />,
    log: <LogSlip key={`log-${walk.example}-${walk.step}`} artefact={step?.artefact} />,
    prose: prose ? <div key="prose" className="prose example-copy" dangerouslySetInnerHTML={{ __html: md(guidedWalkWords(prose)) }} /> : null,
  }
  return (
    <>
      <div className={`m-body ex-body${tight.level ? ` is-tight-${tight.level}` : ''}`} ref={tight.ref}>
        <h2 className="lesson-heading">{step ? w.title : 'Walkthrough overview'}</h2>
        {children}
        {w.kind && w.kind !== 'normal' && <p className="ex-chips"><Chip kind={w.kind === 'failure' ? 'failed' : 'slow'}>{KIND_WORD[w.kind]}</Chip></p>}
        {parts.prose}{parts.facts}{parts.log}
      </div>
    </>
  )
}
