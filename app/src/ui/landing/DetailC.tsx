import { RotateCcw } from 'lucide-react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { trafficPresets } from '../../lib/controls'
import { Chip } from '@runeazy/learn-engine/parts/Chip'
import { DetailHead } from './DetailHead'
import { LIVE } from './liveCaching'
import { Leader, PartLabel, Plate, Token, partOf } from './Picture'
import { TopicKey } from '../frame/KeyLine'
import fail from './pictures/light-fail-clean.png'

/** The quiz question Detail C shows (question 2 of Caching: the cache fails, what happens to the database). */
const QUESTION = 1
/** The experiment that fails the cache (experiment 4). */
const FAILS = 3

/**
 * Detail C, Break it, then explain it (07): Caching with its cache down at Rush hour, the replay of quiz question 2.
 * The numbers are what the simulation does then: every read goes to the database, so its reads match the traffic.
 */
export function DetailC() {
  const lesson = getLesson(LIVE)!
  const q = lesson.quiz[QUESTION]
  const exp = lesson.experiments![FAILS]
  const rush = trafficPresets(lesson.scene.sim)?.levels.at(-1)
  const rps = rush?.value ?? 10
  const failable = lesson.scene.nodes.filter((n) => n.failable)
  const see = exp.see[0].replace(/\.$/, '')
  return (
    <section className="det" aria-label="Detail C">
      <DetailHead letter="C" kicker="Break it, then explain it" title="Break a part on purpose">
        <p>Fail a part, send a traffic spike or break something at random, and put it all back with one press. The quiz then asks what happened, and a wrong answer replays the scene.</p>
      </DetailHead>
      <div className="det-box lp-det-c">
        <div className="col-l">
          <p className="lp-claim">{exp.why}</p>
          <div className="panel">
            <span className="kick">Break it</span>
            <div className="fails" aria-label="The Break it menu of a topic">
              {failable.map((n, i) => (
                <span key={n.id} className={`btn is-s${i === 0 ? ' is-pressed' : ''}`}>
                  Fail {partOf(n.id).name.replace(/ \(.*\)$/, '').toLowerCase()}
                </span>
              ))}
              <span className="btn is-s">Traffic spike</span>
              <span className="btn is-s">Break something</span>
              <span className="btn is-s">
                <RotateCcw className="ic is-s" aria-hidden />
                Put it all back
              </span>
            </div>
          </div>
          <div className="qcard">
            <span className="kick">
              Quiz · question {QUESTION + 1} of {lesson.quiz.length}
            </span>
            <p className="q">{q.q}</p>
            <ol className="opts">
              {q.options.map((o, i) => (
                <li key={o} className="opt is-rest">
                  <span className="l">{i + 1}</span>
                  <span>{o}</span>
                  <span />
                </li>
              ))}
            </ol>
          </div>
        </div>
        <div className="lp-pic-wrap">
          <Plate src={fail} s={0.86} px={-130} py={-4} height={600} label={`Replay of question ${QUESTION + 1}: ${partOf('cache').name} is down at ${rush?.name ?? 'Rush hour'}`}>
            <Leader x1={548} y1={527} x2={574} y2={474} />
            <div className="note is-end" style={{ '--x': 552, '--y': 540 } as React.CSSProperties}>
              {see.charAt(0).toLowerCase() + see.slice(1)}
            </div>
            <Token kind="slow" x={346.9} y={254.4} />
            <Token kind="request" x={396.1} y={282.9} />
            <Token kind="slow" x={445.9} y={311.5} />
            <Token kind="slow" x={549.3} y={412.2} />
            <Token kind="slow" x={569.9} y={450.7} />
            <Token kind="slow" x={590.5} y={489.3} />
            <PartLabel id="client" x={296} y={154} rows={[{ k: 'Sent / s', v: rps }]} />
            <PartLabel id="app" x={518} y={260} rows={[{ k: 'Requests / s', v: rps }]} />
            <PartLabel id="cache" x={904.5} y={349} failed note={<Chip kind="failed">Down</Chip>} rows={[{ k: 'Cache hit rate', v: <>0<i>%</i></>, bad: true }]} />
            <PartLabel id="db" x={690} y={562} right rows={[{ k: 'Database reads / s', v: rps.toFixed(1), watch: 'A' }]} />
          </Plate>
          <div className="stage-flag lp-flag">
            <span>Replay of question {QUESTION + 1}</span>
            <span>{rush?.name ?? 'Rush hour'}</span>
            <span className="is-bad">{partOf('cache').name} is down</span>
          </div>
          <div className="keyline">
            <TopicKey />
          </div>
        </div>
      </div>
    </section>
  )
}

