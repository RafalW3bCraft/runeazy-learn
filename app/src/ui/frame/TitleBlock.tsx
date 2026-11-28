import { ArrowLeft, ArrowRight, List, RotateCcw } from 'lucide-react'
import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import type { NextSpec } from '../screens/types'
import { KeyCap } from '../parts/KeyCap'
import { useLessonNext } from './useLessonNext'

const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))
}

/** N is Next and B is Back on every screen with a title block, except while typing. */
export function useGoKeys(spec: NextSpec) {
  const now = useRef(spec)
  now.current = spec
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return
      const s = now.current
      if ((e.key === 'n' || e.key === 'N') && s.next.onClick && !s.next.waiting) s.next.onClick()
      else if ((e.key === 'b' || e.key === 'B') && s.back) s.back.onClick()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
}

/** The first line of the title block: where you are, the last part bold ("Caching · Try it · Experiment 2 of 5 · Watch"). */
export function PositionLine({ parts }: { parts: string[] }) {
  return (
    // The topic gives way first (the lane shows it), then the middle; the last part, where you are, is always whole.
    <p className="position is-crumbs" aria-label="Where you are" title={parts.join(' · ')}>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <i>·</i>}
          {i === parts.length - 1 ? <b>{p}</b> : <span className={i === 0 ? 'pos-topic' : 'pos-mid'}>{p}</span>}
        </Fragment>
      ))}
    </p>
  )
}

const BACK_ICON = { back: ArrowLeft, review: RotateCcw, topics: List }

/** Back always carries its word; `iconOnly` draws the icon alone (the phone), with the word as its name. */
export function BackButton({ back, iconOnly, keyCap }: { back?: NextSpec['back']; iconOnly?: boolean; keyCap?: boolean }) {
  if (!back) return null
  const Icon = BACK_ICON[back.icon ?? 'back']
  return (
    <button type="button" className={cls('btn is-l is-back', iconOnly && 't44')} aria-label={back.name ?? back.label} title={back.name ?? back.label} onClick={back.onClick} disabled={back.disabled}>
      <Icon className="ic" aria-hidden />
      {!iconOnly && <span className="bk">{back.label}</span>}
      {keyCap && !iconOnly && <KeyCap>B</KeyCap>}
    </button>
  )
}

/** The one Next: its small line, its large line (up to two lines, never cut) and the arrow. Waiting: dashed, not pressable. */
export function NextButton({ next, keyCap, lesson }: { next: NextSpec['next']; keyCap?: boolean; lesson?: boolean }) {
  const off = next.waiting || !next.onClick
  return (
    <button type="button" className={cls('btn is-l is-next', next.waiting && 'is-wait')} aria-disabled={off || undefined} onClick={off ? undefined : next.onClick}>
      <span>
        <small>
          {lesson ? 'Next' : next.small}
          {keyCap && !next.waiting && <KeyCap>N</KeyCap>}
        </small>
        <span className="t">{next.large}</span>
      </span>
      <ArrowRight className="ic is-l" aria-hidden />
    </button>
  )
}

/** "Then" and what comes after Next. */
export function ThenLine({ then }: { then?: NextSpec['then'] }) {
  if (!then) return <p className="then" aria-hidden />
  return (
    <p className="then">
      <span>Then</span>
      <span className="tt">
        <b>{then.lead}</b>
        {then.rest ? ` ${then.rest}` : ''}
      </span>
    </p>
  )
}

type LessonNavigation = { useNext: () => NextSpec; lesson?: boolean; usesMessages?: boolean; captionVisible?: boolean }

function footerPosition(spec: NextSpec, captionVisible?: boolean) {
  return spec.position.slice(1).filter(part => !captionVisible || !spec.positionInCaption?.includes(part))
}

/** The desktop lesson footer shows the next action and any position details the caption leaves out. */
export function TitleBlock({ useNext, usesMessages, captionVisible, activityLink }: LessonNavigation & { activityLink?: ReactNode }) {
  const spec = useLessonNext(useNext(), Boolean(usesMessages))
  useGoKeys({ ...spec, back: undefined })
  const position = footerPosition(spec, captionVisible)
  return (
    <footer className="tblock lesson-nav">
      {(position.length > 0 || spec.then) && (
        <div className="lesson-nav-position">
          {position.length > 0 && <PositionLine parts={position} />}
          {spec.then && <ThenLine then={spec.then} />}
        </div>
      )}
      <div className="tb-go">
        <NextButton next={spec.next} lesson />
      </div>
      {activityLink}
    </footer>
  )
}

/** The phone's Next bar (DESIGN.md 2, phone): Back as an icon and the one Next, 52 px, from the same spec. */
export function BottomGo({ useNext, lesson, usesMessages, captionVisible, then }: LessonNavigation & { then?: boolean }) {
  const spec = useLessonNext(useNext(), Boolean(lesson && usesMessages))
  useGoKeys(lesson ? { ...spec, back: undefined } : spec)
  const position = footerPosition(spec, captionVisible)
  return (
    <footer className={cls('ph-next p-next', lesson && 'lesson-nav')}>
      {lesson && position.length > 0 && <PositionLine parts={position} />}
      <div className="go">
        {!lesson && <BackButton back={spec.back} iconOnly />}
        <NextButton next={spec.next} lesson={lesson} />
      </div>
      {then && spec.then && <ThenLine then={spec.then} />}
    </footer>
  )
}
