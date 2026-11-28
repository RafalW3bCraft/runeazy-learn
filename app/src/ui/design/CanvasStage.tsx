import { useEffect } from 'react'
import type { NodeType } from '@runeazy/learn-engine/types'
import { GRID, PALETTE, STARTERS } from '../../lib/design'
import { PART_DRAG, sceneBridge, useCanvas } from './canvasStore'
import { DesignScene } from './DesignScene'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

const KINDS = new Set<string>(PALETTE.map((p) => p.type))

const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))
}

/**
 * The canvas's keys, while nothing is being typed: L links two parts (the Link tool), Delete or Backspace takes the
 * selected part away, the arrows move it, Escape lets go; Cmd or Ctrl Z undoes, with Shift (or Ctrl Y) redoes.
 */
export function useCanvasKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const c = useCanvas.getState()
      const mod = e.metaKey || e.ctrlKey
      if (mod && !typing(e) && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault()
        return e.shiftKey ? c.redo() : c.undo()
      }
      if (mod && !typing(e) && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault()
        return c.redo()
      }
      if (typing(e) || mod || e.altKey) return
      if (e.key === 'Escape') return c.linking ? c.setLinking(false) : c.select(null)
      if (e.key === 'l' || e.key === 'L') return c.setLinking(!c.linking)
      const part = c.design.parts.find((p) => p.id === c.selected)
      if (!part) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        c.remove()
        return
      }
      // The floor's axes as the isometric view shows them: right and left run along x, up and down along z.
      const step = GRID * 2
      const by: Record<string, [number, number]> = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
      const d = by[e.key]
      if (!d) return
      e.preventDefault()
      c.move(part.id, part.x + d[0], part.z + d[1])
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
}

/**
 * What an empty canvas shows in place of the drop box: what to do first, and three ready-made starts. Parts can
 * still be dropped anywhere, this card included.
 */
function EmptyCanvas() {
  return (
    <div className="design-empty">
      <section className="design-empty-card" aria-labelledby="design-empty-h">
        <h2 id="design-empty-h">Start your design</h2>
        <p>Drag a part from the strip below, or click one to place it.</p>
        <p className="design-empty-or">Or start from a common shape</p>
        <div className="design-empty-starts">
          {STARTERS.map((s) => (
            <button key={s.id} type="button" className="design-start" onClick={() => useCanvas.getState().start(s)}>
              <b>{s.name}</b>
              <span>{s.about}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

/** The canvas on the stage (17): the floor, the parts, the marks; a part from the strip is dropped where it is let go. */
export default function CanvasStage() {
  const design = useCanvas((s) => s.design)
  const selected = useCanvas((s) => s.selected)
  const linking = useCanvas((s) => s.linking)
  const ready = useCanvas((s) => s.ready)
  const phone = useIsPhone()
  useEffect(() => useCanvas.getState().open(), [])
  useCanvasKeys()
  if (!ready) return null
  const c = useCanvas.getState
  return (
    <div
      className="design-drop"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(PART_DRAG)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        }
      }}
      onDrop={(e) => {
        const type = e.dataTransfer.getData(PART_DRAG)
        if (!KINDS.has(type)) return
        e.preventDefault()
        const at = sceneBridge.floorAt?.(e.clientX, e.clientY) ?? undefined
        c().add(type as NodeType, at)
      }}
    >
      <DesignScene
        design={design}
        selected={selected}
        linking={linking}
        balloons={phone}
        onPick={(id, shift) => c().pick(id, shift)}
        onClear={() => c().select(null)}
        onMove={(id, x, z) => c().move(id, x, z)}
        onRename={(id, name) => c().rename(id, name)}
      />
      {design.parts.length === 0 && <EmptyCanvas />}
    </div>
  )
}
