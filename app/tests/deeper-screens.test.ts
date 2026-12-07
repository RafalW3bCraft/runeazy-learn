import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { CodePanel } from '../src/ui/deeper/CodePanel'
import { RealSystemPanel } from '../src/ui/deeper/RealSystemPanel'
import { StepSeq } from '../src/ui/deeper/StepSeq'
import { Touches } from '../src/ui/deeper/Touches'

const caching = lessons.find((l) => l.meta.id === 'caching')!
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

describe('deeper: the real system margin (15)', () => {
  const html = renderToStaticMarkup(createElement(RealSystemPanel, { lesson: caching }))
  it('says every part of the case, from realworld.json', () => {
    const real = caching.real!
    for (const words of [real.system, real.headline, real.takeaway, ...real.facts.flat(), ...real.sources.map((s) => s.label)]) expect(text(html)).toContain(words)
    expect(text(html)).toContain('Facebook · figures as of 2013')
    expect(text(html)).toContain('Facts 2013, and the 2014 peak')
  })
  it('opens every source in a new tab, without handing it this page', () => {
    const links = [...html.matchAll(/<a class="src-l"[^>]*>/g)].map((m) => m[0])
    expect(links.length).toBe(caching.real!.sources.length)
    for (const a of links) {
      expect(a).toContain('target="_blank"')
      expect(a).toMatch(/rel="[^"]*noopener/)
    }
  })
  it('lists more from the same company, with the topic number and both doors', () => {
    expect(text(html)).toContain('More from Facebook 14 more systems')
    expect(html).toContain('href="/learn/topic/storage-engines/real"')
    expect(html).toContain('href="/learn/topic/storage-engines/try"')
  })
  it('every real system with sources draws them all, each in a new tab', () => {
    for (const lesson of lessons.filter((l) => l.real)) {
      const page = renderToStaticMarkup(createElement(RealSystemPanel, { lesson }))
      const links = [...page.matchAll(/<a class="src-l"[^>]*>/g)].map((m) => m[0])
      expect(links.length, lesson.meta.id).toBe(lesson.real!.sources.length)
      for (const a of links) expect(a, lesson.meta.id).toMatch(/target="_blank" rel="noopener noreferrer"/)
    }
  })
})

describe('deeper: Inside (04)', () => {
  const view = caching.inside![0]
  it('the strip says what line 3 touches, with nil in the slow ink', () => {
    const html = renderToStaticMarkup(createElement(Touches, { view, at: 2 }))
    expect(text(html)).toBe('Line 3 touches reads key = product:42 asks Redis GET product:42 writes hit = nil, a miss')
    expect(html).toContain('<em class="is-slow">nil, a miss</em>')
    expect(html).not.toMatch(/is-ok|ok-ink/)
  })
  it('the code names the line its source documents, opens it in a new tab, and lights line 3', () => {
    const html = renderToStaticMarkup(createElement(CodePanel, { view, at: 2 }))
    expect(html).toMatch(/<a class="src" href="https:\/\/redis.io[^"]*" target="_blank" rel="noopener noreferrer"/)
    expect(text(html)).toContain('Line 8 uses SET: Redis docs')
    expect(html).toMatch(/<span class="l is-run"><i class="n">3<\/i>/)
    expect(html).toMatch(/<span class="l is-ran"><i class="n">1<\/i>/)
  })
  it('the steps: done, here with its title, to come', () => {
    const html = renderToStaticMarkup(createElement(StepSeq, { titles: view.steps.map((s) => s.title), at: 2, onGo: () => {}, label: 'Steps' }))
    expect((html.match(/seq-i is-done/g) ?? []).length).toBe(2)
    expect(html).toContain('<span class="lab">Ask the cache first</span>')
    expect((html.match(/seq-i is-todo/g) ?? []).length).toBe(view.steps.length - 3)
  })
})
