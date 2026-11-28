import { ExternalLink, FileCode2 } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { InsideView } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { stepLines } from '../../lib/inside'
import { sourceLine } from '../../lib/touches'
import { useGuess } from './guess'

const KEYWORDS = new Set(
  'async function const let var await return if else for while do of in new class def import from export try catch finally throw yield break continue fn func struct impl pub match elif not and or None True False null true false nil void int static local end then type interface go select defer package'.split(' '),
)
const HASH_COMMENTS = /^(py|python|rb|ruby|sh|bash|shell|yaml|yml|conf|nginx|toml|ini|text|txt|pseudo)$/i

/** One line of code with its keywords in bold and its comment in the third ink (inside.css .k, .c). */
function Line({ text, lang }: { text: string; lang: string }) {
  const hash = HASH_COMMENTS.test(lang)
  const at = (() => {
    const slash = text.search(/(^|[^:])\/\//)
    const s = slash < 0 ? -1 : text.indexOf('//', slash)
    const h = hash ? text.search(/(^|\s)#/) : -1
    const hh = h < 0 ? -1 : text.indexOf('#', h)
    return [s, hh].filter((n) => n >= 0).reduce((a, b) => Math.min(a, b), Infinity)
  })()
  const code = at === Infinity ? text : text.slice(0, at)
  const comment = at === Infinity ? '' : text.slice(at)
  const parts: ReactNode[] = []
  code.split(/(\b[A-Za-z_]+\b)/).forEach((p, i) => parts.push(KEYWORDS.has(p) ? <span key={i} className="k">{p}</span> : p))
  return (
    <code>
      {parts}
      {comment && <span className="c">{comment}</span>}
      {!text && ' '}
    </code>
  )
}

/**
 * The code of an Inside view (04, the margin): its file name and the source link, which names the line it documents
 * ("Line 8 uses SET: Redis docs") and opens in a new tab; then the code, numbered, with the lines of this step in the
 * highlighter and the lines run before them in the wash. With "Guess the next line" on, the lines are buttons: pick
 * the line that runs next, then the step says whether it was.
 */
export function CodePanel({ view, at }: { view: InsideView; at: number }) {
  const box = useRef<HTMLPreElement>(null)
  const guessOn = useGuess((s) => s.on)
  const picks = useGuess((s) => s.picks)
  const pick = useGuess((s) => s.pick)
  const lit = stepLines(view.steps[at])
  const ran = new Set<number>()
  for (let i = 0; i < at; i++) for (const n of stepLines(view.steps[i])) if (!lit.has(n)) ran.add(n)
  const src = sourceLine(view)
  const next = stepLines(view.steps[at + 1])
  const key = `${view.id}:${at}`
  const picked = picks[key]
  const asking = guessOn && next.size > 0 && picked === undefined
  const first = Math.min(...lit)
  useLayoutEffect(() => {
    const pre = box.current
    const el = pre?.querySelector<HTMLElement>('.is-run')
    if (!pre || !el) return
    const top = el.offsetTop - pre.offsetTop
    if (top < pre.scrollTop || top + el.offsetHeight > pre.scrollTop + pre.clientHeight) pre.scrollTo({ top: Math.max(0, top - pre.clientHeight / 3) })
  }, [first, view.id])
  if (!view.code) return null
  const lines = view.code.text.split('\n')
  const nextFirst = Math.min(...next)
  return (
    <div className="code is-bleed dp-code">
      <div className="code-head">
        <FileCode2 className="ic is-s" aria-hidden />
        {view.code.title}
        {view.real && src && (
          <a className="src" href={view.real.url} target="_blank" rel="noopener noreferrer" title={`${view.real.label}: ${view.real.text} (opens in a new tab)`}>
            <ExternalLink className="ic is-s" aria-hidden />
            {src.text}
          </a>
        )}
      </div>
      {guessOn && next.size > 0 && (
        <p className={cls('dp-guess', picked !== undefined && (next.has(picked) ? 'is-right' : 'is-wrong'))} role="status">
          {picked === undefined
            ? 'Which line runs next? Pick it in the code.'
            : next.has(picked)
              ? `Right: line ${nextFirst} runs next.`
              : `Not that one: line ${nextFirst} runs next.`}
        </p>
      )}
      <pre ref={box} aria-label={`Code of this view, ${view.code.title}`}>
        {lines.map((text, i) => {
          const n = i + 1
          const state = cls('l', lit.has(n) && 'is-run', !lit.has(n) && ran.has(n) && 'is-ran', picked === n && 'is-picked', picked !== undefined && next.has(n) && 'is-next')
          if (asking)
            return (
              <button key={i} type="button" className={cls(state, 'dp-pick')} onClick={() => pick(key, n)} aria-label={`Line ${n} runs next`}>
                <i className="n">{n}</i>
                <Line text={text} lang={view.code!.lang} />
              </button>
            )
          return (
            <span key={i} className={state}>
              <i className="n">{n}</i>
              <Line text={text} lang={view.code!.lang} />
            </span>
          )
        })}
      </pre>
      {/* What the source says, at the step that runs the line it documents (or always, when no line of the code is it). */}
      {view.real && (src?.line === undefined || lit.has(src.line)) && <p className="dp-src-note">{view.real.text}</p>}
    </div>
  )
}

/**
 * The switch "Guess the next line before each step": under the code, or in the strip beside the transport, where it
 * goes at 1280 so the code shows all its lines (section 2: the hint lines give way first; inside.css).
 */
export function GuessSwitch({ inStrip }: { inStrip?: boolean }) {
  const on = useGuess((s) => s.on)
  const setOn = useGuess((s) => s.setOn)
  return (
    <label className={cls('guessline', inStrip ? 'is-strip' : 'is-margin')}>
      <button type="button" role="switch" aria-checked={on} className={cls('switch', on && 'is-on')} onClick={() => setOn(!on)} aria-label="Guess the next line before each step" />
      {inStrip ? 'Guess the next line' : 'Guess the next line before each step'}
    </label>
  )
}
