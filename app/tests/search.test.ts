import { describe, expect, it } from 'vitest'
import { getTech } from '@runeazy/learn-engine/tech'
import { lessons } from '@runeazy/learn-content/lessons'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { pathSteps } from '../src/lib/path'
import { fold, search, searchCounts, searchKey, searchRoute, stem, SEARCH_COUNTS, SEARCH_ITEMS } from '../src/lib/search'

/** Search finds everything in the course: topics, concepts, examples, looks inside, real systems and steps. */
describe('search', () => {
  it('knows every topic and every concept of every topic', () => {
    expect(SEARCH_COUNTS.topic).toBe(lessons.length)
    const concepts = lessons.reduce((n, l) => n + ideasOf(l).length - 1, 0)
    expect(SEARCH_COUNTS.concept).toBe(concepts)
    expect(SEARCH_COUNTS.concept).toBeGreaterThan(300)
    expect(SEARCH_COUNTS.inside).toBe(lessons.reduce((n, l) => n + (l.inside?.length ?? 0), 0))
    expect(SEARCH_COUNTS.real).toBe(lessons.filter((l) => l.real).length)
  })

  it('finds a concept by its name, whatever the case or punctuation', () => {
    for (const q of ['LRU eviction', 'lru', 'write through', 'Write-Through']) {
      const hit = search(q).find((i) => i.kind === 'concept')
      expect(hit?.lessonId, q).toBe('caching')
    }
    expect(fold('Write-through vs write-back')).toBe('write through vs write back')
  })

  it('puts a title match before a match in the description, and topics before the rest', () => {
    expect(search('caching')[0]).toMatchObject({ kind: 'topic', lessonId: 'caching' })
    // A title matches by the word or by its stem: "Caching" is a title match for "cache".
    // Deliberate change: a topic named by one of its ideas ("Edge cache") counts as a title match, so it stands
    // before the single steps (the 'eviction' review: LRU eviction and Caching above an Inside step).
    const hits = search('cache')
    const titled = (i: (typeof hits)[number]) => fold(i.title).includes('cach') || (i.kind === 'topic' && (i.terms ?? '').includes('cach'))
    const firstBody = hits.findIndex((i) => !titled(i))
    const lastTitle = hits.map(titled).lastIndexOf(true)
    if (firstBody >= 0) expect(lastTitle).toBeLessThan(firstBody)
  })

  it('ranks an idea and its topic above a single step for a word they name (eviction)', () => {
    const hits = search('eviction')
    const idea = hits.findIndex((i) => i.kind === 'concept' && i.title === 'LRU eviction')
    const topic = hits.findIndex((i) => i.kind === 'topic' && i.lessonId === 'caching')
    const step = hits.findIndex((i) => i.kind === 'step')
    expect(idea).toBeGreaterThanOrEqual(0)
    expect(topic).toBeGreaterThanOrEqual(0)
    if (step >= 0) expect(Math.max(idea, topic)).toBeLessThan(step)
  })

  it('finds a topic by a product on its stage, a look inside by its title, and a real system by its company', () => {
    expect(search('kafka', 'topic').length).toBeGreaterThan(0)
    expect(search('exact LRU cache', 'inside')[0]?.lessonId).toBe('caching')
    // A publisher can now have more cases than the UI's default result limit. Check the full index.
    for (const l of lessons) if (l.real) expect(search(l.real.company, 'real', SEARCH_ITEMS.length).some((i) => i.lessonId === l.meta.id), l.real.company).toBe(true)
  })

  it('narrows by kind, lists every concept from A to Z when nothing is typed, and counts the matches', () => {
    expect(search('', 'concept', 1000).length).toBe(SEARCH_COUNTS.concept)
    const names = search('', 'concept', 1000).map((i) => i.title)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
    expect(search('').every((i) => i.kind === 'topic')).toBe(true)
    const counts = searchCounts('replica')
    expect(search('replica', 'concept', 1000).length).toBe(counts.concept)
    expect(search('zzzz no such thing')).toEqual([])
  })

  it('finds the obvious topic first: by a word of its title, an idea, a part or a product', () => {
    expect(search('cache')[0]).toMatchObject({ kind: 'topic', lessonId: 'caching' })
    expect(search('cache', 'topic')[0]?.lessonId).toBe('caching')
    expect(search('raft', 'topic')[0]?.lessonId).toBe('consensus-raft')
    expect(search('Raft')[0]).toMatchObject({ kind: 'topic', lessonId: 'consensus-raft' })
    // An idea's name finds its topic among the topics.
    expect(search('LRU eviction', 'topic').map((i) => i.lessonId)).toContain('caching')
    // A part on the stage finds its topic.
    expect(search('Cache (Redis)', 'topic').map((i) => i.lessonId)).toContain('caching')
    expect(search('queues', 'topic')[0]?.lessonId).toBe('message-queues')
  })

  it('cuts only common endings, and keeps short words whole', () => {
    expect(stem('caching')).toBe('cach')
    expect(stem('cache')).toBe('cach')
    expect(stem('caches')).toBe('cach')
    expect(stem('queues')).toBe('queu')
    expect(stem('raft')).toBe('raft')
    expect(stem('rate')).toBe('rate')
    expect(stem('lru')).toBe('lru')
    // A final s after s, i or u is part of the word: product names and words like "class" stay whole.
    for (const word of ['redis', 'class', 'press', 'status', 'consensus']) expect(stem(word), word).toBe(word)
  })

  it('a stem finds only forms of the word, never another word that begins the same', () => {
    // "redis" is not "redi-rect"; "leases" is not "least".
    expect(search('redis').some((i) => /redirect/i.test(i.title))).toBe(false)
    expect(search('leases', undefined, 1000).some((i) => /\bleast\b/.test(i.text) && !/leas(e|es|ed|ing)?\b/.test(i.text))).toBe(false)
    // While the forms of a word still find each other.
    expect(search('caches', 'topic')[0]?.lessonId).toBe('caching')
    expect(search('cached', 'topic')[0]?.lessonId).toBe('caching')
  })

  it('finds the topic of the usual way to say it: another form of a title word, or a plural', () => {
    expect(search('load balancing')[0]).toMatchObject({ kind: 'topic', lessonId: 'load-balancer' })
    expect(search('replicas', 'topic')[0]?.lessonId).toBe('replication')
    expect(search('retry')[0]).toMatchObject({ kind: 'topic', lessonId: 'timeouts-retries-backoff' })
    expect(search('retries')[0]).toMatchObject({ kind: 'topic', lessonId: 'timeouts-retries-backoff' })
    expect(search('election', 'topic')[0]?.lessonId).toBe('leader-election-locks')
    // A word said only in a step's explanation still finds that step.
    expect(search('gossip', 'step').some((i) => i.kind === 'step' && i.lessonId === 'cap-theorem')).toBe(true)
    // The plural finds what the singular finds (no topic has the word alone: "proxy" finds HAProxy's).
    expect(search('proxies').length).toBeGreaterThan(0)
    // A word of the title that begins with the query: the topic before its own steps ("hash", "Consistent Hashing").
    expect(search('hash')[0]).toMatchObject({ kind: 'topic', lessonId: 'sharding' })
    expect(stem('retry')).toBe('retr')
    expect(stem('balancer')).toBe('balanc')
    expect(stem('replication')).toBe('replicat')
  })

  it('finds every topic by each long word of its title, cut short, in the plural, or in its -ing, -er or -y form', () => {
    /** Other forms of a word: "balancer" is also typed "balancing", "replication" "replicating", "retries" "retry". */
    const other = (w: string) =>
      [w.replace(/er$/, 'ing'), w.replace(/ing$/, 'er'), w.replace(/tion$/, 'ting'), w === 'series' ? w : w.replace(/ies$/, 'y'), w.replace(/y$/, 'ies')].filter((f) => f !== w)
    let tried = 0
    for (const l of lessons) {
      for (const word of fold(l.meta.title).split(' ').filter((w) => w.length >= 6 && /^[a-z]+$/.test(w))) {
        const forms = [word.slice(0, -1), ...(/[sy]$/.test(word) ? [] : [`${word}s`]), ...other(word)]
        tried += forms.length
        for (const q of forms) expect(search(q, 'topic', 1000).map((i) => i.lessonId), `${l.meta.id}: ${q}`).toContain(l.meta.id)
      }
    }
    expect(tried).toBeGreaterThan(100)
  })

  it('finds a topic first by the first letters of a product on its stage, as the name is typed', () => {
    for (const q of ['postgres', 'kafk', 'elastic', 'redi']) expect(search(q)[0]?.kind, q).toBe('topic')
    for (const l of lessons) {
      for (const n of l.scene.nodes) {
        const name = getTech(n.tech)?.name
        if (!name || fold(name).length < 5) continue
        const q = fold(name).slice(0, 5)
        expect(search(q, 'topic', 1000).map((i) => i.lessonId), `${l.meta.id}: ${q}`).toContain(l.meta.id)
      }
    }
  })

  it('a product finds a topic with it on the stage first', () => {
    const onStage = (id: string, name: string) => lessons.find((l) => l.meta.id === id)!.scene.nodes.some((n) => getTech(n.tech)?.name.toLowerCase() === name)
    for (const name of ['redis', 'kafka', 'nginx', 'postgresql']) {
      const first = search(name)[0]
      expect(first?.kind, name).toBe('topic')
      expect(onStage(first!.lessonId, name), `${name}: ${first?.title}`).toBe(true)
    }
    // Caching holds Redis on its stage: it is among the topics found, ahead of every step that names Redis.
    const hits = search('redis', undefined, 1000)
    const firstStep = hits.findIndex((i) => i.kind === 'step')
    expect(hits.findIndex((i) => i.lessonId === 'caching' && i.kind === 'topic')).toBeLessThan(firstStep < 0 ? Infinity : firstStep)
  })

  it('finds every topic first among topics by its id, and the usual short names', () => {
    for (const l of lessons) expect(search(l.meta.id.replace(/-/g, ' '), 'topic')[0]?.lessonId, l.meta.id).toBe(l.meta.id)
    const short: Record<string, string> = {
      cdn: 'cdn',
      observability: 'observability',
      crdt: 'crdts',
      realtime: 'realtime-websockets',
      'kv store': 'design-kv-store',
      'key value store': 'design-kv-store',
      authentication: 'authn-authz',
      slo: 'slos-error-budgets',
      cdc: 'outbox-cdc',
    }
    for (const [q, id] of Object.entries(short)) {
      expect(search(q, 'topic')[0]?.lessonId, q).toBe(id)
      expect(search(q)[0], q).toMatchObject({ kind: 'topic', lessonId: id })
    }
  })

  it("opens each topic's experiments list or quiz from search", () => {
    for (const l of lessons) {
      const id = l.meta.id
      for (const path of ['try', 'quiz'] as const) {
        const item = SEARCH_ITEMS.find((i) => i.kind === 'practice' && i.lessonId === id && i.path === path)
        expect(Boolean(item), `${id} ${path}`).toBe(pathSteps(l).includes(path))
        if (item) expect(searchRoute(item)).toEqual(path === 'try' ? { lessonId: id, path, list: true } : { lessonId: id, path })
      }
    }
    expect(search('quiz caching')[0]).toMatchObject({ kind: 'practice', lessonId: 'caching', path: 'quiz' })
    expect(search('play caching')[0]).toMatchObject({ kind: 'practice', lessonId: 'caching', path: 'try' })
    expect(search('check raft')[0]).toMatchObject({ kind: 'practice', lessonId: 'consensus-raft', path: 'quiz' })
    // The topics still come first for a plain word.
    expect(search('caching')[0]).toMatchObject({ kind: 'topic', lessonId: 'caching' })
  })

  it('gives every item a name of its own, so the list never shows two under one key', () => {
    expect(new Set(SEARCH_ITEMS.map(searchKey)).size).toBe(SEARCH_ITEMS.length)
  })

  it('gives every item somewhere to go', () => {
    for (const i of SEARCH_ITEMS) {
      expect(i.title.length).toBeGreaterThan(0)
      if (i.kind === 'concept') expect(i.idea).toBeGreaterThan(0)
      if (i.kind === 'inside') expect(i.view).toBeGreaterThanOrEqual(0)
      if (i.kind === 'step') expect(i.step !== undefined || i.viewStep !== undefined).toBe(true)
    }
  })
})

describe('did you mean, and the words marked', () => {
  it('corrects a misspelled word to one the course uses, only when the search finds nothing', async () => {
    const { didYouMean } = await import('../src/lib/search')
    // ("chache" now finds ChaCha20, in WireGuard's internals: a swap of two letters is the misspelling tested.)
    expect(didYouMean('cahce')).toBe('cache')
    expect(didYouMean('kafak')).toBe('kafka')
    expect(didYouMean('shardng')).toBe('sharding')
    expect(didYouMean('consistant hashing')).toBe('consistent hashing')
    // A query that finds something, or nothing close, is left alone.
    expect(didYouMean('cache')).toBeUndefined()
    expect(didYouMean('xyzzyq')).toBeUndefined()
  })

  it('marks the words typed, and their stems, where they start a word', async () => {
    const { marks } = await import('../src/lib/search')
    expect(marks('Caching layers', 'cache').filter((p) => p.hit).map((p) => p.text)).toEqual(['Cach'])
    expect(marks('How a load balancer notices', 'load balancer').filter((p) => p.hit).map((p) => p.text)).toEqual(['load', 'balancer'])
    expect(marks('Overload', 'load').some((p) => p.hit)).toBe(false)
  })

  it('finds everything outside the topics too: subjects, products in their three places, Build a cloud, cases, problems', () => {
    const first = (q: string) => search(q)[0]
    expect(search('postgresql').some((i) => i.kind === 'tool' && i.to?.place === 'tools' && i.to.item === 'postgresql')).toBe(true)
    expect(search('inside postgresql').some((i) => i.kind === 'internals' && i.to?.item === 'postgresql')).toBe(true)
    // However many topics show PostgreSQL on their stage, the product's own page stays on the list, after them.
    const crowd = Array.from({ length: 200 }, (_, n) => ({ ...search('postgresql', 'topic')[0]!, title: `Topic ${n}` }))
    const tool = SEARCH_ITEMS.find((i) => i.kind === 'tool' && i.to?.item === 'postgresql')!
    const cut = search('postgresql', undefined, 80, [...crowd, tool])
    expect(cut.length).toBe(80)
    expect(cut[0]?.kind).toBe('topic')
    expect(cut.at(-1)).toBe(tool)
    expect(search('postgresql as a service').some((i) => i.kind === 'service' && i.to?.place === 'cloud')).toBe(true)
    expect(search('build a cloud').some((i) => i.kind === 'service' && i.to?.place === 'cloud' && !i.to.item)).toBe(true)
    expect(search('distributed computing').some((i) => i.kind === 'subject' && i.to?.subject === 'distributed')).toBe(true)
    expect(search('bigtable').some((i) => i.kind === 'case' && i.to?.cases)).toBe(true)
    expect(first('my page is slow')?.lessonId).toBe('page-load')
  })

  it('lists coming software topics in search, so anyone can find one to write', () => {
    const coming = SEARCH_ITEMS.filter((item) => item.kind === 'coming')
    for (const place of ['tools', 'internals', 'cloud'] as const)
      expect(coming.some((item) => item.to?.place === place), place).toBe(true)
  })
})

