import { describe, expect, it } from 'vitest'
import { runTests } from '@runeazy/learn-engine/lab/runTests'
import { evaluate } from '@runeazy/learn-engine/lab/evaluate'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine, type EngineInput } from '@runeazy/learn-engine/sim/engine'
import { getScenario } from '@runeazy/learn-engine/sim/registry'
import { getTech } from '@runeazy/learn-engine/tech'
import type { Lesson, Mission, Params } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { labs } from '@runeazy/learn-content/lessons/labs'

/**
 * The contract every lesson has to keep. Runs each lesson's real scenario,
 * missions and lab headlessly, with fixed seeds, so a lesson cannot ship with
 * a mission that is impossible (or already solved), a lab whose own solution
 * fails, or a terminal command that prints nothing.
 */

const STEP = 1 / 30
const SEEDS = [1, 2, 3]
/** Simulated seconds a mission may take to complete after its solve recipe has been applied. */
const SOLVE_BUDGET = 60
/** Simulated seconds a mission must stay unsolved if the learner does nothing. */
const IDLE_SECONDS = 40

/** Drives a SimEngine the way the page does, plus the helpers a solve recipe needs. */
class Harness {
  engine: SimEngine
  params: Params
  failed: string[] = []
  mission: EngineInput['mission'] = null

  constructor(
    readonly lesson: Lesson,
    seed: number,
  ) {
    this.engine = new SimEngine(lesson.scene, seed)
    this.params = controlDefaults(lesson.scene.sim)
  }

  get input(): EngineInput {
    return { params: this.params, failed: this.failed, mission: this.mission }
  }

  run(seconds: number) {
    for (let t = 0; t < seconds; t += STEP) this.engine.step(STEP, this.input)
  }

  start(mission: Mission) {
    this.params = { ...controlDefaults(this.lesson.scene.sim), ...mission.setup?.params }
    this.failed = [...(mission.setup?.failed ?? [])]
    this.mission = { id: mission.id, hold: mission.hold ?? 3 }
    this.engine.setInput(this.input)
    this.engine.reset()
  }

  deploySolution() {
    const lab = labs[this.lesson.meta.id]
    const error = this.engine.setPolicy(() => lab.toPolicy(evaluate(lab.solution, lab.exports)))
    expect(error, 'deploying the lab solution').toBeNull()
  }

  solve(mission: Mission) {
    for (const step of mission.solve) {
      if ('set' in step) this.params = { ...this.params, ...step.set }
      else if ('fail' in step) this.failed = [...new Set([...this.failed, ...step.fail])]
      else if ('recover' in step) this.failed = this.failed.filter((id) => !step.recover.includes(id))
      else if ('command' in step) this.engine.command(step.command)
      else if ('deploy' in step) this.deploySolution()
      else if ('spike' in step) this.engine.spike()
      else if ('wait' in step) this.run(step.wait)
    }
  }

  missionDone() {
    return this.engine.drain().mission?.done ?? false
  }
}

/** Lessons that have been upgraded to v2 (missions + lab). The rest are checked only for running cleanly. */
const upgraded = (l: Lesson) => l.missions.length > 0 || Boolean(labs[l.meta.id])

describe.each(lessons.map((l) => [l.meta.id, l] as const))('lesson %s', (_id, lesson) => {
  const scenario = getScenario(lesson.scene.sim!.kind)
  const lab = labs[lesson.meta.id]

  it('runs for a simulated minute without errors and reports live numbers', () => {
    const h = new Harness(lesson, 1)
    h.run(60)
    const ui = h.engine.drain()
    expect(ui.stats.length).toBeGreaterThan(0)
    expect(h.engine.packetCount).toBeLessThan(400)
    for (const stat of ui.stats) {
      expect(stat.label, 'stat label').toBeTruthy()
      expect(typeof stat.value, `value of "${stat.label}"`).toBe('string')
      if (stat.num !== undefined) expect(Number.isFinite(stat.num), `num of "${stat.label}"`).toBe(true)
    }
  })

  it('survives every failable part being down, and a traffic spike', () => {
    const h = new Harness(lesson, 2)
    h.failed = lesson.scene.nodes.filter((n) => n.failable).map((n) => n.id)
    h.run(15)
    h.failed = []
    h.engine.spike()
    h.run(15)
    expect(h.engine.packetCount).toBeLessThanOrEqual(400)
  })

  it('declares only parts, cables and products that exist', () => {
    const ids = new Set(lesson.scene.nodes.map((n) => n.id))
    expect(ids.size, 'duplicate node ids').toBe(lesson.scene.nodes.length)
    for (const [a, b] of lesson.scene.edges) {
      expect(ids.has(a), `edge from "${a}"`).toBe(true)
      expect(ids.has(b), `edge to "${b}"`).toBe(true)
    }
    for (const node of lesson.scene.nodes) {
      if (node.tech) expect(getTech(node.tech), `tech "${node.tech}" on ${node.id}`).toBeDefined()
      if (node.when) {
        expect(lesson.scene.sim!.controls?.some((c) => c.key === node.when!.param), `control "${node.when.param}"`).toBe(true)
      }
    }
  })

  if (!upgraded(lesson)) return

  it('is fully upgraded: every part names its product, and there are missions, a lab and commands', () => {
    for (const node of lesson.scene.nodes) expect(node.tech, `tech on ${node.id}`).toBeTruthy()
    expect(lesson.missions.length).toBeGreaterThanOrEqual(3)
    expect(lab, 'lab.ts').toBeDefined()
    expect(lesson.scene.sim!.commands?.length ?? 0).toBeGreaterThanOrEqual(2)
    expect(lesson.content, 'content.md should no longer have a "Try it" section').not.toMatch(/^## Try it/m)
  })

  it('uses the seeded random source, so runs can be replayed', () => {
    const numbers = (seed: number) => {
      const h = new Harness(lesson, seed)
      // Turn every toggle on so optional random behaviour is exercised too.
      for (const c of lesson.scene.sim!.controls ?? []) if (c.type === 'toggle') h.params[c.key] = true
      h.run(20)
      return JSON.stringify(h.engine.drain().stats)
    }
    expect(numbers(11)).toBe(numbers(11))
  })

  it('writes logs and config in the inspector for real parts', () => {
    const h = new Harness(lesson, 1)
    h.run(20)
    const ui = h.engine.drain()
    const ids = new Set(lesson.scene.nodes.map((n) => n.id))
    expect(ui.logs.length, 'log lines after 20 s').toBeGreaterThan(0)
    for (const line of ui.logs) expect(ids.has(line.node), `log line for unknown part "${line.node}"`).toBe(true)
    expect(ui.config?.length ?? 0, 'config files').toBeGreaterThan(0)
    for (const file of ui.config ?? []) {
      expect(ids.has(file.node), `config for unknown part "${file.node}"`).toBe(true)
      expect(file.path.startsWith('/'), `config path "${file.path}"`).toBe(true)
      expect(file.text.trim().length).toBeGreaterThan(20)
    }
  })

  it('answers every terminal command', () => {
    for (const command of lesson.scene.sim!.commands ?? []) {
      const h = new Harness(lesson, 1)
      h.run(5)
      h.engine.drain()
      h.engine.command(command.id)
      h.run(12)
      const printed = h.engine.drain().terminal
      expect(printed[0], `echo of ${command.id}`).toEqual({ text: `$ ${command.cmd}`, tone: 'cmd' })
      expect(printed.length, `output of "${command.cmd}"`).toBeGreaterThan(1)
      expect(printed.some((l) => /command not found/.test(l.text)), `"${command.id}" is not handled`).toBe(false)
    }
  })

  describe('missions', () => {
    it('has a check for every mission and a mission for every check', () => {
      const missionIds = lesson.missions.map((m) => m.id).sort()
      expect(Object.keys(scenario.checks ?? {}).sort()).toEqual(missionIds)
      expect(new Set(missionIds).size, 'duplicate mission ids').toBe(missionIds.length)
    })

    it.each(lesson.missions.map((m) => [m.id, m] as const))('%s: stays unsolved if the learner does nothing', (_mid, mission) => {
      for (const seed of SEEDS) {
        const h = new Harness(lesson, seed)
        h.start(mission)
        h.run(IDLE_SECONDS)
        expect(h.missionDone(), `seed ${seed}: solved without any action`).toBe(false)
      }
    })

    it.each(lesson.missions.map((m) => [m.id, m] as const))('%s: is solved by its recipe', (_mid, mission) => {
      for (const seed of SEEDS) {
        const h = new Harness(lesson, seed)
        h.start(mission)
        h.run(4) // the learner looks at the situation first
        h.solve(mission)
        let done = false
        for (let t = 0; t < SOLVE_BUDGET && !done; t += 1) {
          h.run(1)
          done = h.missionDone()
        }
        expect(done, `seed ${seed}: not solved within ${SOLVE_BUDGET} s of applying the recipe`).toBe(true)
      }
    })

    it.each(lesson.missions.map((m) => [m.id, m] as const))('%s: is written for the learner', (_mid, mission) => {
      for (const field of ['title', 'story', 'goal', 'hint', 'debrief'] as const) {
        expect(mission[field]?.trim().length ?? 0, field).toBeGreaterThan(8)
      }
      expect(mission.solve.length, 'solve recipe').toBeGreaterThan(0)
      const controls = new Set((lesson.scene.sim!.controls ?? []).map((c) => c.key))
      for (const key of Object.keys(mission.setup?.params ?? {})) expect(controls.has(key), `setup control "${key}"`).toBe(true)
    })
  })

  describe('lab', () => {
    it('reference solution passes every test', () => {
      const run = runTests(lab, lab.solution)
      expect(run.error).toBeUndefined()
      expect(run.results.filter((r) => !r.pass)).toEqual([])
      expect(run.total).toBeGreaterThanOrEqual(5)
    })

    it('starter code loads, and fails at least half of the tests', () => {
      const run = runTests(lab, lab.starter)
      expect(run.ok, `starter must load: ${run.error}`).toBe(true)
      expect(run.passed, 'starter passes too much').toBeLessThanOrEqual(run.total / 2)
    })

    it('tests are fast and independent of each other', () => {
      const run = runTests(lab, lab.solution)
      expect(run.ms).toBeLessThan(1500)
      const reversed = runTests({ ...lab, tests: [...lab.tests].reverse() }, lab.solution)
      expect(reversed.passed).toBe(reversed.total)
    })

    it('the solution runs the live simulation without errors', () => {
      const h = new Harness(lesson, 4)
      h.deploySolution()
      for (const c of lesson.scene.sim!.controls ?? []) if (c.type === 'toggle') h.params[c.key] = true
      h.run(45)
      const ui = h.engine.drain()
      expect(ui.policyError).toBeNull()
      expect(ui.policyActive).toBe(true)
    })

    it('the starter code can be deployed too: it misbehaves, it does not crash the page', () => {
      const h = new Harness(lesson, 4)
      h.engine.setPolicy(() => lab.toPolicy(evaluate(lab.starter, lab.exports)))
      expect(() => h.run(20)).not.toThrow()
    })

    it('has a brief, hints and named exports', () => {
      expect(lab.brief.length).toBeGreaterThan(120)
      expect(lab.hints.length).toBeGreaterThanOrEqual(2)
      expect(lab.exports.length).toBeGreaterThan(0)
      for (const name of lab.exports) expect(lab.brief, `brief should mention ${name}`).toContain(name)
    })
  })
})
