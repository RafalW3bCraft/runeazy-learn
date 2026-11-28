import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as registry from '@runeazy/learn-content/lessons'
import type { Lesson } from '@runeazy/learn-engine/types'
import { followAddress } from '../src/lib/address'
import { browserAt, reset, store } from './support/app'

let stop: (() => void) | undefined
const deferred = () => {
  let resolve!: (lesson: Lesson) => void
  let reject!: (error: Error) => void
  const promise = new Promise<Lesson>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
beforeEach(reset)
afterEach(() => { stop?.(); stop = undefined; vi.restoreAllMocks(); reset() })

describe('navigation during a lesson download', () => {
  it('waits before entering a lesson, then opens the requested example and step', async () => {
    const request = deferred()
    vi.spyOn(registry, 'isLessonLoaded').mockImplementation((id) => id !== 'dns')
    vi.spyOn(registry, 'loadLesson').mockReturnValue(request.promise)
    const lesson = registry.getLesson('dns')!
    const walk = lesson.walkthroughs[1]
    const move = store.getState().navigate({ lessonId: 'dns', path: 'watch', example: walk.id, step: 3 })
    expect(store.getState()).toMatchObject({ home: true, loadingLesson: 'dns', lessonId: null })
    request.resolve(lesson)
    await move
    expect(store.getState()).toMatchObject({ home: false, loadingLesson: null, lessonId: 'dns' })
    expect(store.getState().walks.watch).toMatchObject({ example: 1, step: 2 })
  })
  it('ignores a download that finishes after a newer navigation', async () => {
    const request = deferred()
    vi.spyOn(registry, 'isLessonLoaded').mockImplementation((id) => id !== 'dns')
    vi.spyOn(registry, 'loadLesson').mockReturnValue(request.promise)
    const move = store.getState().navigate({ lessonId: 'dns', path: 'inside' })
    store.getState().navigate({ lessonId: 'caching', path: 'quiz' })
    request.resolve(registry.getLesson('dns')!)
    await move
    expect(store.getState()).toMatchObject({ lessonId: 'caching', step: 'quiz', loadingLesson: null })
  })
  it('retains the failed route for a retry and permits returning home', async () => {
    const fetch = vi.spyOn(registry, 'loadLesson').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(registry.getLesson('dns')!)
    vi.spyOn(registry, 'isLessonLoaded').mockReturnValue(false)
    const route = { lessonId: 'dns', path: 'real' as const, step: 3 }
    await store.getState().navigate(route)
    const error = store.getState().lessonLoadError!
    expect(error).toMatchObject({ message: 'offline', route })
    await store.getState().navigate(error.route, error.options)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(store.getState()).toMatchObject({ lessonId: 'dns', step: 'real', lessonLoadError: null })
    store.getState().navigate({})
    expect(store.getState().home).toBe(true)
  })
  it('keeps a direct URL intact and applies query controls after the lesson arrives', async () => {
    const request = deferred()
    vi.spyOn(registry, 'isLessonLoaded').mockImplementation((id) => id !== 'dns')
    vi.spyOn(registry, 'loadLesson').mockReturnValue(request.promise)
    const browser = browserAt('/learn/topic/dns/try')
    stop = followAddress(browser.bar, '?ttl=15')
    expect(browser.hash).toBe('/learn/topic/dns/try')
    expect(store.getState().loadingLesson).toBe('dns')
    request.resolve(registry.getLesson('dns')!)
    await request.promise
    await Promise.resolve()
    await Promise.resolve()
    expect(store.getState()).toMatchObject({ lessonId: 'dns', loadingLesson: null })
    expect(store.getState().params.ttl).toBe(15)
    expect(browser.hash).toBe('/learn/topic/dns/try')
  })
})
