import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { parseRoute, topicPath } from '../src/lib/route'
// @ts-expect-error: a plain build script, with no type declarations
import { llmsText, readTopics } from '../build/llms.mjs'

const SITE = 'https://learn.runeazy.com'
const topics: { id: string; title: string; summary: string }[] = readTopics(path.resolve('packages/learn-content/src/lessons'))
const text: string = llmsText(SITE, topics)
const lines = text.split('\n')

// build/llms.mjs writes dist/llms.txt in the llmstxt.org format: an H1, a blockquote summary, then H2 sections whose
// items are Markdown links, the last one "Optional".
describe('llms.txt', () => {
  it('starts with one H1 and a blockquote summary', () => {
    expect(lines[0]).toBe('# RunEazy Learn')
    expect(lines.filter((l) => l.startsWith('# '))).toHaveLength(1)
    expect(lines.find((l) => l.trim() && !l.startsWith('# '))).toMatch(/^> \S/)
  })

  it('lists links under H2 sections, ending with Optional', () => {
    const sections = lines.filter((l) => l.startsWith('## '))
    expect(sections).toEqual(['## Areas', '## Topics', '## Optional'])
    const afterFirst = lines.slice(lines.indexOf('## Areas'))
    for (const l of afterFirst) if (l.trim() && !l.startsWith('## ')) expect(l, l).toMatch(/^- \[[^\]]+\]\(https:\/\/[^)\s]+\)(: .+)?$/)
  })

  it('links every written topic once, by an address the app opens', () => {
    expect(topics.length).toBeGreaterThan(300)
    const urls = [...text.matchAll(/\]\((https:\/\/learn\.runeazy\.com\/learn\/topic\/[^)]+)\)/g)].map((m) => m[1])
    expect(urls).toHaveLength(topics.length)
    expect(new Set(urls).size).toBe(urls.length)
    for (const url of urls) {
      const route = new URL(url).pathname
      const id = decodeURIComponent(route.split('/').pop() ?? '')
      expect(getLesson(id), id).toBeTruthy()
      expect(parseRoute(topicPath(id)).lessonId, id).toBe(id)
    }
    for (const area of ['/learn', '/real-systems', '/build-a-cloud']) expect(text).toContain(`](${SITE}${area})`)
  })

  it('takes the host from SITE_URL, with or without a trailing slash', () => {
    expect(llmsText('https://example.test/', topics.slice(0, 1))).toContain('](https://example.test/learn/topic/')
  })
})
