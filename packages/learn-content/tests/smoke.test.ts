import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'

describe('lesson registry', () => {
  it('loads all 371 lessons in order', () => {
    expect(lessons.map((l) => l.meta.order)).toEqual(Array.from({ length: 371 }, (_, i) => i + 1))
  })
})
