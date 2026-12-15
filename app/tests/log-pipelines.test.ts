import { describe, expect, it } from 'vitest'
import { systemDesignReading } from '@runeazy/learn-engine/sim/scenarios/systemDesign'
import { SYSTEM_DESIGN_STORIES } from '@runeazy/learn-engine/sim/scenarios/systemDesignStories'
import { getLesson } from '@runeazy/learn-content/lessons'

const story = SYSTEM_DESIGN_STORIES['log-pipelines']!
const reading = (x: number, y: number) => systemDesignReading('log-pipelines', { x, y })
const shown = (x: number, y: number) =>
  Object.fromEntries(story.readings.map(({ label, value }) => [label, value(reading(x, y))]))

describe('log pipelines: the Collector sending queue', () => {
  it('drops what does not fit in a queue of 1,000 batches', () => {
    expect(shown(40, 20)).toMatchObject({ Queue: 1000, Dropped: 200, '429/s': 20 })
    expect(shown(40, 30)).toMatchObject({ Queue: 600, Dropped: 0 })
    expect(shown(60, 20)).toMatchObject({ Queue: 1000, Dropped: 1400, '429/s': 40 })
  })

  it('names the sizer, so queue_size on stage counts log records', () => {
    const config = story.config!.text(reading(40, 20))
    expect(config).toContain('sizer: items')
    expect(config).toContain('queue_size: 1000000')
    expect(config).toContain('batch: {min_size: 1000, max_size: 1000}')
    expect(config).toContain('1000 batches (1000000 lines) queued, 200 dropped')
  })

  it('shows the same sizer and queue_size in every config the lesson shows', () => {
    const lesson = getLesson('log-pipelines')!
    const text = JSON.stringify([lesson.walkthroughs, lesson.inside])
    expect(text).not.toMatch(/queue_size: 1000 /)
    const configs = text.match(/sending_queue:.*?storage: file_storage/g) ?? []
    expect(configs.length).toBeGreaterThan(0)
    for (const config of configs) {
      expect(config).toContain('sizer: items')
      expect(config).toContain('queue_size: 1000000')
    }
  })
})
