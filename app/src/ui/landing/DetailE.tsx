import { Check } from 'lucide-react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { outline } from '../../lib/outline'
import { LevelBars } from '../bar/LevelPicker'
import { DetailHead } from './DetailHead'
import { LIVE } from './liveCaching'

/** Detail E, two readers (07): learning activities and the real system behind Caching in four facts. */
export function DetailE() {
  const lesson = getLesson(LIVE)!
  const core = outline(lesson).core.minutes
  const real = lesson.real
  const fact = (name: string) => real?.facts?.find(([k]) => k.toLowerCase().startsWith(name))?.[1]
  const source = real?.sources?.[0]?.label.split(': ').slice(1).join(': ')
  const facts = [
    [fact('requests')?.replace(/ per second$/, ''), `requests a second, ${real?.company} ${real?.system.split(',')[0]}`],
    [fact('items'), 'items held in memory'],
    [fact('reading')?.replace(/ times more reading$/, '×'), 'more reading than writing'],
    [real?.asOf, source],
  ].filter(([v, k]) => v && k) as [string, string][]
  return (
    <section className="det" aria-label="Detail E">
      <DetailHead letter="E" kicker="Two readers" title="New to it, or fifteen minutes between meetings">
        <p>Read each topic at your own pace. Use the same diagram, examples, and experiments whether you are learning the basics or investigating a failure.</p>
      </DetailHead>
      <div className="det-box two">
        <div className="reader">
          <span className="who">
            <LevelBars level="beginner" />
            <span className="kick lp-ink">Beginner, Associate</span>
          </span>
          <h3>You are learning the parts</h3>
          <ul className="ticks">
            {[
              'Step through each idea beside its diagram. Turn on Teacher when you want narration.',
              `The core first: ideas, experiments and the quiz, about ${core} minutes.`,
              'Make a prediction where prompted, then use Next when you are ready.',
              'Done means done: the quiz counts when every question is right.',
            ].map((t) => (
              <li key={t}>
                <Check className="ic" aria-hidden />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="reader">
          <span className="who">
            <LevelBars level="professional" />
            <span className="kick lp-ink">Professional, Expert</span>
          </span>
          <h3>You build and run systems</h3>
          <ul className="ticks">
            {[
              'A topic opens on its outline, with counts and the time each part takes.',
              'Study failure and pitfall examples with their logs and configurations.',
              'Open the sandbox, inspect the run log, and share a system state.',
              'Go deeper: how a real company built it, and Inside, with the running line of code lit.',
            ].map((t) => (
              <li key={t}>
                <Check className="ic" aria-hidden />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          {facts.length > 0 && (
            <div className="facts" aria-label={`Real system: ${real?.company}, ${real?.system}`}>
              {facts.map(([v, k]) => (
                <div key={k}>
                  <b>{v}</b>
                  <span>{k}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
