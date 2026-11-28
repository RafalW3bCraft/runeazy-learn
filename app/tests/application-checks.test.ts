import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import type { Lesson, SimControl } from '@runeazy/learn-engine/types'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { answerMatches } from '../src/ui/quiz/ApplicationCheck'

function presetInputs(lesson: Lesson, run: number) {
  const params = controlDefaults(lesson.scene.sim)
  for (const step of lesson.tries?.[run] ?? []) if ('set' in step) Object.assign(params, step.set)
  return params
}

function formatControl(control: SimControl, value: string | number | boolean) {
  if (control.type === 'toggle') return value ? 'On' : 'Off'
  if (control.type === 'select') return control.options.find(([key]) => key === value)?.[1]
  return String(value) + (control.unit ? ' ' + control.unit : '')
}

describe('application checks', () => {
  it('accepts equivalent number formats and ignores letter case, while keeping blank and malformed predictions ungraded', () => {
    expect(answerMatches(' 3.00 ', '3')).toBe(true)
    expect(answerMatches(' YES ', 'yes')).toBe(true)
    expect(answerMatches('1,000', '1000')).toBe(true)
    expect(answerMatches('1,00', '100')).toBe(false)
    expect(answerMatches('10:03', '10:03')).toBe(true)
    for (const invalid of ['', ' ', '0x0', '0 units']) expect(answerMatches(invalid, '0')).toBe(false)
    expect(answerMatches('10:30', '10:03')).toBe(false)
  })

  it('uses the labeled inputs of each new case to reproduce its answer in the lesson model', () => {
    for (const lesson of lessons) {
      const check = lesson.applicationCheck
      if (!check?.setup) continue
      const { id } = lesson.meta
      const controls = lesson.scene.sim?.controls ?? []
      const params = controlDefaults(lesson.scene.sim)
      const shown = new Map(check.inputs)
      expect(shown.size, id).toBe(controls.length)
      for (const c of controls) {
        const value = shown.get(c.label)
        expect(value, id + ' ' + c.label).toBeDefined()
        params[c.key] = c.type === 'toggle' ? value === 'On'
          : c.type === 'select' ? c.options.find(([, label]) => label === value)![0] : parseFloat(value!)
      }
      expect(params, id).toEqual(check.setup)
      const engine = new SimEngine(lesson.scene, 91)
      const input = { params, failed: [] }
      engine.setInput(input)
      engine.reset()
      for (let tick = 0; tick < 400; tick++) engine.step(0.05, input)
      const label = lesson.experiments![0].watch[0]
      expect(check.prompt, id).toContain(label)
      const result = engine.drain().stats.find(stat => stat.label === label)
      expect(result, id).toBeDefined()
      expect(answerMatches(String(parseFloat(String(result!.value))), check.answer), id).toBe(true)
    }
  })

  it('keeps the displayed comparison inputs aligned with their simulator presets', () => {
    for (const lesson of lessons) for (const q of lesson.quiz) {
      if (!q.replay || !q.evidence || !q.q.startsWith('Begin with ') && !q.q.startsWith('Run A uses ') && !q.q.startsWith('With ')) continue
      const indexes = q.q.startsWith('Run A uses ') ? [1, 2] : q.q.startsWith('Begin with ') ? [0, q.replay.experiment] : [q.replay.experiment]
      const runs = indexes.map(index => presetInputs(lesson, index))
      for (const c of lesson.scene.sim?.controls ?? []) {
        const row = q.evidence.rows.find(([label]) => label === c.label)
        expect(row, lesson.meta.id + ' ' + c.label).toEqual([c.label, ...runs.map(params => formatControl(c, params[c.key]))])
      }
    }
  })

  it('provides a retry cue and a complete accessible table for every comparison of model inputs', () => {
    for (const lesson of lessons) for (const q of lesson.quiz) {
      expect(q.hint?.trim(), lesson.meta.id + ' ' + q.q).toBeTruthy()
      if (!q.evidence) continue
      expect(q.evidence.rows.length).toBeGreaterThan(0)
      for (const row of q.evidence.rows) expect(row, lesson.meta.id).toHaveLength(q.evidence.columns.length)
    }
  })
})
