import { describe, expect, it } from 'vitest'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { HOOK_LIMITS, HOOK_QUESTIONS, hooksSnapshot, loadHooks } from '@runeazy/learn-content/lessons/explain/hook'
import { problems } from '../src/ui/explain/validate'

/*
 * Every topic's hook.json (src/ui/explain/hook.ts): a question that is a question, a short picture (3 to 5 steps of a
 * few words each), and the same checks as any explainer: kinds, tones, ids and the limits the pictures are laid out
 * for.
 */
// The pictures are their own asset, outside the catalogue: load them as a page that draws one would.
const HOOKS = await loadHooks()

describe('hook.json', () => {
  it('every topic has a hook', () => {
    const missing = lessons.map((l) => l.meta.id).filter((id) => !HOOKS[id])
    expect(missing).toEqual([])
  })

  it('keeps only the question in the catalogue, the same question the picture asks', () => {
    expect(Object.keys(HOOK_QUESTIONS).sort()).toEqual(Object.keys(HOOKS).sort())
    for (const [topic, hook] of Object.entries(HOOKS)) expect(HOOK_QUESTIONS[topic], topic).toBe(hook.question)
    expect(hooksSnapshot()).toBe(HOOKS)
  })

  for (const [topic, hook] of Object.entries(HOOKS)) {
    it(`${topic}: a question and a short picture, within the limits`, () => {
      expect(getLesson(topic), topic).toBeDefined()
      const out: string[] = []
      if (typeof hook.question !== 'string' || !hook.question.trim().endsWith('?')) out.push(`question "${hook.question}" does not end with "?"`)
      if (hook.question?.length > HOOK_LIMITS.question) out.push(`question over ${HOOK_LIMITS.question} characters`)
      if (hook.idea !== 'hook') out.push(`idea is "${hook.idea}", not "hook"`)
      const n = hook.steps?.length ?? 0
      if (n < HOOK_LIMITS.minSteps || n > HOOK_LIMITS.maxSteps) out.push(`${n} steps (${HOOK_LIMITS.minSteps} to ${HOOK_LIMITS.maxSteps})`)
      hook.steps?.forEach((s, i) => {
        if (s.say.length > HOOK_LIMITS.say) out.push(`step ${i + 1} say over ${HOOK_LIMITS.say} characters`)
      })
      // An explainer's own checks, but for the step count, which a hook keeps shorter.
      out.push(...problems(hook, ['hook']).filter((p) => !/ steps \(4 to 9\)$/.test(p)))
      expect(out, topic).toEqual([])
    })
  }
})
