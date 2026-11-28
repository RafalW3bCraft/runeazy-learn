import { getLesson } from '@runeazy/learn-content/lessons'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { plain } from '@runeazy/learn-engine/lib/text'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { MessageShape } from '@runeazy/learn-engine/stage/KeyItem'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'
import { DetailHead } from './DetailHead'
import { LIVE } from './liveCaching'
import { KindsKey, Leader, PartLabel, Plate, Token } from './Picture'
import idea from './pictures/light-idea-clean.png'

/** Milliseconds a message's label names ("1 row, 47 ms" is 47). */
const ms = (label = '') => Number(/(\d+(?:\.\d+)?)\s*ms/.exec(label)?.[1] ?? NaN)

/**
 * Detail A, Understand (07): idea 1 of Caching, scene 1, message 3 of 4 in flight. The picture is the stage's own
 * cut-out; its card, note and list are the lesson's words (learn.json), and "To scale" is measured from them.
 */
export function DetailA() {
  const lesson = getLesson(LIVE)!
  const ideas = ideasOf(lesson)
  const first = lesson.learn![0]
  const [one, two] = first.steps
  const here = 2
  const packets = one.packets ?? []
  const node = (id: string) => plain(lesson.scene.nodes.find((n) => n.id === id)?.label ?? id)
  const kind = (k?: string) => (k === 'response' ? 'answer' : 'request') as 'answer' | 'request'
  const whole = ms(packets.at(-1)?.label)
  const query = ms(packets[here]?.label)
  const fast = ms(two?.packets?.at(-1)?.label)
  const pc = (v: number) => `${((v / whole) * 100).toFixed(1)}%`
  const focus = new Set(one.focus ?? [])
  const m = packets[here]
  return (
    <section className="det" aria-label="Detail A">
      <DetailHead letter="A" kicker="Understand" title="Every message says what it carries">
        <p>Each idea plays as a short scene. The message in flight is numbered, labelled on the stage and explained in one sentence under it, and the scene is drawn to scale.</p>
      </DetailHead>
      <div className="det-box lp-det-a">
        <div className="lp-pic-wrap">
          <Plate src={idea} s={0.8} px={-152} py={-34} height={560} label={`Idea 1 of ${ideas.length}, ${first.idea}: scene 1 of ${first.steps.length}`}>
            <Leader x1={700} y1={606} x2={727} y2={590} />
            <div className="note is-end" style={{ '--x': 700, '--y': 610 } as React.CSSProperties}>
              {one.callouts?.db}
            </div>
            <Token kind={kind(m?.kind)} x={689} y={433} />
            <div className="ncard is-left" style={{ '--x': 689, '--y': 433, '--cw': '236px', '--ay': '22%' } as React.CSSProperties}>
              <div className="nc-h">
                <Balloon state="on">{here + 1}</Balloon>
                <MessageShape kind={kind(m?.kind)} />
                <span className="nc-k">{kind(m?.kind) === 'answer' ? 'Answer' : 'Request'}</span>
              </div>
              <p className="nc-l">{m?.label}</p>
              <p className="nc-s">{m?.info}</p>
            </div>
            <PartLabel id="client" x={427} y={145} quiet />
            <PartLabel id="app" x={649.5} y={260} quiet />
            <PartLabel id="cache" x={1036} y={349} quiet dim={!focus.has('cache')} note={!focus.has('cache') ? <small>idle now</small> : undefined} />
            <PartLabel id="db" x={821} y={563} quiet right />
          </Plate>
          <div className="stage-flag lp-flag">
            <span>
              Idea 1 of {ideas.length}, {first.idea}
            </span>
            <span>
              Scene 1 of {first.steps.length}
            </span>
          </div>
          <KindsKey />
        </div>
        <div className="col-r">
          <div>
            <span className="kick">Scene 1 of {first.steps.length}</span>
            <p className="m-title lp-scene">{one.title}</p>
          </div>
          <ol className="msgs">
            {packets.map((p, i) => (
              <li key={i} className={cls('msg', i < here ? 'is-done' : i === here ? 'is-here' : 'is-todo')}>
                <Balloon state={i < here ? 'done' : i === here ? 'on' : 'todo'}>{i + 1}</Balloon>
                <span className="lab">
                  <MessageShape kind={kind(p.kind)} />
                  {p.label}
                  <small>
                    {node(p.path[0])} to {node(p.path[p.path.length - 1])}
                  </small>
                </span>
                <p>{p.info}</p>
              </li>
            ))}
          </ol>
          {Number.isFinite(whole) && (
            <div className="panel">
              <span className="kick">To scale</span>
              <div className="dims is-big">
                <div className="dim" style={{ '--from': '0%', '--to': '100%' } as React.CSSProperties}>
                  <b className="num">{whole} ms</b>
                  <span>scene 1: the whole request</span>
                </div>
                {Number.isFinite(query) && (
                  <div className="dim" style={{ '--from': pc((whole - query) / 2), '--to': pc((whole + query) / 2) } as React.CSSProperties}>
                    <b className="num">{query} ms</b>
                    <span>the database query</span>
                  </div>
                )}
                {Number.isFinite(fast) && (
                  <div className="dim lp-dim-short" style={{ '--from': '0%', '--to': pc(fast) } as React.CSSProperties}>
                    <b className="num">{fast} ms</b>
                    <span>scene 2: with a cache, a repeat read</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
