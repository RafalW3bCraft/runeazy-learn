import { useState } from 'react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { PARTS } from '../../lib/course'
import { landingCounts } from '../../lib/landing'
import { StartButton } from './Hero'
import { LiveSystem } from './LiveSystem'
import { LIVE } from './liveCaching'
import { openContents } from './start'

/**
 * The landing page, calm (#/welcome): the live system and one Start; how it works in three short cards; the ten
 * parts; Start again. The counts and the guess are read from the lessons.
 */
export function CalmLanding() {
  return (
    <div className="lc">
      <CalmHero />
      <How />
      <Parts />
      <End />
    </div>
  )
}

const allTopics = (e: React.MouseEvent) => {
  e.preventDefault()
  openContents()
}

export function CalmHero({ onBrowse }: { onBrowse?: () => void } = {}) {
  const c = landingCounts()
  return (
    <section className="lc-hero" aria-labelledby="lc-title">
      <div className="lc-stage">
        <LiveSystem quiet />
      </div>
      <div className="lc-words">
        <span className="lc-kick">System design, drawn live</span>
        <h1 id="lc-title">
          See it run.
          <br />
          Then run it.
        </h1>
        <p className="lc-lead">Every topic is a small system working in front of you. Watch each message, then change the system yourself and see what happens.</p>
        <div className="lc-cta">
          <StartButton />
          <a className="lnk" href="/learn" onClick={onBrowse ? (e) => { e.preventDefault(); onBrowse() } : allTopics}>
            See all {c.topics} topics
          </a>
        </div>
        <p className="lc-counts">
          {c.topics} topics · {c.experiments} experiments · {c.real} real systems · free, no account
        </p>
      </div>
    </section>
  )
}

/** How it works: the three moves of every topic, each a small working example from the Caching lesson. */
function How() {
  const lesson = getLesson(LIVE)
  // Experiment 2 (the cache grows to 40 items), as the lesson asks it.
  const grow = lesson?.guesses?.[1]
  const [pick, setPick] = useState(-1)
  const [down, setDown] = useState(false)
  return (
    <section id="how" className="lc-sec" aria-labelledby="lc-how">
      <div className="lc-h">
        <h2 id="lc-how">How it works</h2>
        <p>The same three moves in every topic.</p>
      </div>
      <div className="lc-cards">
        <article className="lc-card">
          <span className="lc-step">1 · Understand</span>
          <h3>Watch every message</h3>
          <div className="lc-demo">
            <span className="lc-msg">
              <i>1</i>GET /products/42
            </span>
            <span className="lc-msg">
              <i>2</i>SELECT … id = 42
            </span>
            <span className="lc-msg is-slow">
              <i>3</i>1 row, 47 ms
            </span>
            <span className="lc-scale">
              <span>
                <b className="is-slow" style={{ width: '80%' }} />
                52 ms
              </span>
              <span>
                <b className="is-ok" style={{ width: '5%' }} />3 ms with a cache
              </span>
            </span>
          </div>
          <p>Each idea plays one message at a time. Every message says what it carries, and the timing is drawn to scale.</p>
        </article>

        <article className="lc-card">
          <span className="lc-step">2 · Practise</span>
          <h3>Guess, then do it</h3>
          <div className="lc-demo">
            <span className="lc-q">The cache grows from 15 to 40 items. What happens?</span>
            {(grow?.options ?? []).map((o, i) => (
              <button key={o} type="button" className="lc-opt" aria-pressed={pick === i} onClick={() => setPick(i)}>
                {o}
              </button>
            ))}
            <span className="lc-note" aria-live="polite">
              {pick < 0
                ? 'Pick one. In the topic, you then drag the slider and watch.'
                : pick === grow?.answer
                  ? 'Right: more of the popular items fit, so fewer reads miss.'
                  : 'Not quite. Try it in the topic: the numbers will show you.'}
            </span>
          </div>
          <p>Make a guess, move one control, and watch two numbers change. Then read why.</p>
        </article>

        <article className="lc-card">
          <span className="lc-step">3 · Break it</span>
          <h3>Break a part on purpose</h3>
          <div className="lc-demo">
            <span className="lc-chain">
              <span>Users</span>→<span>App</span>→<span>Cache</span>→<span className={down ? 'is-down' : undefined}>{down ? 'Database down' : 'Database'}</span>
            </span>
            <button type="button" className="btn" onClick={() => setDown(!down)}>
              {down ? 'Bring it back' : 'Take the database down'}
            </button>
            <span className="lc-note" aria-live="polite">
              {down ? 'Popular items still come from the cache. Only misses fail, and the app server is the first to notice.' : 'Everything is healthy. What breaks if the database goes away?'}
            </span>
          </div>
          <p>Take a part down and see who notices first, what keeps working, and how the system recovers.</p>
        </article>
      </div>
    </section>
  )
}

/** The ten parts of one system, with their counts: each opens the list of all topics. */
function Parts() {
  const c = landingCounts()
  return (
    <section className="lc-sec" aria-labelledby="lc-parts">
      <div className="lc-h is-row">
        <h2 id="lc-parts">
          {c.topics} topics, {PARTS.length} parts of one system
        </h2>
        <a className="lnk" href="/learn" onClick={allTopics}>
          See all {c.topics} topics
        </a>
        <p>In the order a request meets them, from the browser to the whole system. Each one also shows a real company&#39;s system.</p>
      </div>
      <div className="lc-parts">
        {PARTS.map((p) => (
          <a key={p.id} href="/learn" className="lc-part" onClick={allTopics}>
            <b>{p.name}</b>
            <span>
              {p.items.length} {p.items.length === 1 ? 'topic' : 'topics'}
            </span>
          </a>
        ))}
      </div>
    </section>
  )
}

function End() {
  return (
    <section className="lc-end" aria-labelledby="lc-end">
      <div>
        <h2 id="lc-end">See it run. Then run it.</h2>
        <p>Your first topic takes about ten minutes. Your progress stays in this browser.</p>
      </div>
      <StartButton />
    </section>
  )
}
