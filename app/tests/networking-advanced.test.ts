import { describe, expect, it } from 'vitest'
import { transportNumbers, selectedRoute } from '@runeazy/learn-engine/sim/scenarios/networkingAdvanced'
import { lastAddress } from '../src/lib/route'
import { useAppStore } from '../src/store/useAppStore'

describe('advanced networking models', () => {
  it('isolates loss recovery to one QUIC stream', () => {
    expect(transportNumbers('h2', 4, 80, true)).toEqual({ affected: 4, average: 160 })
    expect(transportNumbers('h3', 4, 80, true)).toEqual({ affected: 1, average: 100 })
    expect(transportNumbers('h3', 4, 80, false)).toEqual({ affected: 0, average: 80 })
  })
  it('fails over, honors withdrawal, and rejects invalid origins', () => {
    expect(selectedRoute(false, true, true, false, true)).toBe('backup')
    expect(selectedRoute(true, true, false, false, true)).toBe('none')
    expect(selectedRoute(true, true, true, true, false)).toBe('rogue')
    expect(selectedRoute(true, true, true, true, true)).toBe('primary')
  })
  it('keeps Continue on the saved learner address across hero topics', () => {
    const state = useAppStore.getState()
    for (const lessonId of ['caching', 'dns', 'load-balancer']) {
      expect(lastAddress({ ...state, home: true, lessonId, previewAddress: '/learn/topic/http-https/try' })).toBe('/learn/topic/http-https/try')
    }
    expect(lastAddress({ ...state, home: true, lessonId: 'dns', previewAddress: '' })).toBe('')
  })
})
