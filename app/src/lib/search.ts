import { getTech } from '@runeazy/learn-engine/tech'
import { getLesson, loadSearchLessons } from '@runeazy/learn-content/lessons'
import { COURSE } from './course'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { PATH, pathSteps } from './path'
import type { Route } from './route'
import { plain } from '@runeazy/learn-engine/lib/text'
import { CASE_KINDS, CASES } from './casebook'
import { lowerRole, PROBLEMS, SUBJECTS } from './explore'
import { BUILD_CLOUD } from './buildCloud'
import { SOFTWARE } from './software'
import { PRODUCT_IDS } from './products'

export type SearchKind = 'topic' | 'subject' | 'tool' | 'internals' | 'service' | 'practice' | 'concept' | 'example' | 'inside' | 'real' | 'case' | 'coming' | 'step'

/**
 * Where a result outside the topics opens (2026-11-18): a Learn subject, a product in Tools, Internals or Build a
 * cloud, Build a cloud's own page, or the real cases. The search sheet turns it into a move.
 */
export interface SearchPlace {
  subject?: string
  place?: 'tools' | 'internals' | 'cloud'
  item?: string
  cases?: boolean
}

/**
 * Something the search can take you to: a topic, its live system or its quiz (practice), one of its concepts
 * (an idea of the Learn step), an example or a step of one, a look inside a part or a step of it, or the real
 * company's system.
 */
export interface SearchItem {
  kind: SearchKind
  lessonId: string
  /** practice: the step it opens, the live system or the quiz. */
  path?: 'try' | 'quiz'
  /** example, step: which example of the Watch step. */
  example?: number
  /** step: which step of the example. */
  step?: number
  /** concept: which idea of the Learn step. */
  idea?: number
  /** inside: which view, and which of its steps. */
  view?: number
  viewStep?: number
  title: string
  /** Where it lives: "Caching", or "Caching › First slow, then fast · step 3". */
  context: string
  /** concept: what it means, in a sentence. */
  about?: string
  /** Everything a query may match: lower case, letters and digits only. A step's includes its explanation. */
  text: string
  /** topic: the products on its stage ("redis") and the names it is also known by ("cdn"), folded. Naming one finds the topic as if by its title. */
  names?: string[]
  /** topic: the names of its ideas, folded ("lru eviction"): a query that names one finds the topic near the top. */
  terms?: string
  /** Not a topic: where it opens instead (a subject, a product, Build a cloud, the cases). */
  to?: SearchPlace
  /** Not written yet: shown as coming. */
  coming?: boolean
}

/**
 * Topic and Try It results open activity lists. Results for specific items open their lesson view.
 */
export function searchRoute(item: SearchItem): Route {
  const lessonId = item.lessonId
  const lesson = getLesson(lessonId)
  if (item.kind === 'practice') return { lessonId, path: item.path, ...(item.path === 'try' && { list: true }) }
  if (item.kind === 'concept') return { lessonId, path: 'learn', example: lesson && item.idea !== undefined ? ideasOf(lesson)[item.idea]?.id : undefined }
  if (item.view !== undefined) return { lessonId, path: 'inside', example: lesson?.inside?.[item.view]?.id, step: (item.viewStep ?? 0) + 1 }
  if (item.kind === 'real') return { lessonId, path: 'real' }
  if (item.example !== undefined) return { lessonId, path: 'watch', example: lesson?.walkthroughs[item.example]?.id, step: item.step === undefined ? undefined : item.step + 1 }
  return { lessonId, path: 'learn', list: true }
}

/** One name per item, different for every item (a list key). */
export const searchKey = (item: SearchItem) =>
  `${item.kind}-${item.lessonId}-${item.path ?? ''}-${item.example ?? ''}-${item.step ?? ''}-${item.idea ?? ''}-${item.view ?? ''}-${item.viewStep ?? ''}-${item.to ? `${item.to.subject ?? ''}.${item.to.place ?? ''}.${item.to.item ?? ''}.${item.to.cases ? 1 : 0}.${item.title}.${item.context}` : ''}`

export const KIND_ORDER: SearchKind[] = ['topic', 'subject', 'tool', 'internals', 'service', 'practice', 'concept', 'example', 'inside', 'real', 'case', 'coming', 'step']
const WEIGHT: Record<SearchKind, number> = { topic: 0, subject: 1, tool: 2, internals: 3, service: 4, practice: 5, concept: 6, example: 7, inside: 8, real: 9, case: 10, coming: 11, step: 12 }

/** Lower case, with everything that is not a letter or digit turned into a space: "Write-through" matches "write through". */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const strip = (markdown: string) => markdown.replace(/[*_`]/g, '')

/** The endings a stem is cut from, and the ones it is matched with again. */
const ENDINGS = ['ing', 'ies', 'ion', 'ed', 'er', 'es', 's', 'e', 'y']

/** A stem this long is a word of its own: it also finds any word that begins with it ("balanc": "balancer"). */
const LONG_STEM = 5

/**
 * The stem of a typed word, so that "cache" also finds "caching" and "cached", "queues" finds "queue", "retry"
 * finds "retries" and "balancing" finds "balancer": a common ending is cut off when at least four letters are
 * left. Short words are kept whole, and so is a final s after s, i or u, which belongs to the word ("redis",
 * "class", "status").
 */
export function stem(word: string): string {
  for (const end of ENDINGS) {
    if (end === 's' && /[siu]s$/.test(word)) continue
    if (word.endsWith(end) && word.length - end.length >= 4) return word.slice(0, -end.length)
  }
  return word
}

/**
 * A typed word as a test of a folded text: the word anywhere, as typed, or a form of it. A long stem finds any word
 * that begins with it; a short one only a whole word made of it and one of the endings, so "redis" does not find
 * "redirect" and "leases" not "least".
 */
interface Word {
  typed: string
  form?: RegExp
}

function wordOf(typed: string): Word {
  const root = stem(typed)
  if (root === typed) return { typed }
  return { typed, form: new RegExp(root.length >= LONG_STEM ? `(?:^| )${root}` : `(?:^| )${root}(?:${ENDINGS.join('|')})?(?: |$)`) }
}

/** Whether a folded text has the typed word in it: as typed, or as another form of it ("cache" in "caching"). */
const has = (text: string, word: Word) => text.includes(word.typed) || Boolean(word.form?.test(text))

/** Whether a word of a folded title starts with the typed word, or is a form of it. */
const opens = (title: string, word: Word) => ` ${title}`.includes(` ${word.typed}`) || Boolean(word.form?.test(title))

/**
 * The names a topic is also known by, that neither its title nor its text has: abbreviations and the usual terms.
 * (Its id, with spaces, is added to every topic's text as well.)
 */
const ALSO_KNOWN_AS: Record<string, string[]> = {
  'cloud-build-erasure-coding': ['coder', 'coding', 'erasure code'],
  'pg-cloud-high-availability-with-patroni': ['patronis'],
  'eviction-policies': ['tiny lfu', 'tinylfus'],
  'fine-tuning': ['tuner', 'fine tuner'],
  'clocks-ordering': ['clocks and ordering'],
  cdn: ['cdn'],
  'message-queues': ['queues'],
  replication: ['replicas'],
  sharding: ['hash'],
  'realtime-websockets': ['realtime', 'websocket', 'websockets'],
  observability: ['observability', 'monitoring'],
  'authn-authz': ['authn', 'authz', 'authentication', 'authorization'],
  crdts: ['crdt', 'crdts', 'conflict free replicated data types'],
  'design-kv-store': ['kv store', 'key value store'],
  'slos-error-budgets': ['slo', 'slos', 'sla', 'sli'],
  'outbox-cdc': ['cdc', 'change data capture'],
  'back-of-envelope': ['estimation', 'capacity estimate', 'qps', 'napkin math', 'latency numbers'],
  'data-modelling': ['data modeling', 'schema design', 'normalization', 'denormalization', 'single table design'],
  'unique-ids': ['snowflake', 'uuid', 'ulid', 'id generator', 'unique id generator'],
  'object-storage': ['s3', 'blob storage', 'file upload', 'presigned url', 'multipart upload', 'erasure coding'],
  'event-sourcing-cqrs': ['event sourcing', 'cqrs', 'event store', 'projections'],
  'batch-processing': ['mapreduce', 'etl', 'elt', 'data warehouse', 'olap', 'data lake', 'hadoop'],
  'service-discovery-mesh': ['microservices', 'service discovery', 'service mesh', 'sidecar', 'mtls', 'service registry'],
  'design-proximity-service': ['geohash', 'quadtree', 'proximity', 'nearby', 'geospatial', 'location search', 'yelp'],
}

/** Extra words that find the practice steps: "quiz caching", "play caching", "try redis". */
const PRACTICE_WORDS: Record<'try' | 'quiz', string> = {
  try: 'try play practice live system controls experiment things to try',
  quiz: 'quiz check test questions',
}

/** Everything in the course that can be searched for, in course order. Built once. */
const searchLessons = new Map((await loadSearchLessons()).map((lesson) => [lesson.meta.id, lesson]))
export const SEARCH_ITEMS: SearchItem[] = COURSE.flatMap((c) => {
  const lesson = searchLessons.get(c.id)!
  // A topic is also found by the products on its stage: "redis", "kafka".
  const products = [...new Set(lesson.scene.nodes.map((n) => getTech(n.tech)?.name).filter((name): name is string => Boolean(name)))]
  const tech = products.join(' ')
  // And by the names of its ideas and of the parts on its stage: "raft", "cache", "LRU".
  const ideas = ideasOf(lesson)
    .filter((idea) => idea.id !== 'overview')
    .map((idea) => idea.term)
    .join(' ')
  const parts = [...new Set(lesson.scene.nodes.map((n) => plain(n.label ?? '')).filter(Boolean))].join(' ')
  // And by the problems people bring, in their own words: "my page is slow" finds Page load.
  const problems = PROBLEMS.filter(([, id]) => id === c.id).map(([p]) => p).join(' ')
  const items: SearchItem[] = [
    { kind: 'topic', lessonId: c.id, title: c.title, context: `System design › ${c.module}`, about: lesson.meta.summary, text: fold(`${c.title} ${c.id} ${(ALSO_KNOWN_AS[c.id] ?? []).join(' ')} ${c.module} ${lesson.meta.summary} ${tech} ${ideas} ${parts} ${problems}`), names: [...products, ...(ALSO_KNOWN_AS[c.id] ?? [])].map(fold), terms: fold(ideas) },
  ]
  for (const path of ['try', 'quiz'] as const) {
    if (!pathSteps(lesson).includes(path)) continue
    const title = `${PATH[path].title}: ${c.title}`
    items.push({ kind: 'practice', lessonId: c.id, path, title, context: `${c.title} · ${PATH[path].label}`, about: PATH[path].about, text: fold(`${title} ${PATH[path].label} ${PRACTICE_WORDS[path]}`) })
  }
  ideasOf(lesson).forEach((idea, i) => {
    if (idea.id === 'overview') return
    const about = strip(idea.text)
    items.push({ kind: 'concept', lessonId: c.id, idea: i, title: idea.term, context: c.title, about, text: fold(`${idea.term} ${about} ${c.title}`) })
  })
  lesson.walkthroughs.forEach((w, e) => {
    items.push({ kind: 'example', lessonId: c.id, example: e, title: w.title, context: `${c.title} · example ${e + 1}`, about: w.summary, text: fold(`${w.title} ${w.summary} ${c.title}`) })
    w.steps.forEach((s, k) => {
      items.push({ kind: 'step', lessonId: c.id, example: e, step: k, title: s.title, context: `${c.title} › ${w.title} · step ${k + 1}`, text: fold(`${s.title} ${s.subtitle} ${strip(s.text)} ${c.title}`) })
    })
  })
  ;(lesson.inside ?? []).forEach((v, i) => {
    const part = plain(lesson.scene.nodes.find((n) => n.id === v.part)?.label ?? v.part)
    items.push({ kind: 'inside', lessonId: c.id, view: i, title: v.title, context: `${c.title} · inside ${part}`, about: v.summary, text: fold(`${v.title} ${v.summary} ${v.boxes.map((b) => b.label).join(' ')} ${c.title}`) })
    v.steps.forEach((s, k) => {
      items.push({ kind: 'step', lessonId: c.id, view: i, viewStep: k, title: s.title, context: `${c.title} › ${v.title} · step ${k + 1}`, text: fold(`${s.title} ${strip(s.text)} ${c.title}`) })
    })
  })
  if (lesson.real) {
    const r = lesson.real
    items.push({ kind: 'real', lessonId: c.id, title: `${r.company}: ${r.system}`, context: `${c.title} · real world`, about: r.headline, text: fold(`${r.company} ${r.system} ${r.headline} ${c.title}`) })
  }
  return items
})

/** Everything outside the topics: Learn's subjects, every product in its three places, Build a cloud, the cases, and what is coming. */
function moreItems(): SearchItem[] {
  const out: SearchItem[] = []
  const comingItem = (name: string, about: string, context: string, to: SearchPlace): SearchItem => ({ kind: 'coming', lessonId: '', title: name, context, about, text: fold(`${name} ${about} ${context}`), to, coming: true })
  for (const s of SUBJECTS.filter((x) => !PRODUCT_IDS.has(x.id))) {
    out.push({ kind: 'subject', lessonId: '', title: s.name, context: `Learn · ${s.kind === 'Concept' ? 'Ideas' : s.kind}`, about: s.about, text: fold(`${s.name} ${s.id} ${s.about} ${s.levels.map((l) => l.name).join(' ')}`), to: { subject: s.id } })
    for (const l of s.levels) for (const i of l.items) if (typeof i !== 'string') out.push(comingItem(i.name, i.about, `${s.name} › ${l.name} · coming`, { subject: s.id }))
  }
  const PLACE = { use: ['tools', 'tool', 'Tools'], inside: ['internals', 'internals', 'Internals'], cloud: ['cloud', 'service', 'Build a cloud'] } as const
  for (const sw of SOFTWARE) {
    const also = [sw.licence ?? '', ...sw.includes].join(' ')
    for (const t of ['use', 'inside', 'cloud'] as const) {
      const lv = sw.page.levels.filter((l) => l.track === t)
      if (!lv.length) continue
      const [place, kind, label] = PLACE[t]
      const title = t === 'use' ? sw.name : t === 'inside' ? `Inside ${sw.name}` : `${sw.name} as a service`
      const who = t === 'use' ? sw.page.useFor : t === 'inside' ? sw.page.insideFor : sw.page.cloudFor
      out.push({ kind, lessonId: '', title, context: `${label}${who ? ` · for ${lowerRole(who)}` : ''}`, about: sw.about, text: fold(`${title} ${sw.name} ${sw.id} ${label} ${sw.about} ${also} ${lv.map((l) => l.name).join(' ')}`), names: [fold(sw.name)], to: { place, item: sw.id } })
      for (const l of lv) for (const i of l.items) if (typeof i !== 'string' && !i.product) out.push(comingItem(i.name, i.about, `${sw.name} › ${label} · coming`, { place, item: sw.id }))
    }
  }
  const cloud = BUILD_CLOUD
  out.push({ kind: 'service', lessonId: '', title: 'Build a cloud', context: cloud.name, about: cloud.about, text: fold(`${cloud.name} build a cloud data centre data center ${cloud.about} ${cloud.levels.map((l) => l.name).join(' ')}`), to: { place: 'cloud' } })
  for (const l of cloud.levels) for (const i of l.items) if (typeof i !== 'string' && !i.product) out.push(comingItem(i.name, i.about, `Build a cloud › ${l.name} · coming`, { place: 'cloud', item: 'how-a-cloud-is-built' }))
  for (const c of CASES) out.push({ kind: 'case', lessonId: c.topic, title: `${c.company}: ${c.system}`, context: `Real systems · ${CASE_KINDS[c.kind].label} · ${c.year} · coming`, about: c.teaches, text: fold(`${c.company} ${c.system} ${c.teaches} ${c.source} ${CASE_KINDS[c.kind].label} ${c.year}`), to: { cases: true }, coming: true })
  return out
}
SEARCH_ITEMS.push(...moreItems())

/** How many things of each kind there are to find. */
const countKinds = (items: readonly SearchItem[]) => Object.fromEntries(KIND_ORDER.map((k) => [k, items.filter((i) => i.kind === k).length])) as Record<SearchKind, number>
export const SEARCH_COUNTS = countKinds(SEARCH_ITEMS)

/**
 * What matches a query: every word typed must appear somewhere in the item (in any order, ignoring case and
 * punctuation), as typed or by its stem ("cache" finds "Caching"). A title that starts with the query comes
 * first (and a topic with the product named on its stage, "redis", or by a name it is also known by, "cdn"), then a title with a word that starts with it, then any title match, then matches in the description.
 * Within those, topics come before their practice steps, then concepts, examples, and single steps last. With
 * nothing typed: the topics, or everything of the kind asked for.
 */
export function search(query: string, kind?: SearchKind, limit = 80, items: readonly SearchItem[] = SEARCH_ITEMS): SearchItem[] {
  const q = fold(query)
  const words = q.split(' ').filter(Boolean)
  const pool = kind ? items.filter((i) => i.kind === kind) : items
  if (!words.length) {
    if (!kind) return items.filter((i) => i.kind === 'topic')
    return kind === 'concept' ? [...pool].sort((a, b) => a.title.localeCompare(b.title)) : pool.slice(0, 400)
  }
  const tests = words.map(wordOf)
  const practiceIntent = words.length > 1 ? /^(try|play|practice|quiz|check|test) (.+)$/.exec(q) : null
  const ranked = pool
    .filter((i) => tests.every((w) => has(i.text, w)))
    .map((item, order) => {
      const title = fold(item.title)
      const inTitle = tests.every((w) => has(title, w))
      // The title starts with what was typed, or its first words are forms of the words typed ("Caching" for "cache").
      const lead = title.split(' ')
      const starts = title.startsWith(q) || named(item, q) || (tests.length <= lead.length && tests.every((w, k) => lead[k] === w.typed || Boolean(w.form?.test(lead[k]))))
      const opened = inTitle && tests.every((w) => opens(title, w))
      // A topic whose idea names the query ("eviction": Caching, for its idea LRU eviction) ranks as a title match.
      const byTerm = item.kind === 'topic' && Boolean(item.terms) && tests.every((w) => opens(item.terms!, w))
      const base = starts ? 0 : opened ? 1 : inTitle ? 2 : 3
      // A single step whose title starts with the query does not lead: it stands with the other title matches.
      const rank = item.kind === 'step' && base === 0 ? 1 : base
      // A topic with a word of its title that begins with the query comes right after the topics that start with
      // it: "hash" finds "Sharding & Consistent Hashing" before the concepts and steps whose titles begin with "Hash".
      // A topic found by one of its idea names comes after the ideas so named and before the single steps.
      const exactTopic = item.kind === 'topic' && fold(item.lessonId) === q
      const practiceStep = practiceIntent && item.kind === 'practice' && item.path === (/^(quiz|check|test)$/.test(practiceIntent[1]) ? 'quiz' : 'try')
      const lessonTitle = practiceStep ? fold(getLesson(item.lessonId)?.meta.title ?? '') : ''
      const practiceMatch = practiceStep && (lessonTitle === practiceIntent[2] || fold(item.lessonId) === practiceIntent[2])
      // "check raft" opens the quiz of "Consensus: Raft and Paxos": every word after the verb begins a word of its title.
      const practiceByWord = practiceStep && !practiceMatch && practiceIntent[2].split(' ').map(wordOf).every((w) => opens(lessonTitle, w))
      const exactAlias = item.kind === 'topic' && ALSO_KNOWN_AS[item.lessonId]?.some((alias) => fold(alias) === q)
      const score = exactTopic ? -3 : practiceMatch ? -2 : practiceByWord ? -1.5 : exactAlias ? -1 : !starts && opened && item.kind === 'topic' ? 1 : !starts && !opened && byTerm ? 15 : rank * 10 + WEIGHT[item.kind]
      // A page of another kind whose own title starts with the query: the product "PostgreSQL" for "postgresql".
      return { item, rank: score, order, own: rank === 0 && item.kind !== 'topic' }
    })
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
  if (ranked.length <= limit) return ranked.map((r) => r.item)
  // Many topics show a product on their stage and rank first. They must not push the product's own pages off the
  // end of the list, so those pages take the last places when the list is cut.
  const kept = ranked.slice(0, limit)
  const cut = ranked.slice(limit).filter((r) => r.own).slice(0, limit)
  return [...kept.slice(0, limit - cut.length), ...cut].map((r) => r.item)
}

/** Whether the query names a product on a topic's stage or a name it is also known by, whole or as it is being typed ("postgres", "kafk"). */
const named = (item: SearchItem, q: string) => Boolean(item.names?.some((name) => name === q || (q.length >= 4 && name.startsWith(q))))

/** How many matches a query has of each kind, for the filter chips. */
export function searchCounts(query: string, items: readonly SearchItem[] = SEARCH_ITEMS): Record<SearchKind, number> {
  const words = fold(query).split(' ').filter(Boolean).map(wordOf)
  if (!words.length) return items === SEARCH_ITEMS ? SEARCH_COUNTS : countKinds(items)
  const counts = Object.fromEntries(KIND_ORDER.map((k) => [k, 0])) as Record<SearchKind, number>
  for (const i of items) if (words.every((w) => has(i.text, w))) counts[i.kind]++
  return counts
}

/**
 * How many single-letter edits turn one word into another, a swap of two neighbours counting as one ("kafak" →
 * "kafka"), stopping early past `most`.
 */
function edits(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1
  let before: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let low = i
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1)
      row[j] = d
      low = Math.min(low, d)
    }
    if (low > most) return most + 1
    before = prev
    prev = row
  }
  return prev[b.length]
}

/** How many letters two words share at their start. */
const sharedStart = (a: string, b: string) => {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}

/** The words the course uses in its names: topic titles, idea names, products and other names. Built once. */
const vocabularies = new WeakMap<readonly SearchItem[], string[]>()
function words(items: readonly SearchItem[]): string[] {
  const vocabulary = vocabularies.get(items)
  if (vocabulary) return vocabulary
  const all = new Set<string>()
  for (const i of items) {
    if (i.kind === 'step') continue
    for (const w of fold(`${i.title} ${(i.names ?? []).join(' ')} ${i.terms ?? ''}`).split(' ')) if (w.length >= 3 && !/^\d+$/.test(w)) all.add(w)
  }
  const built = [...all]
  vocabularies.set(items, built)
  return built
}

/**
 * "Did you mean": for a query that finds nothing, the same query with each word that matches nothing replaced by the
 * nearest word the course uses ("chache" → "cache", "kafak" → "kafka"), if that query finds something. One or two
 * edits, by the word's length; short words are left alone.
 */
export function didYouMean(query: string, items: readonly SearchItem[] = SEARCH_ITEMS): string | undefined {
  const typed = fold(query).split(' ').filter(Boolean)
  if (!typed.length || search(query, undefined, 1, items).length) return undefined
  const vocab = words(items)
  let changed = false
  const fixed = typed.map((w) => {
    if (w.length < 4 || items.some((i) => has(i.text, wordOf(w)))) return w
    // Two words run together: "loadbalancer" → "load balancer".
    const known = new Set(vocab)
    for (let k = 3; k <= w.length - 3; k++) {
      if (known.has(w.slice(0, k)) && known.has(w.slice(k))) {
        changed = true
        return `${w.slice(0, k)} ${w.slice(k)}`
      }
    }
    const most = w.length >= 7 ? 2 : 1
    let best: string | undefined
    let bestD = most + 1
    for (const v of vocab) {
      const d = edits(w, v, most)
      // On a tie, the word that shares more of its start with what was typed ("shardng": sharding, not sharing).
      if (d < bestD || (d === bestD && best && sharedStart(w, v) > sharedStart(w, best))) {
        best = v
        bestD = d
      }
    }
    if (!best) return w
    changed = true
    return best
  })
  if (!changed) return undefined
  const guess = fixed.join(' ')
  return search(guess, undefined, 1, items).length ? guess : undefined
}

/** The parts of a title to highlight for a query: the words typed, and their stems, wherever they start a word. */
export function marks(title: string, query: string): { text: string; hit: boolean }[] {
  const roots = [...new Set(fold(query).split(' ').filter((w) => w.length >= 2).flatMap((w) => [w, stem(w)]))].sort((a, b) => b.length - a.length)
  if (!roots.length) return [{ text: title, hit: false }]
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${roots.map(escape).join('|')})`, 'giu')
  const out: { text: string; hit: boolean }[] = []
  let last = 0
  for (const m of title.matchAll(re)) {
    if (m.index! > last) out.push({ text: title.slice(last, m.index), hit: false })
    out.push({ text: m[0], hit: true })
    last = m.index! + m[0].length
  }
  if (last < title.length) out.push({ text: title.slice(last), hit: false })
  return out
}
