import { marked } from 'marked'

export interface ContentTab {
  title: string
  html: string
}

/** Splits lesson markdown on `## ` headings; each section becomes a tab. */
export function splitTabs(markdown: string): ContentTab[] {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [title, ...body] = section.split('\n')
      return { title: title.trim(), html: marked.parse(body.join('\n'), { async: false }) }
    })
}

const parsed = new Map<string, string>()

/**
 * A block of lesson-authored markdown (a step's text, a lab brief) as HTML.
 * Remembered per text: the walkthrough panel redraws on every message, and the same step text must not be parsed again each time.
 */
export function md(markdown: string): string {
  let html = parsed.get(markdown)
  if (html === undefined) {
    html = marked.parse(markdown, { async: false })
    parsed.set(markdown, html)
  }
  return html
}

/** One line of lesson-authored markdown (a mission goal, a hint) as inline HTML. */
export const mdInline = (markdown: string) => marked.parseInline(markdown, { async: false })

const lists = new Map<string, string[]>()

/**
 * The numbered list under a lesson's "## Try it" heading, one entry per item (as inline HTML).
 * Topics without challenges show it as a checklist of things to try in the live system.
 */
export function tryList(markdown: string): string[] {
  const known = lists.get(markdown)
  if (known) return known
  const section = markdown.split(/^## /m).find((part) => /^try it\s*\n/i.test(part)) ?? ''
  const items: string[] = []
  for (const line of section.split('\n').slice(1)) {
    const start = /^\d+\.\s+(.*)$/.exec(line)
    if (start) items.push(start[1])
    else if (items.length && line.trim()) items[items.length - 1] += ' ' + line.trim()
  }
  const html = items.map((item) => mdInline(item))
  lists.set(markdown, html)
  return html
}

/**
 * One thing to try, split into what to do (its first sentence) and what then happens (the rest).
 * The checklist shows the first and keeps the second back until the learner has tried it.
 */
export function splitTask(html: string): [task: string, result: string] {
  const cut = /[.!?](?=\s+(?:[A-Z]|<strong>))/.exec(html)
  return cut ? [html.slice(0, cut.index + 1), html.slice(cut.index + 1).trim()] : [html, '']
}
