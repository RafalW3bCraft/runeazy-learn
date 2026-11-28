import { Pause, Play, RotateCcw, SquareTerminal, Undo2 } from 'lucide-react'
import type { Lesson } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { useAppStore } from '../../store/useAppStore'
import { Button, Chip, KeyCap, Seg } from '../parts'
import { usePractise } from './state'
import { useBreakIt } from './useBreakIt'

export const SPEED_OPTIONS = [
  { value: 0.5, label: 'Slow', title: 'Slow motion' },
  { value: 1, label: '1×', title: 'Normal speed' },
  { value: 2, label: '2×', title: 'Twice as fast' },
]

/**
 * The strip's toolbar (DESIGN.md 4, failure actions): "Break it" and its buttons from the scene (a Fail button per
 * part or group of parts that can fail, Traffic spike, Break something, Put it all back), then the run: Pause, Reset
 * and the speed. In Workbench the key caps follow Pause and Reset and take the room of the word "Break it". A part the
 * task takes down is ringed; before the guess it is locked. A topic with commands has its terminal here too.
 */
export function Toolbar({ lesson, keys, showRun = true, taskFails = [], locked, taskReset }: { lesson: Lesson; keys?: boolean; showRun?: boolean; taskFails?: string[]; locked?: boolean; taskReset?: boolean }) {
  const playing = useAppStore((s) => s.playing)
  const speed = useAppStore((s) => s.speed)
  const failed = useAppStore((s) => s.failedNodes)
  const terminal = usePractise((s) => s.terminal)
  const b = useBreakIt(lesson)
  const s = useAppStore.getState
  const hasTerminal = (lesson.scene.sim?.commands?.length ?? 0) > 0
  return (
    <div className="sim-toolbar">
      <div className={cls('toolbar', keys && 'is-keys')} role="group" aria-label="Break it">
        <span className="tb-k">Break it</span>
        {b.fails.map((a) => {
          const task = a.parts.some((id) => taskFails.includes(id))
          return (
            <Button key={a.label} size="s" variant="ghost" className={cls('is-fail', task && 'is-task')} pressed={a.down} disabled={task && locked} title={a.title} onClick={a.run}>
              {a.label}
            </Button>
          )
        })}
        <Button size="s" variant="ghost" title="Five times the traffic for three seconds" onClick={b.spike}>
          Traffic spike
        </Button>
        <Button size="s" variant="ghost" title="Take one part down, picked at random" disabled={!b.canBreak} onClick={b.breakOne}>
          Break something
        </Button>
        <Button size="s" variant="ghost" className={cls('tb-back', !failed.length && 'is-off')} aria-label="Put it all back" title="Put it all back" disabled={!failed.length} onClick={() => s().restoreAll()}>
          <Undo2 className="ic is-s" aria-hidden />
          <span className="lbl-w">Put it all back</span>
        </Button>
        {hasTerminal && (
          <Button size="s" variant="ghost" pressed={terminal} title={terminal ? 'Show the controls' : 'Run real commands'} onClick={() => usePractise.getState().setTerminal(!terminal)}>
            <SquareTerminal className="ic is-s" aria-hidden />
            Terminal
          </Button>
        )}
      </div>
      <div className="transport" role="group" aria-label="Simulation controls">
        {showRun && <Button size="s" className="is-play" aria-label={playing ? 'Pause simulation' : 'Run simulation'} onClick={() => s().setPlaying(!playing)}>
          {playing ? <Pause className="ic is-s" aria-hidden /> : <Play className="ic is-s" aria-hidden />}
          <span className="lbl-w">{playing ? 'Pause' : 'Run'}</span>
          {keys && <KeyCap>Space</KeyCap>}
        </Button>}
        <Button
          size="s"
          className={cls(taskReset && 'is-task', taskReset && locked && 'is-locked')}
          aria-label={taskReset ? (locked ? 'Reset the system: the task, after your guess' : 'Reset the system: the task') : 'Reset the system'}
          title={taskReset && locked ? 'After your guess' : undefined}
          disabled={taskReset && locked}
          onClick={() => s().resetSim()}
        >
          <RotateCcw className="ic is-s" aria-hidden />
          <span className="lbl-w">Reset</span>
          {taskReset && !locked && <Chip kind="task">Task</Chip>}
          {keys && !taskReset && <KeyCap>R</KeyCap>}
        </Button>
        <Seg label="Speed" className="tb-speed" options={SPEED_OPTIONS} value={speed} onChange={(v) => s().setSpeed(v)} />
      </div>
    </div>
  )
}

