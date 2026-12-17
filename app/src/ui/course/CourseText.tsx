import { Fragment, type ReactNode } from 'react'
import { Lexer, type Token, type Tokens } from 'marked'

/**
 * A teacher's note, drawn safely. A course link can be made by anyone, so its markdown is never turned into HTML: it is
 * read into tokens, and only an allowlist is drawn, as React elements: paragraphs, emphasis, lists, inline code, code
 * blocks and `https:` links. Everything else (raw HTML, images, headings, tables) is drawn as its plain text.
 */
export function CourseText({ markdown }: { markdown: string }) {
  return <div className="course-text space-y-2 leading-relaxed">{blocks(new Lexer().lex(markdown))}</div>
}

/** A link's address when it may be followed: `https:` only. */
export function safeHref(href: string): URL | undefined {
  try {
    const url = new URL(href)
    return url.protocol === 'https:' && url.hostname ? url : undefined
  } catch {
    return undefined
  }
}

function blocks(tokens: Token[]): ReactNode[] {
  return tokens.map((t, i) => {
    switch (t.type) {
      case 'space':
        return null
      case 'paragraph':
        return <p key={i}>{inline((t as Tokens.Paragraph).tokens)}</p>
      case 'list': {
        const list = t as Tokens.List
        const items = list.items.map((item, j) => <li key={j}>{blocks(item.tokens)}</li>)
        return list.ordered ? <ol key={i} className="list-decimal pl-6">{items}</ol> : <ul key={i} className="list-disc pl-6">{items}</ul>
      }
      case 'code':
        return (
          <pre key={i} className="overflow-x-auto rounded-md bg-muted p-3 text-sm">
            <code>{(t as Tokens.Code).text}</code>
          </pre>
        )
      case 'text': {
        const text = t as Tokens.Text
        return <Fragment key={i}>{text.tokens ? inline(text.tokens) : text.text}</Fragment>
      }
      case 'heading':
        return <p key={i}>{inline((t as Tokens.Heading).tokens)}</p>
      default:
        // Raw HTML, tables, quotes, rules: shown as the text they were written as, never as markup.
        return <p key={i}>{'raw' in t ? String(t.raw).trim() : ''}</p>
    }
  })
}

function inline(tokens: Token[] | undefined): ReactNode[] {
  return (tokens ?? []).map((t, i) => {
    switch (t.type) {
      case 'strong':
        return <strong key={i}>{inline((t as Tokens.Strong).tokens)}</strong>
      case 'em':
        return <em key={i}>{inline((t as Tokens.Em).tokens)}</em>
      case 'codespan':
        return <code key={i} className="rounded bg-muted px-1 text-sm">{(t as Tokens.Codespan).text}</code>
      case 'br':
        return <br key={i} />
      case 'link': {
        const link = t as Tokens.Link
        const url = safeHref(link.href)
        if (!url) return <Fragment key={i}>{inline(link.tokens)}</Fragment>
        return (
          <a key={i} href={url.href} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
            {inline(link.tokens)}
            <span className="ml-1 text-xs text-muted-foreground">({url.hostname})</span>
          </a>
        )
      }
      case 'text':
      case 'escape': {
        const text = t as Tokens.Text
        return <Fragment key={i}>{text.tokens ? inline(text.tokens) : decodeEntities(text.text)}</Fragment>
      }
      case 'image':
        return <Fragment key={i}>{(t as Tokens.Image).text}</Fragment>
      default:
        return <Fragment key={i}>{'raw' in t ? String(t.raw) : ''}</Fragment>
    }
  })
}

/** marked escapes `&`, `<`, `>` and quotes in text; React escapes them again, so they are put back first. */
const decodeEntities = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]!)
