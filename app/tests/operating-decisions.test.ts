import { describe, expect, it } from 'vitest'
import { lessonExplainSpecs, lessons } from '@runeazy/learn-content/lessons'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { markText, type GridSpec } from '@runeazy/learn-content/lessons/explain/spec'
import { gridAt } from '../src/ui/explain/state'
import type { Lesson } from '@runeazy/learn-engine/types'

function presetReading(lesson: Lesson, index: number, label: string) {
  const engine = new SimEngine(lesson.scene, 17)
  const params = controlDefaults(lesson.scene.sim)
  const failed = new Set<string>()
  for (const move of lesson.tries![index]!) {
    if ('set' in move) Object.assign(params, move.set)
    else if ('fail' in move) move.fail.forEach((id) => failed.add(id))
    else if ('recover' in move) move.recover.forEach((id) => failed.delete(id))
    else throw Error('A comparison preset requires time-dependent actions: ' + lesson.meta.id)
  }
  const input = { params, failed: [...failed] }
  engine.setInput(input)
  engine.reset()
  for (let tick = 0; tick < 400; tick++) engine.step(0.05, input)
  const matches = engine.drain().stats.filter((stat) => stat.label === label)
  expect(matches, lesson.meta.id).toHaveLength(1)
  return matches[0].value
}

describe('field decisions and measured comparisons', () => {
  it('pairs each published lesson with its own decision, feedback and distinct actions', () => {
    const scenarios = new Set<string>()
    for (const lesson of lessons) {
      const decision = lesson.operatingCase
      expect(decision, lesson.meta.id).toBeDefined()
      expect(scenarios.has(decision!.scenario), lesson.meta.id).toBe(false)
      scenarios.add(decision!.scenario)
      expect(decision!.scenario.endsWith('?'), lesson.meta.id).toBe(true)
      expect(new Set(decision!.options).size, lesson.meta.id).toBe(2)
      expect([0, 1], lesson.meta.id).toContain(decision!.answer)
      expect(decision!.feedback.trim().length, lesson.meta.id).toBeGreaterThan(30)
      expect(lesson.quiz.some((question) => question.q === decision!.scenario), lesson.meta.id).toBe(false)
    }
  })
  it('keeps baseline observations, predictions and comparison results aligned with each independent preset', () => {
    for (const lesson of lessons) {
      const first = lesson.experiments?.[0]
      if (!first?.see[0].startsWith('With ') || !first.see[0].includes(' reading is ')) continue
      const label = first.watch[0]
      const values = lesson.tries!.map((_, i) => presetReading(lesson, i, label))
      expect(first.see[0], lesson.meta.id).toContain('reading is ' + values[0] + '.')
      for (const [index, experiment] of lesson.experiments!.entries()) {
        const observation = experiment.see[0]
        if (observation.startsWith('With ') && observation.includes(' reading is ')) {
          expect(observation, lesson.meta.id).toContain('reading is ' + values[index] + '.')
        }
      }
      const boards = (lessonExplainSpecs[lesson.meta.id] ?? []).filter((s): s is GridSpec => s.kind === 'grid' && s.setup.layout === 'comparison')
      for (const board of boards) {
        expect(board.setup.rows.some((row) => row.includes('…')), lesson.meta.id).toBe(false)
        const final = gridAt(board, board.steps.length - 1).cells
        expect(final[final.length - 1].map(markText), lesson.meta.id).toEqual(values)
      }
      for (const [i, guess] of (lesson.guesses ?? []).entries()) {
        if (guess?.options.every((o) => o.startsWith(label + ' = '))) expect(guess.options[guess.answer], lesson.meta.id).toBe(label + ' = ' + values[i])
      }
      const q = lesson.quiz[0]
      if (q.replay && q.q.startsWith('Begin with ')) expect(q.options[q.answer], lesson.meta.id).toBe(values[0] + ' then ' + values[q.replay.experiment])
      for (const question of lesson.quiz.filter((question) => question.q.startsWith('Run A uses '))) {
        const controls = lesson.scene.sim?.controls ?? []
        expect(controls.length, lesson.meta.id).toBeGreaterThan(0)
        for (const control of controls) expect(question.q, lesson.meta.id).toContain(control.label + ' = ')
        const suffix = ' for ' + label + '?'
        expect(question.q.endsWith(suffix), lesson.meta.id).toBe(true)
        const target = question.q.split('Which run can show ')[1].slice(0, -suffix.length)
        const a = values[1] === target
        const b = values[2] === target
        expect(a || b, lesson.meta.id).toBe(true)
        expect(question.options[question.answer], lesson.meta.id).toBe(a && b ? 'Both runs' : a ? 'Only run A' : 'Only run B')
        expect(question.replay?.metric, lesson.meta.id).toBe(label)
        expect([1, 2], lesson.meta.id).toContain(question.replay?.experiment)
        expect(values[question.replay!.experiment], lesson.meta.id).toBe(target)
      }
    }
  })
})
