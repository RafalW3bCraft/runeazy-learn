import { CornerDownLeft, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { didYouMean, fold, KIND_ORDER, marks, SEARCH_ITEMS, search, searchCounts, searchKey, searchRoute, type SearchItem, type SearchKind } from '../../lib/search'
import { useAppStore } from '../../store/useAppStore'
import { useHomeView, type HomeView } from '../explore/homeView'
import { Chip } from '@runeazy/learn-engine/parts/Chip'
import { IconButton } from '../parts/IconButton'

/** What each kind of result is called, one and many (DESIGN.md 3 vocabulary). */
const KIND: Record<SearchKind, string> = { topic: 'Topic', subject: 'Learn', tool: 'Tools', internals: 'Internals', service: 'Build a cloud', practice: 'Practise', concept: 'Idea', example: 'Example', inside: 'Inside', real: 'Real system', case: 'Real case', coming: 'Coming', step: 'Step' }
const KINDS: Record<SearchKind, string> = { topic: 'Topics', subject: 'Learn', tool: 'Tools', internals: 'Internals', service: 'Build a cloud', practice: 'Practise', concept: 'Ideas', example: 'Examples', inside: 'Inside views', real: 'Real systems', case: 'Real cases', coming: 'Coming', step: 'Steps' }

/**
 * The search sheet under the bar (Cmd K, Ctrl K or "/"): everything in the app. Topics, ideas, examples, Inside views,
 * real systems and steps; Learn's subjects; every product in Tools, Internals and Build a cloud; the real cases; and what
 * is coming. Each a deep link (lib/search.ts, as the old search palette). Arrows move, Tab narrows, Enter opens, Esc closes.
 */
/** Open a search result: one navigate(), one address. A subject, a product, Build a cloud or a case opens its place on home. */
export function openSearchItem(item: SearchItem) {
  const to = item.to
  if (to) {
    const view: HomeView = to.cases ? { view: 'cases' } : to.place ? { view: 'software', place: to.place, item: to.item } : { view: 'topics', subject: to.subject }
    useHomeView.getState().set(view)
    useAppStore.getState().navigate({})
    if (typeof document !== 'undefined') document.querySelector('.bts-page')?.scrollTo({ top: 0 })
    return
  }
  useAppStore.getState().navigate(searchRoute(item))
}

/** How many results of each kind "All" shows before "See all": topics and real systems first, single steps last. */
const PER_KIND: Record<SearchKind, number> = { topic: 4, subject: 2, tool: 4, internals: 3, service: 2, practice: 2, concept: 4, example: 3, inside: 3, real: 3, case: 3, coming: 4, step: 3 }

/** A product's own places, shown first when the query names a product. */
const PRODUCT_KINDS: SearchKind[] = ['tool', 'internals', 'service']

/** The kinds offered as filters before anything is typed. */
const MAIN_KINDS: SearchKind[] = ['topic', 'subject', 'tool', 'internals', 'service', 'real', 'case']
const AVAILABLE_KINDS = KIND_ORDER

/** Searches that show what the course holds, for an empty search. */
const SUGGESTED = ['cache', 'my page is slow', 'postgresql', 'inside kubernetes', 'kafka', 'build a cloud', 'netflix', 'gpu']

/** The last searches that led somewhere, newest first: kept in this browser only. */
const RECENT_KEY = 'search-recent'
function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 5) : []
  } catch {
    return []
  }
}
function saveRecent(query: string) {
  const q = query.trim()
  if (!q) return
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([q, ...loadRecent().filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, 5)))
  } catch {
    // Storage blocked: recent searches are simply not kept.
  }
}

/** A title with the words typed marked. */
function Marked({ title, query }: { title: string; query: string }) {
  return (
    <>
      {marks(title, query).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  )
}

export function SearchSheet({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<SearchKind | undefined>()
  const [at, setAt] = useState(0)
  const [recent, setRecent] = useState(loadRecent)
  const typed = query.trim()
  // A query that finds nothing is searched again as its nearest spelling, and says so.
  const fixed = useMemo(() => (typed ? didYouMean(typed, SEARCH_ITEMS) : undefined), [typed])
  const q = fixed ?? query
  const counts = useMemo(() => searchCounts(q, SEARCH_ITEMS), [q])
  const total = KIND_ORDER.reduce((n, k) => n + counts[k], 0)
  // With something typed and no kind chosen, the results stand in groups by kind, the first few of each.
  const groups = useMemo(
    () => {
      if (!typed || kind) return []
      // A query that names a product ("kubernetes", "postgres") shows that product first: Tools, Internals, Build a cloud.
      const named = search(q, 'tool', 1, SEARCH_ITEMS)[0]
      const product = named && fold(named.title).startsWith(fold(q))
      const order = product ? [...PRODUCT_KINDS, ...KIND_ORDER.filter((k) => !PRODUCT_KINDS.includes(k))] : KIND_ORDER
      return order.map((k) => ({ kind: k, items: search(q, k, PER_KIND[k], SEARCH_ITEMS), count: counts[k] })).filter((g) => g.items.length)
    },
    [typed, kind, q, counts],
  )
  const results = useMemo(() => (typed && !kind ? groups.flatMap((g) => g.items) : search(q, kind, typed ? 60 : 400, SEARCH_ITEMS)), [typed, kind, groups, q])
  const list = useRef<HTMLUListElement>(null)
  // Choosing a chip or a kind keeps the keyboard in the field: the chip itself goes away once results show.
  const field = useRef<HTMLInputElement>(null)
  const refocus = () => requestAnimationFrame(() => field.current?.focus())
  const pick = (item: SearchItem | undefined) => {
    if (!item) return
    if (typed) saveRecent(fixed ?? typed)
    openSearchItem(item)
    onClose()
  }
  useEffect(() => {
    list.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [at])
  const cycle = (by: number) => {
    const order: (SearchKind | undefined)[] = [undefined, ...AVAILABLE_KINDS]
    setKind(order[(order.indexOf(kind) + by + order.length) % order.length])
    setAt(0)
  }
  const ask = (text: string) => {
    setQuery(text)
    setKind(undefined)
    setAt(0)
    refocus()
  }
  const row = (item: SearchItem, i: number) => (
    <li key={searchKey(item)} role="option" aria-selected={i === at} data-i={i}>
      <button type="button" className={cls('sheet-row', i === at && 'is-on')} onMouseEnter={() => setAt(i)} onClick={() => pick(item)}>
        <span className="sr-t">
          <b>
            <Marked title={item.title} query={q} />
          </b>
          <span>
            {item.context}
            {item.about && ` · ${item.about}`}
          </span>
        </span>
        <Chip>{item.path === 'quiz' ? 'Quiz' : item.path === 'try' ? 'Try it' : KIND[item.kind]}</Chip>
        {i === at && <CornerDownLeft className="ic is-s" aria-hidden />}
      </button>
    </li>
  )
  let n = 0
  return (
    <>
      <div className="sheet-scrim" onMouseDown={onClose} />
      <div className="sheet" role="dialog" aria-label="Search">
        <div className="sheet-in">
          <Search className="ic" aria-hidden />
          <input
            ref={field}
            autoFocus
            value={query}
            placeholder="Search topics, tools, internals, real systems, or a problem"
            aria-label="Search everything"
            onChange={(e) => {
              setQuery(e.target.value)
              setAt(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setAt((i) => Math.min(results.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setAt((i) => Math.max(0, i - 1))
              } else if (e.key === 'Tab') {
                e.preventDefault()
                cycle(e.shiftKey ? -1 : 1)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                pick(results[at])
              } else if (e.key === 'Escape') {
                e.preventDefault()
                onClose()
              }
            }}
          />
          <IconButton label="Close the search (Esc)" onClick={onClose}>
            <X className="ic" aria-hidden />
          </IconButton>
        </div>
        <div className="sheet-kinds seg" role="group" aria-label="What to search">
          <button type="button" className={cls(!kind && 'is-on')} aria-pressed={!kind} onClick={() => (setKind(undefined), setAt(0), refocus())}>
            All{typed && <span className="num">{total}</span>}
          </button>
          {AVAILABLE_KINDS.filter((k) => (typed ? counts[k] > 0 || kind === k : MAIN_KINDS.includes(k))).map((k) => (
            <button key={k} type="button" className={cls(kind === k && 'is-on')} aria-pressed={kind === k} disabled={counts[k] === 0} onClick={() => (setKind(k), setAt(0), refocus())}>
              {KINDS[k]}
              {typed && <span className="num">{counts[k]}</span>}
            </button>
          ))}
        </div>
        {fixed && (
          <p className="sheet-dym" aria-live="polite">
            No results for <b>{typed}</b>. Showing results for <b>{fixed}</b>.
          </p>
        )}
        {!typed && !kind && (
          <div className="sheet-start">
            {recent.length > 0 && (
              <div className="sheet-sug">
                <span className="sheet-sug-h">Recent</span>
                {recent.map((r) => (
                  <button key={r} type="button" className="sheet-chip" onClick={() => ask(r)}>
                    {r}
                  </button>
                ))}
                <button
                  type="button"
                  className="lnk"
                  onClick={() => {
                    try {
                      localStorage.removeItem(RECENT_KEY)
                    } catch {
                      // Storage blocked: nothing to clear.
                    }
                    setRecent([])
                    refocus()
                  }}
                >
                  Clear
                </button>
              </div>
            )}
            <div className="sheet-sug">
              <span className="sheet-sug-h">Try</span>
              {SUGGESTED.map((r) => (
                <button key={r} type="button" className="sheet-chip" onClick={() => ask(r)}>
                  {r}
                </button>
              ))}
            </div>
            <p className="sheet-sug-h sheet-all-h">All {counts.topic} topics</p>
          </div>
        )}
        {results.length > 0 ? (
          <ul className="sheet-list" ref={list} role="listbox" aria-label="Results">
            {groups.length
              ? groups.map((g) => (
                  <li key={g.kind} className="sheet-group" role="presentation">
                    <div className="sheet-gh">
                      <span>{KINDS[g.kind]}</span>
                      {g.count > g.items.length && (
                        <button type="button" className="lnk" onClick={() => (setKind(g.kind), setAt(0), refocus())}>
                          See all {g.count}
                        </button>
                      )}
                    </div>
                    <ul role="presentation">{g.items.map((item) => row(item, n++))}</ul>
                  </li>
                ))
              : results.map((item, i) => row(item, i))}
          </ul>
        ) : (
          <p className="sheet-empty">
            Nothing matches <b>{query}</b>
            {kind ? ` in ${KINDS[kind].toLowerCase()}` : ''}. Try a shorter word, such as "cache", "429" or "replica".
          </p>
        )}
        <p className="sheet-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> to move
          </span>
          <span>
            <kbd>Tab</kbd> to narrow
          </span>
          <span>
            <kbd>Enter</kbd> to open
          </span>
        </p>
      </div>
    </>
  )
}
