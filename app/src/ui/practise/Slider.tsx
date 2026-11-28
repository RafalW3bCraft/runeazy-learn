import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import type { SimControl } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { snapToStep } from '../../lib/controls'

type SliderControl = Extract<SimControl, { type: 'slider' }>

/**
 * A slider drawn as a scale (strip.css .scale): the rail, the ink fill, ticks, the knob (drawn 14 x 20, pressed
 * through 32 x 32), the ends and, on the task's control, a mark where it was. The knob follows the pointer while it
 * is dragged; the setting is made once, when it is let go, so the run log says one move. Arrow keys move one step,
 * Home and End to the ends.
 */
export function Slider({ control: c, value, onChange, was, locked, touch }: { control: SliderControl; value: number; onChange: (value: number) => void; was?: number; locked?: boolean; touch?: boolean }) {
  const [drag, setDrag] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const at = drag ?? value
  const pct = (v: number) => `${(((v - c.min) / (c.max - c.min || 1)) * 100).toFixed(1)}%`
  const steps = Math.round((c.max - c.min) / c.step)
  const ticks = steps > 0 && steps <= 20 ? steps : 10
  const from = (e: PointerEvent) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || r.width <= 0) return value
    return snapToStep(c, c.min + ((e.clientX - r.left) / r.width) * (c.max - c.min))
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (locked) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag(from(e))
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag !== null) setDrag(from(e))
  }
  const up = () => {
    if (drag !== null && drag !== value) onChange(drag)
    setDrag(null)
  }
  const key = (e: KeyboardEvent) => {
    if (locked) return
    const by = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0
    const to = by ? snapToStep(c, value + by * c.step) : e.key === 'Home' ? c.min : e.key === 'End' ? c.max : e.key === 'PageUp' ? snapToStep(c, value + c.step * 5) : e.key === 'PageDown' ? snapToStep(c, value - c.step * 5) : undefined
    if (to === undefined) return
    e.preventDefault()
    if (to !== value) onChange(to)
  }
  const style = { '--v': pct(at), '--w': pct(was ?? at), '--n': ticks } as CSSProperties
  const unit = c.unit ? ` ${c.unit}` : ''
  return (
    <div
      ref={box}
      className={cls('scale', touch && 'is-touch', drag !== null && 'is-drag')}
      style={style}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
    >
      <span className="rail" />
      <span className="fill" />
      <span className="ticks" />
      {was !== undefined && was !== value && <span className="was" />}
      <span
        className="knob"
        role="slider"
        tabIndex={locked ? -1 : 0}
        aria-label={c.label}
        aria-valuemin={c.min}
        aria-valuemax={c.max}
        aria-valuenow={at}
        aria-valuetext={`${at}${unit}`}
        aria-disabled={locked || undefined}
        onKeyDown={key}
      />
      <span className="ends" aria-hidden>
        <span>{c.min}</span>
        {was !== undefined && was !== value && <span className="mid">was {was}</span>}
        <span>{c.max}</span>
      </span>
    </div>
  )
}
