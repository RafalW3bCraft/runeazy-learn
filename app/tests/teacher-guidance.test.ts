import { afterEach, describe, expect, it, vi } from 'vitest'
import type { QuizQuestion } from '@runeazy/learn-engine/types'
import { experimentCue, quizCue, cue } from '../src/lib/teacherCues'
import { presentTeacherCue, runTeacher, startTeacher, stopTeacher, toggleTeacherPause, useTeacher } from '../src/lib/teacher'
import { useAppStore } from '../src/store/useAppStore'

describe('teacher guidance', () => {
  afterEach(() => {
    stopTeacher()
    useTeacher.setState({ cue: null, voice: true })
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('waits for opt-in and stops narration when paused while keeping the caption', () => {
    vi.useFakeTimers()
    useTeacher.setState({ voice: false })
    const current = cue('one', 'Idea', 'Follow the first request.')
    presentTeacherCue(current)
    expect(useTeacher.getState().playing).toBe(false)
    startTeacher()
    expect(useTeacher.getState().playing).toBe(true)
    toggleTeacherPause()
    expect(useTeacher.getState()).toMatchObject({ playing: false, paused: true })
    expect(useTeacher.getState().cue).toBe(current)
    vi.runAllTimers()
  })

  it('replaces old audio when another cue is shown', () => {
    vi.useFakeTimers()
    useTeacher.setState({ voice: false })
    presentTeacherCue(cue('idea', 'Idea', 'Follow the first request.'))
    startTeacher()
    presentTeacherCue(cue('inside', 'Inside', 'Watch the new row.'))
    vi.runAllTimers()
    expect(useTeacher.getState().cue?.key).toBe('inside')
    expect(useTeacher.getState().playing).toBe(false)
  })

  it('clears old narration when switching activities and keeps Teacher enabled for the new activity', () => {
    vi.useFakeTimers()
    const original = useAppStore.getState()
    useAppStore.setState({ lessonId: 'caching', step: 'idea', home: false, outline: false, landing: false })
    const unsubscribe = runTeacher()
    try {
      useTeacher.setState({ voice: false })
      presentTeacherCue(cue('idea', 'Idea', 'Follow the first request.'))
      startTeacher()

      useAppStore.setState({ step: 'inside' })
      vi.runAllTimers()
      expect(useTeacher.getState()).toMatchObject({ on: true, cue: null, playing: false })

      presentTeacherCue(cue('inside', 'Inside', 'Check the response.'))
      expect(useTeacher.getState().playing).toBe(true)
    } finally {
      unsubscribe()
      useAppStore.setState(original)
    }
  })

  it('gives a quiz hint after a wrong choice and saves the explanation for a settled question', () => {
    const q: QuizQuestion = { q: 'What changed?', options: ['A queue grew', 'Nothing'], answer: 0, hint: 'Compare queue depth.', explain: 'Arrival rate exceeded service capacity.' }
    expect(quizCue('first', 'first', q).text).toContain(q.q)
    expect(quizCue('first', 'first', q).text).not.toContain(q.explain)
    expect(quizCue('think', 'think', q).text).toBe(q.hint)
    expect(quizCue('think', 'think', q).text).not.toContain(q.explain)
    expect(quizCue('right', 'right', q).text).toContain(q.explain)
  })

  it('asks for a prediction before discussing the measured result', () => {
    const task = { do: ['Click <strong>Reset</strong>.'], watch: ['Queue depth'], see: ['The queue grows.'], why: 'The worker is at capacity.' }
    const before = experimentCue('predict', 'predict', 'Traffic', task, 'What happens to the queue?')
    const watch = experimentCue('watch', 'watch', 'Traffic', task)
    expect(before.text).toContain('What happens to the queue?')
    expect(before.text).not.toContain(task.why)
    expect(watch.text).toContain(task.watch[0])
    expect(experimentCue('do', 'do', 'Traffic', task).text).toContain('Click Reset.')
    expect(experimentCue('why', 'why', 'Traffic', task).text).toContain(task.why)
  })
})
