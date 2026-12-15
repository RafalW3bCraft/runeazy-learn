import { describe, expect, it } from 'vitest'
import { companies, companyKey, realSystems, sameCompany } from '../src/lib/realWorld'

/** By company (DESIGN.md 9, screen 16): 371 real systems, 132 companies, the ones with the most systems first. */
describe('companies', () => {
  it('merges Facebook with Meta and Amazon with Amazon Web Services', () => {
    expect(companyKey('Meta')).toBe('Facebook')
    expect(companyKey('Meta (Facebook)')).toBe('Facebook')
    expect(companyKey('Facebook')).toBe('Facebook')
    expect(companyKey('Amazon Web Services')).toBe('Amazon')
    expect(companyKey(' Netflix ')).toBe('Netflix')
  })

  it('counts the cases by publisher', () => {
    expect(realSystems()).toHaveLength(371)
    const all = companies()
    expect(all).toHaveLength(132)
    const size = (name: string) => all.find((c) => c.name === name)?.topics.length
    expect(size('Google')).toBe(44)
    expect(size('Netflix')).toBe(6)
    expect(size('Amazon')).toBe(51)
    expect(size('Uber')).toBe(8)
    expect(size('Facebook')).toBe(15)
    expect(all[0].name).toBe('Amazon')
    expect(all[1].name).toBe('Google')
  })

  it('sorts by the number of systems, then by name', () => {
    const all = companies()
    for (let i = 1; i < all.length; i++) {
      const [a, b] = [all[i - 1], all[i]]
      expect(a.topics.length > b.topics.length || (a.topics.length === b.topics.length && a.name.localeCompare(b.name) <= 0), `${a.name} before ${b.name}`).toBe(true)
    }
  })

  it('finds the other systems of the same company across the merged names', () => {
    expect(sameCompany('caching').map((s) => s.id)).toEqual(['storage-engines', 'data-modelling', 'batch-processing', 'cache-invalidation', 'internet-routing-bgp', 'inside-data-centre', 'racks-top-of-rack', 'training-inference', 'tokens', 'retrieval-augmented-generation', 'training-checkpoints', 'cloud-build-firmware-and-hardware-failures', 'cloud-build-leaf-spine-and-bgp', 'network-debugging'])
    expect(sameCompany('multi-region').length).toBe(50)
  })
})
