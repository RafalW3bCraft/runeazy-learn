import type { CSSProperties } from 'react'
import type { WalkPacket } from '@runeazy/learn-engine/types'
import { dimsSentence, scaleDims } from '../../lib/scale'

/**
 * "This scene, to scale" (02): the times in the labels of the scene's messages as dimension lines, the longest the
 * whole width, the others to the same scale inside it. Nothing when the scene names fewer than two times.
 */
export function ScaleDims({ packets, nameOf }: { packets: WalkPacket[]; nameOf: (id: string) => string }) {
  const dims = scaleDims(packets, nameOf)
  if (!dims.length) return null
  return (
    <div className="panel is-dims">
      <span className="p-h">
        This scene, to scale<span>from the labels of its messages</span>
      </span>
      <div className="dims" role="img" aria-label={dimsSentence(dims)}>
        {dims.map((d) => (
          <div key={d.text} className="dim" style={{ '--from': `${d.from}%`, '--to': `${d.to}%` } as CSSProperties}>
            <b className="num">{d.text}</b>
            <span>{d.what}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
