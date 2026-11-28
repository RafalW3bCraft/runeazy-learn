import { ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { paragraphs } from '@runeazy/learn-content/lessons/ideas'
import { md, mdInline } from '../../lib/markdown'
import { inWords } from './useUnderstand'

/**
 * Prose whose first paragraph is always read and the rest give way in a laptop window (DESIGN.md 2): there they fold
 * behind a button ("The rest of step 2, two paragraphs"), at 1440 they are all shown. margin.css .ex-prose does the
 * folding by size; the button opens them (.is-open, understand.css).
 */
export function FoldedProse({ markdown, rest, className }: { markdown: string; rest: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const paras = paragraphs(markdown)
  const more = paras.length - 1
  return (
    <div className={cls('idea-def ex-prose', open && 'is-open', className)}>
      {paras.map((p, i) =>
        // A list, a table or code keeps its own blocks; a plain paragraph is one <p>.
        /^(\s*[-*+] |\s*\d+\. |```|\||>)/.test(p) ? (
          <div key={i} className={cls('blk', i > 0 && 'fold')} dangerouslySetInnerHTML={{ __html: md(p) }} />
        ) : (
          <p key={i} className={i > 0 ? 'fold' : undefined} dangerouslySetInnerHTML={{ __html: mdInline(p) }} />
        ),
      )}
      {more > 0 && (
        <button type="button" className="btn is-s is-quiet unfold" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronUp className="ic is-s" aria-hidden /> : <ChevronDown className="ic is-s" aria-hidden />}
          {open ? 'Fold it again' : `${rest}, ${more === 1 ? 'one paragraph' : `${inWords(more)} paragraphs`}`}
        </button>
      )}
    </div>
  )
}
