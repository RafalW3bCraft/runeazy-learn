import type { CSSProperties, ReactNode } from 'react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { plain } from '@runeazy/learn-engine/lib/text'
import type { MessageKind } from '@runeazy/learn-engine/types'
import { MessageShape } from '@runeazy/learn-engine/stage/KeyItem'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'
import { LogoTile } from '@runeazy/learn-engine/parts/LogoTile'
import { LIVE } from './liveCaching'

/**
 * A picture of the stage on the landing page (details A, C, D): a cut-out rendered from the app's own stage, 1200 x
 * 720 in its own units, with the drawing's labels, notes and tokens laid on it in those units (stage.css .plate),
 * scaled by `s` and shifted by `px`, `py`.
 */
export function Plate({ src, s, px, py, height, className, cw, ch, children, label }: { src: string; s: number; px: number; py: number; height: number; className?: string; cw?: number; ch?: number; children?: ReactNode; label: string }) {
  return (
    <figure className={cls('stage lp-pic', className)} style={{ height, '--s': s, '--px': `${px}px`, '--py': `${py}px`, ...(cw ? { '--cw': cw, '--ch': ch } : {}) } as CSSProperties} aria-label={label}>
      <div className="plate">
        <img className="cut" src={src} alt="" />
        {children}
      </div>
    </figure>
  )
}

/** A part of Caching's stage, named as the stage names it, with its product's tile. */
export function partOf(id: string) {
  const n = getLesson(LIVE)!.scene.nodes.find((x) => x.id === id)!
  return { name: plain(n.label ?? id), tech: n.tech }
}

/** A part's label on a picture, at (x, y) in the picture's units: its name, and its rows of numbers. */
export function PartLabel({ id, x, y, right, quiet, dim, failed, sel, rows = [], note }: { id: string; x: number; y: number; right?: boolean; quiet?: boolean; dim?: boolean; failed?: boolean; sel?: boolean; rows?: { k: string; v: ReactNode; watch?: string; bad?: boolean }[]; note?: ReactNode }) {
  const p = partOf(id)
  return (
    <div className={cls('pl', right && 'is-right', quiet && 'is-quiet', dim && 'is-dim', failed && 'is-failed', sel && 'is-sel')} style={{ '--x': x, '--y': y } as CSSProperties}>
      <div className="pl-name">
        <LogoTile tech={p.tech} name={p.name} size={18} />
        {p.name}
        {note}
      </div>
      {rows.map((r) => (
        <div key={r.k} className={cls('pl-row', r.watch && 'is-watch has-bal', r.bad && 'is-bad')}>
          <span className="pl-k">{r.k}</span>
          <b className="pl-v">{r.v}</b>
          {r.watch && <Balloon state="on">{r.watch}</Balloon>}
        </div>
      ))}
    </div>
  )
}

/** A message token on a picture. */
export function Token({ kind, x, y }: { kind: MessageKind; x: number; y: number }) {
  return (
    <span className="lp-tok" style={{ '--x': x, '--y': y } as CSSProperties}>
      <MessageShape kind={kind} className="at" />
    </span>
  )
}

/** The five message kinds, as the key at the foot of a stage. */
export function KindsKey({ labels }: { labels?: string[] }) {
  const kinds: MessageKind[] = ['request', 'answer', 'slow', 'background', 'failed']
  const names = labels ?? ['Request', 'Answer', 'Slow path', 'Background work', 'Failed']
  return (
    <div className="keyline">
      {kinds.map((k, i) => (
        <span key={k} className="key">
          <MessageShape kind={k} />
          {names[i]}
        </span>
      ))}
    </div>
  )
}

/** A short leader on a picture, in its units, from (x1, y1) to the arrow's point (x2, y2). */
export function Leader({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  const a = Math.atan2(y2 - y1, x2 - x1)
  const back = (d: number, side: number) => `${(x2 - Math.cos(a) * d + Math.cos(a + Math.PI / 2) * side).toFixed(1)} ${(y2 - Math.sin(a) * d + Math.sin(a + Math.PI / 2) * side).toFixed(1)}`
  return (
    <svg className="leader" viewBox="0 0 1200 720" preserveAspectRatio="none" aria-hidden>
      <path d={`M${x1} ${y1} L${back(9, 0)}`} />
      <path className="head" d={`M${x2} ${y2} L${back(9, 3.6)} L${back(9, -3.6)}z`} />
    </svg>
  )
}
