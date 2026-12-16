import { describe, expect, it, vi } from 'vitest'
import { readLessonData, previewLesson, catalogueFile, cataloguePreload } from '../../packages/learn-content/build/lesson-data'
import type { Lesson } from '@runeazy/learn-engine/types'
import { createLessonLoader, type LessonPayload } from '@runeazy/learn-content/lessons/loader'
import { ideasOf, invalidateIdeas } from '@runeazy/learn-content/lessons/ideas'
import { lessonStatus, emptyProgress } from '../src/lib/progress'
import { pathSteps } from '../src/lib/path'
import { experimentTask, practiseWords, understandWords } from '../src/lib/home'
import { tryList } from '../src/lib/markdown'

const records = readLessonData()
const example = records.find((record) => record.lesson.meta.id === 'caching')!
const preview = () => previewLesson(example) as Lesson
const full = example.lesson as Lesson
const payload = { lesson: full, explain: example.explain } as LessonPayload

describe('on-demand lesson assets', () => {
  it('keeps catalogue ids, task labels and progress identical for every topic', () => {
    for (const record of records) {
      const short = previewLesson(record) as Lesson
      const complete = record.lesson as Lesson
      expect(short.operatingCase, complete.meta.id).toBeUndefined()
      expect(short.applicationCheck, complete.meta.id).toBeUndefined()
      expect(complete.operatingCase, complete.meta.id).toBeDefined()
      expect(ideasOf(short).map((idea) => idea.id), complete.meta.id).toEqual(ideasOf(complete).map((idea) => idea.id))
      expect(practiseWords(short)).toBe(practiseWords(complete))
      expect(understandWords(short)).toBe(understandWords(complete))
      expect(pathSteps(short)).toEqual(pathSteps(complete))
      for (const progress of [undefined, emptyProgress(), { ...emptyProgress(), ideas: ideasOf(complete).map((idea) => idea.id), examples: complete.walkthroughs.map((walk) => walk.id), views: complete.inside?.map((view) => view.id) ?? [], experiments: [0, 1, 2], quiz: { attempts: 1, best: complete.quiz.length, passed: true, last: complete.quiz.map(() => true) } }]) {
        expect(lessonStatus(short, progress), complete.meta.id).toEqual(lessonStatus(complete, progress))
      }
      const things = tryList(complete.content).length
      expect(tryList(short.content).length, complete.meta.id).toBe(things)
      for (let index = 0; index < Math.max(things, 3); index++) expect(experimentTask(short, index), complete.meta.id).toBe(experimentTask(complete, index))
    }
  })
  it('downloads one payload, shares concurrent requests and preserves the catalogue reference', async () => {
    const entry = preview()
    const before = ideasOf(entry)
    let resolve!: (data: LessonPayload) => void
    const fetch = vi.fn(() => new Promise<LessonPayload>((done) => { resolve = done }))
    const loader = createLessonLoader([entry], fetch, invalidateIdeas)
    expect(loader.isLoaded('caching')).toBe(false)
    const first = loader.load('caching')
    expect(loader.load('caching')).toBe(first)
    expect(fetch).toHaveBeenCalledTimes(1)
    resolve(payload)
    expect(await first).toBe(entry)
    expect(loader.isLoaded('caching')).toBe(true)
    expect(entry.walkthroughs).toEqual(full.walkthroughs)
    expect(ideasOf(entry)).not.toBe(before)
    expect(loader.specs.caching).toEqual(example.explain)
    await loader.load('caching')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('leaves previews intact on failure, then permits a retry', async () => {
    const entry = preview()
    const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(payload)
    const loader = createLessonLoader([entry], fetch, invalidateIdeas)
    await expect(loader.load('caching')).rejects.toThrow('offline')
    expect(loader.isLoaded('caching')).toBe(false)
    expect(loader.error('caching')).toBeInstanceOf(Error)
    expect(entry.walkthroughs[0].steps[0].text).toBe('')
    await expect(loader.load('caching')).resolves.toBe(entry)
    expect(loader.error('caching')).toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('rejects unknown or mismatched assets without hydrating the wrong topic', async () => {
    const entry = preview()
    const fetch = vi.fn(async () => ({ ...payload, lesson: { ...full, meta: { ...full.meta, id: 'dns' } } }))
    const loader = createLessonLoader([entry], fetch, invalidateIdeas)
    await expect(loader.load('missing')).rejects.toThrow('Unknown topic')
    expect(fetch).not.toHaveBeenCalled()
    await expect(loader.load('caching')).rejects.toThrow('does not match')
    expect(loader.isLoaded('caching')).toBe(false)
    expect(entry.meta.id).toBe('caching')
  })
})

describe('catalogue preload', () => {
  it('finds the emitted catalogue among the build\'s files', () => {
    const bundle = {
      'assets/index-a.js': { type: 'chunk', fileName: 'assets/index-a.js' },
      'assets/lesson-search-b.json': { type: 'asset', fileName: 'assets/lesson-search-b.json', names: ['lesson-search.json'] },
      'assets/lesson-catalogue-c.json': { type: 'asset', fileName: 'assets/lesson-catalogue-c.json', names: ['lesson-catalogue.json'] },
    }
    expect(catalogueFile(bundle)).toBe('assets/lesson-catalogue-c.json')
    expect(catalogueFile({ 'assets/lesson-catalogue-d.json': { type: 'asset', fileName: 'assets/lesson-catalogue-d.json', name: 'lesson-catalogue.json' } })).toBe('assets/lesson-catalogue-d.json')
    expect(catalogueFile({})).toBeUndefined()
  })

  it('preloads it as a credentialed fetch, so fetch() reuses the response', () => {
    const tag = cataloguePreload('/assets/lesson-catalogue-c.json')
    expect(tag.attrs).toEqual({ rel: 'preload', href: '/assets/lesson-catalogue-c.json', as: 'fetch', type: 'application/json', crossorigin: 'anonymous' })
    expect(tag.injectTo).toBe('head')
  })
})
