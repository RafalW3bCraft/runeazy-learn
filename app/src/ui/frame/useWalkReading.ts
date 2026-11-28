import { useEffect, type RefObject } from 'react'
import { useAppStore, walkNow } from '../../store/useAppStore'
import { LESSON_READING } from './LessonSections'

/** A manually selected walkthrough step starts at its explanation. Autoplay leaves the reader's scroll position alone. */
export function useWalkReading(screen: string, region: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (screen !== 'examples' && screen !== 'real') return
    let frame = 0
    const unsubscribe = useAppStore.subscribe((now, before) => {
      if (now.walks === before.walks || now.quiet !== before.quiet) return
      const current = walkNow(now)
      const previous = walkNow(before)
      if (current.example === previous.example && current.step === previous.step && current.overview === previous.overview) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const pane = region.current
        const reading = pane?.querySelector(`#${LESSON_READING}`)
        if (reading?.contains(document.activeElement)) reading.scrollIntoView({ block: 'start' })
        else pane?.scrollTo({ top: 0 })
      })
    })
    return () => {
      unsubscribe()
      cancelAnimationFrame(frame)
    }
  }, [region, screen])
}
