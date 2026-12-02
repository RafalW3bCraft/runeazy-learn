import { describe, expect, it } from 'vitest'
import { DEMAND, NEEDED, PER_INSTANCE, QUORUM, outcome, placeInstances, placeReplicas, staticallyStable, type DbPlacement, type Failure } from '@runeazy/learn-engine/sim/scenarios/regions'

const placements: DbPlacement[] = ['spread', 'two-zones', 'one-zone']
const failures: Failure[] = ['none', 'zone-a', 'zone-b', 'region']

describe('Regions and availability zones: what survives a lost zone', () => {
  it('places every instance in a zone the service uses, as evenly as round-robin allows', () => {
    for (let zones = 1; zones <= 3; zones++) for (let n = 3; n <= 12; n++) {
      const per = placeInstances(n, zones)
      expect(per.reduce((a, b) => a + b, 0), `${n} in ${zones}`).toBe(n)
      expect(per.slice(zones).every((x) => x === 0)).toBe(true)
      const used = per.slice(0, zones)
      expect(Math.max(...used) - Math.min(...used)).toBeLessThanOrEqual(1)
    }
    for (const db of placements) expect(placeReplicas(db).reduce((a, b) => a + b, 0)).toBe(3)
  })

  it('never serves more than demand or than the instances left can carry, and serves nothing without a write quorum', () => {
    for (let zones = 1; zones <= 3; zones++) for (let instances = 3; instances <= 12; instances++)
      for (const db of placements) for (const fail of failures) {
        const run = outcome({ zones, instances, db, fail })
        const at = `${zones} zones, ${instances}, ${db}, ${fail}`
        expect(run.served, at).toBeLessThanOrEqual(Math.min(DEMAND, run.instancesLeft * PER_INSTANCE))
        expect(run.quorum, at).toBe(run.replicasLeft >= QUORUM)
        if (!run.quorum) expect(run.served, at).toBe(0)
        expect(run.failedPct, at).toBe(Math.round(((DEMAND - run.served) / DEMAND) * 100))
        if (fail === 'region') expect(run).toMatchObject({ instancesLeft: 0, replicasLeft: 0, service: 'down' })
        if (fail === 'none') expect(run.instancesLeft, at).toBe(instances)
      }
  })

  it('survives losing any one zone exactly when it runs the static-stability count, need / (zones - 1) per zone', () => {
    for (let zones = 2; zones <= 3; zones++) {
      const stable = staticallyStable(zones)
      const survives = (instances: number) => (['zone-a', 'zone-b'] as Failure[]).every((fail) => outcome({ zones, instances, db: 'spread', fail }).failedPct === 0)
      expect(survives(stable), `${zones} zones with ${stable}`).toBe(true)
      expect(survives(stable - 1), `${zones} zones with ${stable - 1}`).toBe(false)
    }
    expect(staticallyStable(3)).toBe(NEEDED * 1.5)
    expect(staticallyStable(2)).toBe(NEEDED * 2)
    expect(staticallyStable(1)).toBe(Infinity)
    // Nine across three zones run at 67% before the failure and 100% after it: the article's "about 66%".
    expect(outcome({ zones: 3, instances: 9, db: 'spread', fail: 'none' }).loadPct).toBe(67)
    expect(outcome({ zones: 3, instances: 9, db: 'spread', fail: 'zone-a' }).loadPct).toBe(100)
  })

  it('keeps the write quorum after any single zone only when no zone holds a majority of the replicas', () => {
    for (const db of placements) {
      const majorityInOneZone = placeReplicas(db).some((n) => n >= QUORUM)
      // Take each of the three zones away in turn and count the replicas left.
      const replicas = placeReplicas(db)
      const survivesEveryZone = [0, 1, 2].every((lost) => replicas.reduce((sum, n, i) => sum + (i === lost ? 0 : n), 0) >= QUORUM)
      expect(survivesEveryZone, db).toBe(!majorityInOneZone)
    }
    // The crash points the lesson shows: two replicas in zone A lose everything with A, nothing with B.
    expect(outcome({ zones: 3, instances: 9, db: 'two-zones', fail: 'zone-a' })).toMatchObject({ capacity: 600, quorum: false, failedPct: 100, service: 'down' })
    expect(outcome({ zones: 3, instances: 9, db: 'two-zones', fail: 'zone-b' })).toMatchObject({ quorum: true, failedPct: 0, service: 'up' })
  })

  it('gives the readings the lesson promises', () => {
    expect(outcome({ zones: 3, instances: 6, db: 'spread', fail: 'zone-a' })).toMatchObject({ capacity: 400, failedPct: 33, quorum: true, service: 'degraded' })
    expect(outcome({ zones: 2, instances: 9, db: 'spread', fail: 'zone-a' })).toMatchObject({ perZone: [5, 4, 0], capacity: 400, failedPct: 33 })
    expect(outcome({ zones: 3, instances: 7, db: 'spread', fail: 'zone-a' })).toMatchObject({ perZone: [3, 2, 2], capacity: 400 })
    expect(outcome({ zones: 1, instances: 6, db: 'spread', fail: 'zone-a' })).toMatchObject({ capacity: 0, service: 'down' })
  })
})
