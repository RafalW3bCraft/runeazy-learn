import { describe, expect, it } from 'vitest'
import { BOOT_MS, crossings, isolationOf, poolRun, type GuestAction, type Isolation } from '@runeazy/learn-engine/sim/scenarios/microvm'

describe('MicroVMs: the virtualization boundary and the pre-booted pool', () => {
  it('never lets a pool miss wait longer than one boot, and never makes a bigger pool worse', () => {
    for (const rate of [8, 16, 24, 40, 64, 80]) {
      let before = Infinity
      for (let pool = 0; pool <= 12; pool++) {
        const run = poolRun(rate, pool)
        expect(run.worst, `${rate}/s pool ${pool}`).toBeLessThanOrEqual(BOOT_MS)
        expect(run.mean).toBeLessThanOrEqual(before)
        before = run.mean
      }
    }
  })

  it("needs exactly Little's law: rate x boot time, and nobody waits from there on", () => {
    for (const rate of [8, 16, 40, 64, 80]) {
      const needed = (rate * BOOT_MS) / 1000
      expect(poolRun(rate, Math.ceil(needed)).waited, `${rate}/s`).toBe(0)
      if (needed >= 1) expect(poolRun(rate, Math.ceil(needed) - 1).waited, `${rate}/s, one short`).toBeGreaterThan(0)
    }
    // Each pool place serves 1000 / BOOT_MS = 8 requests a second; the rest boot on demand.
    expect(poolRun(40, 4)).toMatchObject({ count: 80, waited: 16, mean: 25 })
  })

  it('sends a microVM device access through KVM and the jailed VMM, and a container syscall straight to the host kernel', () => {
    for (const action of ['disk', 'net'] as GuestAction[]) {
      expect(crossings(action, 'microvm').map((c) => `${c.from}>${c.to}`)).toEqual(['guest>kernel', 'kernel>vmm', 'vmm>host', 'vmm>kernel'])
      expect(crossings(action, 'container').map((c) => `${c.from}>${c.to}`)).toEqual(['guest>kernel', 'kernel>host'])
    }
    for (const isolation of ['microvm', 'container'] as Isolation[]) expect(isolationOf('compute', isolation).exits).toBe(0)
  })

  it('contains an exploit in the VMM process for a microVM, and exposes every tenant through a shared kernel', () => {
    expect(isolationOf('exploit', 'microvm')).toMatchObject({ othersExposed: 0, sharedKernels: 0, contained: true, layers: 3 })
    expect(isolationOf('exploit', 'container')).toMatchObject({ othersExposed: 1, sharedKernels: 1, contained: false, layers: 1 })
    expect(crossings('exploit', 'microvm').at(-1)).toMatchObject({ from: 'vmm', tone: 'err' })
  })
})
