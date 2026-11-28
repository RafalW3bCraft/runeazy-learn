import { Lock } from 'lucide-react'
import type { SceneNode, SimConfig, SimControl } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { selectAsMenu, trafficPresets } from '../../lib/controls'
import { shownValue } from '@runeazy/learn-engine/lib/loop'
import { plain } from '@runeazy/learn-engine/lib/text'
import { useAppStore } from '../../store/useAppStore'
import { Chip, LogoTile, Seg } from '../parts'
import { Presets } from './Presets'
import { Slider } from './Slider'
import { Switch } from './Switch'
import { UndoChip } from './UndoChip'

export interface ControlCardProps {
  control: SimControl
  sim: SimConfig
  nodes: readonly SceneNode[]
  /** The task's control: ringed in the highlighter, with a Task chip. */
  task?: boolean
  /** Before the guess: dashed, not movable, "After your guess". */
  locked?: boolean
  /** Workbench: the key caps that move it ("keys [ ]"). */
  keys?: boolean
  /** Traffic's presets in its head (a strip of three cards has room for them). */
  presets?: boolean
  /** A phone: 44 px targets; `stack` puts a switch under its name. */
  touch?: boolean
  stack?: boolean
}

/**
 * One control of the live system (DESIGN.md 7, Control card): its product tile and name, then a switch, a slider or a
 * choice. Traffic carries its presets in its head. A control moved from where it starts has Undo. The task's control
 * is ringed and, before the guess, locked.
 */
export function ControlCard({ control: c, sim, nodes, task, locked, keys, presets: roomy = true, touch, stack }: ControlCardProps) {
  const value = useAppStore((s) => s.params[c.key] ?? c.default)
  const setParam = useAppStore((s) => s.setParam)
  const setPreset = useAppStore((s) => s.setPreset)
  const setSpot = useAppStore((s) => s.setSpot)
  const target = nodes.find((n) => n.id === c.target?.[0])
  const presets = c.type === 'slider' ? trafficPresets(sim) : null
  const quick = presets?.control.key === c.key ? presets : null
  const changed = value !== c.default
  const wrap = c.type === 'toggle' && c.label.length > 18
  const point = () => setSpot(c.target ?? [])
  const undo = changed && !locked ? <UndoChip label={c.label} to={shownValue(c, c.default)} onClick={() => setParam(c.key, c.default)} touch={touch} /> : null
  return (
    <div
      className={cls('ctl', task && 'is-task', locked && 'is-locked', (wrap || stack) && (stack ? 'is-stack' : 'is-wrap'))}
      onPointerEnter={point}
      onPointerLeave={() => setSpot([])}
      onFocus={point}
      onBlur={() => setSpot([])}
    >
      <div className="ctl-head">
        <LogoTile tech={target?.tech} name={plain(target?.label ?? c.label)} />
        <b>{c.label}</b>
        {task && <Chip kind="task">Task</Chip>}
        {task && keys && c.type === 'slider' && <span className="kh">keys [ ]</span>}
        {quick && roomy && !touch && <Presets label={c.label} unit={quick.control.unit} levels={quick.levels} value={Number(value)} onPick={(v, name) => setPreset(c.key, v, name)} />}
        {c.type === 'slider' && (
          <span className="val">
            {String(value)}
            {c.unit && <i>{c.unit}</i>}
          </span>
        )}
      </div>
      <div className="ctl-body">
        {c.type === 'slider' && (
          <>
            <Slider control={c} value={Number(value)} onChange={(v) => setParam(c.key, v)} was={task ? c.default : undefined} locked={locked} touch={touch} />
            {locked ? (
              <span className="lockn">
                <Lock className="ic is-s" aria-hidden />
                After your guess
              </span>
            ) : (
              undo
            )}
          </>
        )}
        {c.type === 'toggle' && (
          <>
            <Switch on={Boolean(value)} label={c.label} onChange={(on) => setParam(c.key, on)} disabled={locked} touch={touch} />
            <span className="val">{value ? 'On' : 'Off'}</span>
            {locked && (
              <span className="lockn">
                <Lock className="ic is-s" aria-hidden />
                After your guess
              </span>
            )}
          </>
        )}
        {c.type === 'select' && (touch || selectAsMenu(c)) && (
          <select className={cls('sel', touch && 't44')} aria-label={c.label} value={String(value)} disabled={locked} onChange={(e) => setParam(c.key, e.target.value)}>
            {c.options.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        )}
        {c.type === 'select' && !touch && !selectAsMenu(c) && (
          <Seg
            label={c.label}
            className={touch ? 'is-touch' : undefined}
            options={c.options.map(([v, label]) => ({ value: v, label }))}
            value={String(value)}
            onChange={(v) => !locked && setParam(c.key, v)}
          />
        )}
      </div>
    </div>
  )
}
