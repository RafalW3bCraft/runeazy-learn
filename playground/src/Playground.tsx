import { useEffect, useMemo } from 'react'
import { Scene } from '@runeazy/learn-engine/Scene'
import { fitWalk } from '@runeazy/learn-engine/lib/walkthrough'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { usePlayground } from './host'

/** The lesson to open: `?lesson=<id>` in the address, else the first one. */
function lessonFromAddress(): string {
  const id = new URLSearchParams(location.search).get('lesson')
  return id && lessons.some((l) => l.meta.id === id) ? id : (lessons[0]?.meta.id ?? '')
}

/**
 * A development viewer for the engine and the content: pick a lesson, step through its examples on the stage, or
 * run its live system and change its controls. It shows what a change to a lesson or to the engine draws, without
 * the app around them.
 */
export function Playground() {
  const s = usePlayground()
  const lesson = s.ready ? getLesson(s.lessonId) : undefined
  const sorted = useMemo(() => [...lessons].sort((a, b) => a.meta.title.localeCompare(b.meta.title)), [])

  useEffect(() => {
    void usePlayground.getState().open(lessonFromAddress())
  }, [])

  const choose = (id: string) => {
    history.replaceState(null, '', `?lesson=${encodeURIComponent(id)}`)
    void s.open(id)
  }

  const walks = lesson?.walkthroughs ?? []
  const walk = fitWalk(s.walk, walks)
  const example = walks[walk.example]
  const controls = lesson?.scene.sim?.controls ?? []

  return (
    <div className="pg">
      <aside className="pg-side">
        <h1>Learn playground</h1>
        <p className="pg-note">A development viewer for the engine and the content.</p>

        <label className="pg-field">
          Lesson
          <select value={s.lessonId ?? ''} onChange={(e) => choose(e.target.value)}>
            {sorted.map((l) => (
              <option key={l.meta.id} value={l.meta.id}>
                {l.meta.title}
              </option>
            ))}
          </select>
        </label>

        <div className="pg-seg" role="group" aria-label="What the stage plays">
          <button aria-pressed={s.mode === 'walkthrough'} disabled={!walks.length} onClick={() => s.setMode('walkthrough')}>
            Examples
          </button>
          <button aria-pressed={s.mode === 'playground'} disabled={!lesson?.scene.sim} onClick={() => s.setMode('playground')}>
            Live system
          </button>
        </div>

        {s.mode === 'walkthrough' && example && (
          <section className="pg-group" aria-label="Example">
            <label className="pg-field">
              Example
              <select value={walk.example} onChange={(e) => s.pickExample(Number(e.target.value))}>
                {walks.map((w, i) => (
                  <option key={w.id} value={i}>
                    {w.title}
                  </option>
                ))}
              </select>
            </label>
            <p className="pg-at">{walk.overview ? 'Overview' : `Step ${walk.step + 1} of ${example.steps.length}`}</p>
            <div className="pg-row">
              <button onClick={s.back} disabled={walk.overview}>
                Back
              </button>
              <button onClick={s.next} disabled={walk.moving}>
                Next
              </button>
            </div>
          </section>
        )}

        {s.mode === 'playground' && lesson?.scene.sim && (
          <section className="pg-group" aria-label="Live system">
            <div className="pg-row">
              <button onClick={() => s.setPlaying(!s.playing)}>{s.playing ? 'Pause' : 'Run'}</button>
              <button onClick={s.reset}>Reset</button>
              <select aria-label="Speed" value={s.speed} onChange={(e) => s.setSpeed(Number(e.target.value))}>
                {[0.5, 1, 2].map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
            </div>
            {controls.map((c) => (
              <label key={c.key} className="pg-field">
                {c.label}
                {c.type === 'slider' && (
                  <span className="pg-slider">
                    <input type="range" min={c.min} max={c.max} step={c.step} value={Number(s.params[c.key] ?? c.default)} onChange={(e) => s.setParam(c.key, Number(e.target.value))} />
                    <output>
                      {String(s.params[c.key] ?? c.default)}
                      {c.unit ? ` ${c.unit}` : ''}
                    </output>
                  </span>
                )}
                {c.type === 'toggle' && <input type="checkbox" checked={Boolean(s.params[c.key] ?? c.default)} onChange={(e) => s.setParam(c.key, e.target.checked)} />}
                {c.type === 'select' && (
                  <select value={String(s.params[c.key] ?? c.default)} onChange={(e) => s.setParam(c.key, e.target.value)}>
                    {c.options.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            ))}
            <fieldset className="pg-field">
              <legend>Take a part down</legend>
              {lesson.scene.nodes.map((n) => (
                <label key={n.id} className="pg-check">
                  <input type="checkbox" checked={s.failedNodes.includes(n.id)} onChange={() => s.toggleFailed(n.id)} />
                  {n.label ?? n.id}
                </label>
              ))}
            </fieldset>
            {s.simError && <p className="pg-error">{s.simError}</p>}
          </section>
        )}

        <div className="pg-seg" role="group" aria-label="Theme">
          <button aria-pressed={s.theme === 'light'} onClick={() => s.setTheme('light')}>
            Light
          </button>
          <button aria-pressed={s.theme === 'dark'} onClick={() => s.setTheme('dark')}>
            Dark
          </button>
        </div>
      </aside>

      <main className="pg-stage">
        {lesson ? (
          <Scene key={`${lesson.meta.id}:${s.mode}`} lessonId={lesson.meta.id} config={lesson.scene} walkthroughs={s.mode === 'walkthrough' ? walks : []} />
        ) : (
          <p className="pg-loading">Loading…</p>
        )}
      </main>
    </div>
  )
}
