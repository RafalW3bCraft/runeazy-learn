import { describe, expect, it } from 'vitest'
import { BUILD_CLOUD } from '../src/lib/buildCloud'
import { subjectCounts, subjectItemCounts } from '../src/lib/explore'
import { SOFTWARE } from '../src/lib/software'
import { getLesson } from '@runeazy/learn-content/lessons'
import { controlDefaults, presentScene } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { CLOUD_BUILD_TOPICS, type CloudBuildTopic } from '@runeazy/learn-engine/sim/scenarios/cloudBuildingTopics'
import { cloudBuildingReading, natMappings, snapshotBlocks, tenantRun } from '@runeazy/learn-engine/sim/scenarios/cloudBuilding'

const topic = (family: string) => Object.entries(CLOUD_BUILD_TOPICS).find(([, value]) => value === family)![0] as CloudBuildTopic

describe('cloud construction', () => {
  it('opens every shared map topic and preserves the managed-product destinations', () => {
    expect(subjectCounts(BUILD_CLOUD)).toEqual({ ready: 40, products: 4, coming: 0 })
    expect(subjectItemCounts([{ name: 'Unwritten', about: 'A future topic' }])).toEqual({ ready: 0, products: 0, coming: 1 })
    for (const level of BUILD_CLOUD.levels) for (const item of level.items) {
      if (typeof item === 'string') expect(getLesson(item), item).toBeDefined()
      else {
        expect('product' in item && item.product).toBeTruthy()
        if ('product' in item) expect(SOFTWARE.find((product) => product.id === item.product)).toBeDefined()
      }
    }
  })
  it('tracks retained block identity across live writes and snapshot deletion', () => {
    for (let writes = 0; writes <= 4; writes++) {
      const blocks = snapshotBlocks(writes, false)
      expect(blocks.retained).toHaveLength(4 + writes)
      expect(blocks.snapshot).toEqual(['base-0', 'base-1', 'base-2', 'base-3'])
      expect(snapshotBlocks(writes, true).retained).toHaveLength(4)
      expect(new Set(blocks.live).size).toBe(4)
    }
  })
  it('allocates unique public translation ports and reverses replies to the correct owner', () => {
    for (const ports of [1, 2, 3]) {
      const nat = natMappings(ports)
      expect(nat.mappings.length + nat.waiting.length).toBe(3)
      expect(new Set(nat.mappings.map((entry) => entry.publicPort)).size).toBe(ports)
      for (const entry of nat.mappings) expect(nat.reply(entry.publicPort)).toBe(entry.source)
      expect(nat.reply(9999)).toBeUndefined()
    }
  })
  it('refuses startup without verified image bytes and keeps provisioning failures non-ready', () => {
    for (const valid of [true, false]) for (const cached of [true, false]) for (const network of [true, false]) {
      expect(cloudBuildingReading(topic('images'), { valid, cached, network }).value).toBe(Number(valid && (cached || network)))
    }
    expect(cloudBuildingReading(topic('baremetal'), { failed: 'install', retry: false }).value).toBe(0)
    expect(cloudBuildingReading(topic('baremetal'), { failed: 'install', retry: true }).value).toBe(1)
  })
  it('distinguishes failure scopes, forwarding policy and finite fabric paths', () => {
    expect(['cell', 'zone', 'region'].map((scope) => cloudBuildingReading(topic('domains'), { scope }).value)).toEqual([2, 4, 12])
    expect(cloudBuildingReading(topic('overlay'), { same: false, bypass: false }).value).toBe(0)
    expect(cloudBuildingReading(topic('overlay'), { same: false, bypass: true }).value).toBe(1)
    expect(cloudBuildingReading(topic('fabric'), { spines: 2, failed: 2 }).value).toBe(0)
    expect(cloudBuildingReading(topic('fabric'), { spines: 4, failed: 1 }).value).toBe(3)
  })
  it('draws one path per configured spine and sends packets only through surviving spines', () => {
    const scene = getLesson(topic('fabric'))!.scene
    const run = (spines: number, failed: number) => {
      const params = { spines, failed }
      const engine = new SimEngine(scene, 7)
      for (let tick = 0; tick < 40; tick++) engine.step(.05, { params, failed: [], mission: null })
      return {
        edges: presentScene(scene, params).edges,
        cut: engine.drain().cut,
        tags: new Set(engine.frame().tags.map(({ text }) => text)),
      }
    }
    expect(run(2, 1)).toEqual({
      edges: [['client', 'a'], ['a', 'result'], ['client', 'b'], ['b', 'result']],
      cut: [['client', 'a'], ['a', 'result']],
      tags: new Set(['via Spine 2']),
    })
    expect(run(2, 2).tags.size).toBe(0)
    expect(run(4, 1).tags).toEqual(new Set(['via Spine 2', 'via Spine 3', 'via Spine 4']))
  })
  it('requires k surviving fragments and the configured replica minimum', () => {
    for (let parity = 1; parity <= 4; parity++) for (let lost = 0; lost <= 5; lost++) {
      expect(cloudBuildingReading(topic('erasure'), { parity, lost }).value).toBe(Number(4 + parity - lost >= 4))
    }
    for (let failed = 0; failed <= 2; failed++) for (let minimum = 1; minimum <= 3; minimum++) {
      expect(cloudBuildingReading(topic('rbd'), { failed, minimum }).value).toBe(Number(3 - failed >= minimum))
    }
  })
  it('shares host CPU per thread, per cgroup weight, by cap or by pinning (tools/rollout/tenant_cpu.py)', () => {
    expect(tenantRun('none', 8, 150)).toMatchObject({ capA: 0.44, overloaded: true, served: 89, timeouts: 61 })
    expect(tenantRun('none', 2, 150)).toMatchObject({ latency: 20, timeouts: 0 })
    expect(tenantRun('weight', 8, 150)).toMatchObject({ latency: 20, usedB: 3.25, idle: 0 })
    expect(tenantRun('max', 8, 150)).toMatchObject({ usedB: 2, idle: 1.25, throttled: true })
    expect(tenantRun('cpuset', 8, 150)).toMatchObject({ usedB: 3, idle: 0.25 })
    expect(tenantRun('cpuset', 8, 250).timeouts).toBe(50)
  })
  it('fulfills all three setups for every new shared cloud lesson through the engine', () => {
    for (const id of Object.keys(CLOUD_BUILD_TOPICS) as CloudBuildTopic[]) {
      const lesson = getLesson(id)!
      expect(lesson.walkthroughs).toHaveLength(3)
      expect(lesson.quiz).toHaveLength(3)
      for (const [index, experiment] of lesson.experiments!.entries()) {
        const setup = lesson.tries![index]![0]
        const params = { ...controlDefaults(lesson.scene.sim), ...('set' in setup ? setup.set : {}) }
        const engine = new SimEngine(lesson.scene, 7)
        for (let tick = 0; tick < 400; tick++) engine.step(.05, { params, failed: [], mission: null })
        const stats = engine.drain().stats
        for (const target of experiment.expect ?? []) {
          const value = stats.find((stat) => stat.label === target.stat)?.num
          expect(value, `${id} experiment ${index}`).toBeDefined()
          if (target.goes === 'zero') expect(value).toBe(0)
          if (target.goes === 'above') expect(value).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(value).toBeLessThan(target.value!)
        }
      }
    }
  })
})
