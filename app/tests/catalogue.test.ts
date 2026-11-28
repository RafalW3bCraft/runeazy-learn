import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { writeTopicHref } from '../src/lib/contribute'
import { SUBJECTS } from '../src/lib/explore'
import { parseRoute, topicPath } from '../src/lib/route'
import { search, SEARCH_ITEMS, searchCounts } from '../src/lib/search'
import { SOFTWARE, softwarePage } from '../src/lib/software'

// RunEazy Learn is open source and public: there is no beta list and no switch that hides a topic. A topic not
// written yet shows as coming, with a link to help write it. These tests fail if anything is held back again.
describe('the public catalogue', () => {
  it('opens every written topic by its own address', () => {
    for (const subject of SUBJECTS)
      for (const level of subject.levels)
        for (const item of level.items)
          if (typeof item === 'string' && getLesson(item)) expect(parseRoute(topicPath(item)).lessonId, item).toBe(item)
  })

  it('opens every topic the sitemap lists (build/sitemap.mjs reads each lesson folder\'s meta.json)', () => {
    const dir = path.resolve('packages/learn-content/src/lessons')
    const ids = readdirSync(dir).map((d) => path.join(dir, d, 'meta.json')).filter(existsSync).map((f) => JSON.parse(readFileSync(f, 'utf8')).id)
    expect(ids.length).toBeGreaterThan(300)
    for (const id of ids) {
      expect(getLesson(id), id).toBeTruthy()
      expect(parseRoute(topicPath(id)).lessonId, id).toBe(id)
    }
    for (const p of ['/learn', '/real-systems', '/build-a-cloud']) expect(parseRoute(p), p).toBeTruthy()
  })

  it('shows every software page, its coming levels included', () => {
    for (const software of SOFTWARE) expect(softwarePage(software.id), software.id).toBe(software)
  })

  it('opens every area by its own address', () => {
    for (const path of ['/real-systems', '/learn/parallel', '/learn/cloud-computing', '/learn/ai', '/tools/aws', '/internals/pytorch', '/build-a-cloud', '/learn/topic/large-language-models/ideas/overview', '/design-canvas', '/explore']) {
      const route = parseRoute(path)
      expect(route, path).not.toEqual({ home: { view: 'topics' } })
    }
  })

  it('searches every area, coming topics included', () => {
    const counts = searchCounts('', SEARCH_ITEMS)
    expect(counts.subject).toBeGreaterThan(4)
    expect(counts.tool).toBeGreaterThan(0)
    expect(counts.internals).toBeGreaterThan(0)
    expect(counts.coming).toBeGreaterThan(0)
    expect(search('Netflix', 'real').length).toBeGreaterThan(0)
    expect(search('large language models', 'topic').some((item) => item.lessonId === 'large-language-models')).toBe(true)
  })

  it('links a coming topic to a filled-in "Write a topic" issue', () => {
    const url = new URL(writeTopicHref('Bash, pipes and redirection', 'Joining small programs with |, > and 2>&1'))
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/runeazy/runeazy-learn/issues/new')
    expect(url.searchParams.get('template')).toBe('write-topic.yml')
    expect(url.searchParams.get('topic')).toBe('Bash, pipes and redirection')
    expect(url.searchParams.get('where')).toBe('Joining small programs with |, > and 2>&1')
  })
})
