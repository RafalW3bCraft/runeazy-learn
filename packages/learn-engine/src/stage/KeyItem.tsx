import type { MessageKind } from '../types'

/** The drawn shape of each kind of message (stage.css .tok): a full circle, a square, a triangle, a ring, a cross. */
export function MessageShape({ kind, className }: { kind: MessageKind; className?: string }) {
  const c = `tok ${{ request: 'ask', answer: 'ok', slow: 'slow', background: 'work', failed: 'bad' }[kind]}${className ? ` ${className}` : ''}`
  return (
    <svg className={c} viewBox="0 0 16 16" aria-hidden>
      {kind === 'request' && <circle className="f" cx="8" cy="8" r="6.5" />}
      {kind === 'answer' && <rect className="f" x="2.25" y="2.25" width="11.5" height="11.5" rx="1.5" />}
      {kind === 'slow' && <path className="f" d="M8 1.6 15 14H1z" />}
      {kind === 'background' && (
        <>
          <circle className="f" cx="8" cy="8" r="6.6" />
          <circle className="h" cx="8" cy="8" r="2.6" />
        </>
      )}
      {kind === 'failed' && (
        <>
          <path className="o" d="M3.6 3.6l8.8 8.8M12.4 3.6l-8.8 8.8" />
          <path className="f" d="M3.6 3.6l8.8 8.8M12.4 3.6l-8.8 8.8" />
        </>
      )}
    </svg>
  )
}

/** One item of the key at the foot of the stage: a message's shape and the name this topic gives it. */
export function KeyItem({ kind, label }: { kind: MessageKind; label: string }) {
  return (
    <span className="key" title={label}>
      <MessageShape kind={kind} />
      <span className="key-n">{label}</span>
    </span>
  )
}

/**
 * The kind a legend colour of today's scene.json stands for, by its hue: amber or yellow a request, green an answer,
 * orange the slow path, blue background work, red a failure. Grey and anything else: a request.
 */
export function kindOfColour(hex: string): MessageKind {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return 'request'
  const n = parseInt(m[1], 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max - min < 0.12) return 'request'
  const d = max - min
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  if (h < 18 || h >= 330) return 'failed'
  if (h < 34) return 'slow'
  if (h < 70) return 'request'
  if (h < 170) return 'answer'
  if (h < 270) return 'background'
  return 'failed'
}
