import { Building2 } from 'lucide-react'
import type { PropsWithChildren } from 'react'
import type { Lesson, WalkStep } from '@runeazy/learn-engine/types'
import { md, mdInline } from '../../lib/markdown'
import { companyKey } from '../../lib/realWorld'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../parts/Button'
import { CASE_SOURCES } from '../frame/LessonSections'
import { LogoTile } from '@runeazy/learn-engine/parts/LogoTile'
import { SystemMap } from '../SystemMap'
import { LogSlip } from '../understand/LogSlip'
import { MoreFromCompany } from './MoreFromCompany'
import { companyLogo, factsYears } from './realText'
import { Sources } from './Sources'

/** The facts of a real system or of a step, as the design's two-column grid of names and values (margin.css .kfacts). */
function KeyFactsGrid({ facts }: { facts: [string, string][] }) {
  return (
    <dl className="kfacts">
      {facts.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The margin's head on the Real system step: "Real system Facebook · figures as of 2013", and All companies. */
function RealHead({ lesson }: { lesson: Lesson }) {
  const real = lesson.real
  return (
    <div className="real-tools">
      <span className="m-t">
        Real system
        {real && <span>{companyKey(real.company)}{real.asOf && ` · figures as of ${real.asOf}`}</span>}
      </span>
      <Button size="s" variant="quiet" onClick={() => useAppStore.getState().navigate({ realm: 'real' })}>
        <Building2 className="ic is-s" aria-hidden />
        All companies
      </Button>
    </div>
  )
}

/**
 * Go deeper, Real system (15), the margin: the company's logo and the system's name, the headline in Serif, the
 * story, facts, takeaway, sources and related systems. During the walk, show the current step's explanation
 * and evidence first so they can be read alongside the scene.
 */
export function RealSystemPanel({ lesson, step, stepAt, children }: PropsWithChildren<{ lesson: Lesson; step?: WalkStep; stepAt?: number }>) {
  const real = lesson.real
  if (!real) return null
  const hasStep = step && stepAt !== undefined
  const title = (
    <h2 className="lesson-heading rs-h">
      <LogoTile tech={companyLogo(real.company)} name={companyKey(real.company)} size={26} />
      {real.system}
    </h2>
  )
  return (
    <div className="m-body rs-body">
      {hasStep ? (
        <section className="rs-step">
          <h2 className="lesson-heading">Step {stepAt + 1} · {step.title}</h2>
          {children}
          <article className="prose dp-prose" dangerouslySetInnerHTML={{ __html: md(step.text) }} />
          {step.facts && step.facts.length > 0 && <KeyFactsGrid facts={step.facts} />}
          <LogSlip key={stepAt} artefact={step.artefact} />
        </section>
      ) : <>{title}{children}</>}
      <RealHead lesson={lesson} />
      {hasStep && title}
      <p className="rs-lead">{real.headline}</p>
      <p className="rs-story" dangerouslySetInnerHTML={{ __html: mdInline(real.story) }} />
      {real.walk && (
        <details className="dp-fold">
          <summary>Walkthrough overview</summary>
          <p className="rs-story">{real.walk.summary}</p>
          {real.walk.overview?.text && <article className="prose dp-prose" dangerouslySetInnerHTML={{ __html: md(real.walk.overview.text) }} />}
          {real.walk.overview?.facts?.length ? <KeyFactsGrid facts={real.walk.overview.facts} /> : null}
        </details>
      )}
      <p className="rs-take"><b>Design takeaway</b> {real.takeaway}</p>
      <div className="panel">
        <span className="p-h">
          Facts<span>{factsYears(real)}</span>
        </span>
        <KeyFactsGrid facts={real.facts} />
      </div>
      <Sources id={CASE_SOURCES} sources={real.sources} />
      <details className="dp-fold">
        <summary>Where this sits in a whole system</summary>
        {real.where && <p className="dp-note">{real.where}</p>}
        <div className="dp-map">
          <SystemMap lesson={lesson} />
        </div>
      </details>
      <MoreFromCompany lessonId={lesson.meta.id} />
    </div>
  )
}
