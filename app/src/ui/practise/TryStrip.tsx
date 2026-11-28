import { trafficPresets, cardWeight } from '../../lib/controls'
import { resetIsTask } from '@runeazy/learn-engine/lib/loop'
import { Terminal } from '../Terminal'
import { ControlCard } from './ControlCard'
import { usePractise } from './state'
import { Toolbar } from './Toolbar'
import { useTry } from './useTry'

/**
 * The strip of Try it (03, 12, 14, 18): one control card per control of the scene (the task's ringed, locked before
 * the guess), then the toolbar. A topic with real commands can show its terminal here instead of the cards.
 */
export function TryStrip() {
  const t = useTry()
  const terminal = usePractise((s) => s.terminal)
  if (!t) return null
  const sim = t.lesson.scene.sim
  const controls = sim?.controls ?? []
  const presets = trafficPresets(sim)
  const commands = sim?.commands ?? []
  const experiment = t.mode === 'experiment'
  // Traffic's presets sit in its card's head when the strip has three cards or fewer (18: four cards, no presets).
  const roomy = controls.length <= 3
  return (
    <>
      {terminal && commands.length ? (
        <div className="strip-main try-term">
          <Terminal commands={commands} />
        </div>
      ) : (
        sim &&
        controls.length > 0 && (
          <div className="controls" style={{ gridTemplateColumns: controls.map((c) => `minmax(0, ${cardWeight(c, roomy && presets?.control.key === c.key)}fr)`).join(' ') }}>
            {controls.map((c) => {
              const task = experiment && t.control?.key === c.key
              return <ControlCard key={c.key} control={c} sim={sim} nodes={t.lesson.scene.nodes} task={task} locked={task && t.locked} presets={roomy} />
            })}
          </div>
        )
      )}
      <Toolbar lesson={t.lesson} showRun={!experiment} taskFails={experiment ? t.fails : []} locked={experiment && t.locked} taskReset={experiment && (t.phase === 'predict' || t.phase === 'do') && resetIsTask(t.experiment?.do)} />
    </>
  )
}
