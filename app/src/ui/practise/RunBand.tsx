import { Pause, Play, RotateCcw, Shapes, Undo2, Zap } from 'lucide-react'
import { useMenu } from '../parts/useMenu'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { resetIsTask } from '@runeazy/learn-engine/lib/loop'
import { useAppStore } from '../../store/useAppStore'
import { TopicKey } from '../frame/KeyLine'
import { Button } from '../parts'
import { SPEED_OPTIONS } from './Toolbar'
import { useBreakIt } from './useBreakIt'
import { useTry } from './useTry'

/**
 * Phone simulation playback, with touch menus for the message key and failure actions.
 */
export function RunBand() {
  const t = useTry()
  const playing = useAppStore((s) => s.playing)
  const speed = useAppStore((s) => s.speed)
  const failed = useAppStore((s) => s.failedNodes.length)
  const key = useMenu()
  const brk = useMenu()
  if (!t) return null
  // While Reset is the task it carries its word and the highlighter ring, and waits for the guess.
  const resetTask = t.mode === 'experiment' && (t.phase === 'predict' || t.phase === 'do') && resetIsTask(t.experiment?.do)
  return (
    <div className="run phone-sim-controls" role="group" aria-label="Simulation controls">
      {(t.mode !== 'experiment') && <Button className="t44 is-play" aria-label={playing ? 'Pause simulation' : 'Run simulation'} onClick={() => useAppStore.getState().setPlaying(!playing)}>
        {playing ? <Pause className="ic is-s" aria-hidden /> : <Play className="ic is-s" aria-hidden />}
        {playing ? 'Pause' : 'Run'}
      </Button>}
      <Button
        className={cls('t44', !resetTask && 'is-sq', resetTask && 'is-task', resetTask && t.locked && 'is-locked')}
        aria-label={resetTask ? (t.locked ? 'Reset the system: the task, after your guess' : 'Reset the system: the task') : 'Reset the system'}
        disabled={resetTask && t.locked}
        onClick={() => useAppStore.getState().resetSim()}
      >
        <RotateCcw className="ic is-s" aria-hidden />
        {resetTask && 'Reset'}
      </Button>
      <Button
        className="t44"
        aria-label={`Speed: ${SPEED_OPTIONS.find((o) => o.value === speed)?.title ?? speed}. Change`}
        onClick={() => {
          const i = SPEED_OPTIONS.findIndex((o) => o.value === speed)
          useAppStore.getState().setSpeed(SPEED_OPTIONS[(i + 1) % SPEED_OPTIONS.length].value)
        }}
      >
        {SPEED_OPTIONS.find((o) => o.value === speed)?.label ?? `${speed}×`}
      </Button>
      <div className="menu-anchor" ref={key.box}>
        <Button className="t44" aria-label="Key: the message kinds of this topic" aria-expanded={key.open} onClick={() => key.setOpen(!key.open)}>
          <Shapes className="ic is-s" aria-hidden />
          <span className="run-label">Key</span>
        </Button>
        {key.open && (
          <div className="menu is-key" role="dialog" aria-label="Key">
            <span className="menu-h">The messages of this topic</span>
            <TopicKey />
          </div>
        )}
      </div>
      <BreakMenu menu={brk} failed={failed} />
    </div>
  )
}

function BreakMenu({ menu, failed }: { menu: ReturnType<typeof useMenu>; failed: number }) {
  const t = useTry()
  const b = useBreakIt(t!.lesson)
  const run = (f: () => void) => () => {
    f()
    menu.setOpen(false)
  }
  return (
    <div className="menu-anchor" ref={menu.box}>
      <Button className="t44" aria-label="Break it: fail a part, a traffic spike, break something, put it all back" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
        <Zap className="ic is-s" aria-hidden />
        <span className="run-label">Break it</span>
      </Button>
      {menu.open && (
        <div className="menu" role="menu" aria-label="Break it">
          {b.fails.map((a) => (
            <button key={a.label} type="button" role="menuitem" className="menu-i t44" disabled={t?.locked && a.parts.some((id) => t.fails.includes(id))} onClick={run(a.run)}>
              {a.label}
            </button>
          ))}
          <button type="button" role="menuitem" className="menu-i t44" onClick={run(b.spike)}>
            Traffic spike
          </button>
          <button type="button" role="menuitem" className="menu-i t44" disabled={!b.canBreak} onClick={run(b.breakOne)}>
            Break something
          </button>
          <button type="button" role="menuitem" className="menu-i t44" disabled={!failed} onClick={run(() => useAppStore.getState().restoreAll())}>
            <Undo2 className="ic is-s" aria-hidden />
            Put it all back
          </button>
        </div>
      )}
    </div>
  )
}
