import { afterEach, describe, expect, it, vi } from 'vitest'
import { cue } from '../src/lib/teacherCues'
import { canSpeak, presentTeacherCue, startTeacher, stopTeacher, teacherVoice, useTeacher } from '../src/lib/teacher'
import { browserProgress, extensions, noExtensions, provideExtensions, type Extensions, type TeacherVoice } from '../src/slots/extensions'
import { emptyProgress } from '../src/lib/progress'
import { useAppStore } from '../src/store/useAppStore'

/**
 * A build can add to Learn through the slots in src/slots/extensions.ts. On its own the app has progress in this browser
 * and no voice; these check that it works that way, and that what a build provides is what the app uses.
 */
afterEach(() => {
  stopTeacher()
  provideExtensions(noExtensions)
  useTeacher.setState({ cue: null, voice: true, voiceName: '' })
  vi.useRealTimers()
})

describe('the app on its own', () => {
  it('keeps progress in this browser', () => {
    expect(extensions()).toBe(noExtensions)
    expect(extensions().progress).toBe(browserProgress)
  })

  it('has no voice: the teacher shows each caption for its reading time', () => {
    vi.useFakeTimers()
    expect(teacherVoice()).toBeUndefined()
    expect(canSpeak()).toBe(false)
    presentTeacherCue(cue('alone', 'Idea', 'Follow the first request.', 'Then the reply.'))
    startTeacher()
    expect(useTeacher.getState().playing).toBe(true)
    vi.runAllTimers()
    expect(useTeacher.getState().playing).toBe(false)
  })
})

describe('what a build provides', () => {
  it('the teacher says each sentence with the provided voice, in order', async () => {
    const said: string[] = []
    const voice: TeacherVoice = {
      voices: [{ id: 'one', name: 'One', gender: 'female' }],
      defaultVoice: 'one',
      available: () => true,
      unlock: vi.fn(),
      say: vi.fn(async (sentence: string) => {
        said.push(sentence)
      }),
      stop: vi.fn(),
      useStatus: () => '',
    }
    provideExtensions({ ...noExtensions, assistant: { voice } })
    useTeacher.setState({ voiceName: 'one' })
    expect(canSpeak()).toBe(true)
    presentTeacherCue(cue('voiced', 'Idea', 'Follow the first request.', 'Then the reply.'))
    startTeacher()
    await vi.waitFor(() => expect(useTeacher.getState().playing).toBe(false))
    expect(said).toEqual(['Follow the first request.', 'Then the reply.'])
    expect(voice.unlock).toHaveBeenCalled()
  })

  it('the store saves progress through the provided store', () => {
    const save = vi.fn()
    const given: Extensions = { progress: { load: () => ({}), save } }
    const before = useAppStore.getState().progress
    provideExtensions(given)
    try {
      useAppStore.setState({ progress: { caching: emptyProgress() } })
      useAppStore.getState().ideaExplained('caching', 'overview')
      expect(save).toHaveBeenCalledTimes(1)
      expect(save.mock.calls[0][0].caching.ideas).toContain('overview')
    } finally {
      useAppStore.setState({ progress: before })
    }
  })
})
