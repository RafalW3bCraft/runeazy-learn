import { ArrowDown, Check, X } from 'lucide-react'
import type { PropsWithChildren, ReactNode } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { ago, guidedTaskWords, measuredLine, resetIsTask, STOP_OF } from '@runeazy/learn-engine/lib/loop'
import { mdInline } from '../../lib/markdown'
import { useAppStore } from '../../store/useAppStore'
import { Button, Chip, LoopStop } from '../parts'
import { pickGuess, replayIdea, setUp } from './actions'
import { GuessList } from './GuessList'
import { RunLog } from './RunLog'
import { SettleMeter } from './SettleMeter'
import { StateAddress } from './StateAddress'
import { TaskTitle } from './TaskTitle'
import { LESSON_CONTROLS, showLessonSection } from '../frame/LessonSections'
import { useMove, type Move } from './useMove'
import type { TryNow } from './useTry'
import { WatchItem, useExperimentReadings, type Watched } from './WatchItem'
import './learning.css'

const metricList = new Intl.ListFormat('en-GB', { style: 'long', type: 'conjunction' })
export const watchNames = (names: readonly string[]) => metricList.format(names)

const PHASE_HEADING = {
  predict: 'Make a prediction',
  do: 'Run the experiment',
  watch: 'Watch the readings',
  why: 'What happened and why',
}

export function ExperimentActivity({ t, watched, items, move, now, children }: PropsWithChildren<{
  t: TryNow; watched: (Watched | undefined)[]; items: ReactNode; move?: Move; now: number
}>) {
  const e = t.experiment
  if (!e) return null
  const controls = t.lesson.scene.sim?.controls ?? []
  const reset = resetIsTask(e.do)
  const watch = watchNames(e.watch)
  return (
    <div className="experiment-activity">
      <h1 className="lesson-heading"><TaskTitle lines={e.do.map(guidedTaskWords)} controls={controls} /></h1>
      {children}
      <LoopStop here={STOP_OF[t.phase]} />
      <section className="experiment-action" aria-labelledby="experiment-action-title">
        <h2 id="experiment-action-title">{PHASE_HEADING[t.phase]}</h2>
        {t.phase === 'predict' && t.guess && (
          <>
            <p>{t.guess.q ?? 'What do you think will happen?'}</p>
            <GuessList guess={t.guess} onPick={(o) => pickGuess(t.index, o)} />
          </>
        )}
        {t.phase === 'do' && (
          <>
            <p>Choose Next to run the experiment with the settings above.</p>
            <div className="experiment-actions">
              {!reset && (controls.length > 0 || t.fails.length > 0) && (
                <Button size="s" onClick={() => showLessonSection(LESSON_CONTROLS)}>Go to controls <ArrowDown className="ic is-s" aria-hidden /></Button>
              )}
            </div>
          </>
        )}
        {watch && t.phase !== 'why' && <p className="experiment-watch"><b>Watch</b> {watch}.</p>}
        {t.phase === 'watch' && <>
          {items}
          {t.resultReady ? <p role="status">Readings are ready. Choose Next to see what happened.</p> : <SettleMeter held={t.held} wait={t.wait} />}
        </>}
        {t.phase === 'why' && <WhyBlock t={t} watched={watched} items={items} />}
      </section>
      <details className="lesson-details experiment-diagnostics">
        <summary>Readings and run log</summary>
        <div className="watch">
          {watched[0] && <WatchItem letter="A" w={watched[0]} move={move} pro />}
          {watched[1] && <WatchItem letter="B" w={watched[1]} move={move} pro />}
        </div>
        <RunLog lesson={t.lesson} />
        <StateAddress lesson={t.lesson} />
      </details>
      <div className="experiment-context">
        <button type="button" className="lnk" onClick={() => replayIdea(e.idea)}>Revisit the idea</button>
        {t.phase === 'why' && <p><DoLine move={move} now={now} onAgain={() => setUp(t.index)} /></p>}
      </div>
    </div>
  )
}

export function ExperimentLoop({ t, children }: PropsWithChildren<{ t: TryNow }>) {
  const move = useMove(t)
  const now = useAppStore(s => Math.floor(s.simTime))
  const [a, b] = useExperimentReadings(t, move)
  const items = <div className="watch">
    {a && <WatchItem letter="A" w={a} move={move} />}
    {b && <WatchItem letter="B" w={b} move={move} />}
  </div>
  return <div className="m-body is-try"><ExperimentActivity t={t} watched={[a, b]} items={items} move={move} now={now}>{children}</ExperimentActivity></div>
}

/** The Do stop once done: the move, by hand or set up, how long ago; and "Do it again for me". */
function DoLine({ move, now, onAgain }: { move?: Move; now: number; onAgain: () => void }) {
  // No move this visit: the experiment was done before (a reload), and the stage need not show its end now.
  if (!move)
    return (
      <>
        You did this on an earlier visit; the stage may not show it now.{' '}
        <button type="button" className="lnk" onClick={onAgain}>
          Do it again for me
        </button>
      </>
    )
  const what =
    move.from !== undefined && move.to !== undefined ? (
      <>
        {move.name} <span className="num">{move.from}</span> to <b className="num">{move.to}</b>
      </>
    ) : (
      move.label
    )
  return (
    <>
      {what}, {move.by === 'hand' ? 'by hand' : 'set up for you'}, {ago(move.t, now)}.{' '}
      <button type="button" className="lnk" onClick={onAgain}>
        Do it again for me
      </button>
    </>
  )
}

/** Why: the guess beside what happened, what happened (experiments.json `see`), the reason (`why`) and `then`. */
export function WhyBlock({ t, watched, items }: { t: TryNow; watched: (Watched | undefined)[]; items?: ReactNode }) {
  const e = t.experiment
  if (!e) return null
  const right = t.guess && t.picked !== undefined ? t.picked === t.guess.answer : undefined
  // What the numbers did, measured: the mean before the move against the mean of the last seconds.
  const measured = watched.flatMap((w) => {
    const line = w && w.was !== undefined ? measuredLine(w.name, w.wasValue, w.nowValue, w.was, w.now) : undefined
    return line ? [line] : []
  })
  const observations = (
    <ul className="saw">
      {e.see.map((line, i) => <li key={i} dangerouslySetInnerHTML={{ __html: mdInline(line) }} />)}
    </ul>
  )
  return (
    <div className="st-w why-w">
      {t.guess && t.picked !== undefined && (
        <p className={cls('verdict', right ? 'is-right' : 'is-wrong')}>
          <Chip kind={right ? 'answer' : 'failed'}>
            {right ? <Check className="ic is-s" aria-hidden /> : <X className="ic is-s" aria-hidden />}
            {right ? 'Right' : 'Not this time'}
          </Chip>
          <span>
            {right ? (
              <>
                You said <b>{t.guess.options[t.picked]}</b>.
              </>
            ) : (
              <>
                You said {t.guess.options[t.picked]}. It was <b>{t.guess.options[t.guess.answer]}</b>.
              </>
            )}
          </span>
        </p>
      )}
      {measured.length > 0 && (
        <p className="measured">
          <b>Measured:</b> {measured.join('; ')}.
        </p>
      )}
      {items}
      {measured.length === 0 ? observations : e.see.length > 0 && (
        <details className="expected-findings"><summary>Compare with the expected observations</summary>{observations}</details>
      )}
      <p className="why" dangerouslySetInnerHTML={{ __html: mdInline(e.why) }} />
      {e.then && (
        <p className="then-card">
          <span>
            <b>Then</b> <span dangerouslySetInnerHTML={{ __html: mdInline(e.then) }} />
          </span>
        </p>
      )}
    </div>
  )
}
