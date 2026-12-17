import { describe, expect, it } from 'vitest'
import { SPLASH_MIN_MS, splashHoldMs } from '../src/lib/splash'

describe('splash hold', () => {
  it('holds a fast first load until the minimum', () => {
    expect(splashHoldMs(150, false)).toBe(SPLASH_MIN_MS - 150)
  })
  it('does not hold a load that already took the minimum', () => {
    expect(splashHoldMs(SPLASH_MIN_MS + 300, false)).toBe(0)
  })
  it('does not hold once the splash was shown in this tab', () => {
    expect(splashHoldMs(50, true)).toBe(0)
  })
})
