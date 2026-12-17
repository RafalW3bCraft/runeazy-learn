import { describe, expect, it } from 'vitest'
// Tests get the whole package: only src/ gets the build's slim module (build/slim-icons.ts).
import * as simpleIcons from 'simple-icons'
import { parsePath, roundPath } from '../build/slim-icons'

const flat = (path: string) => parsePath(path).flatMap((part) => [part.command, ...part.args])

describe('parsePath', () => {
  it('reads numbers that touch, and an arc\'s single-digit flags', () => {
    expect(flat('M1.5.5-2 3l3-4')).toEqual(['M', 1.5, 0.5, -2, 3, 'l', 3, -4])
    // In an arc, "0 011.5 2" is the flags 0 and 1, then 1.5 and 2.
    expect(flat('a1 1 0 011.5 2')).toEqual(['a', 1, 1, 0, 0, 1, 1.5, 2])
    expect(flat('A2 2 0 1 1 3 4z')).toEqual(['A', 2, 2, 0, 1, 1, 3, 4, 'z'])
  })
})

describe('roundPath', () => {
  it('rounds to two decimals and writes them as simple-icons does', () => {
    expect(roundPath('M11.64703 9.88245h0.46316v-0.004')).toBe('M11.65 9.88h.46v0')
    expect(roundPath('M1 2.5-0.25.125')).toBe('M1 2.5-.25.13')
  })

  it('keeps numbers apart when rounding takes away what separated them', () => {
    expect(flat(roundPath('M1.0004.5'))).toEqual(['M', 1, 0.5])
    expect(flat(roundPath('M5-0.004'))).toEqual(['M', 5, 0])
    expect(flat(roundPath('M1.5.004'))).toEqual(['M', 1.5, 0])
  })

  it('leaves an arc\'s flags as they are', () => {
    expect(flat(roundPath('a1.0004 1.0004 0 011.5049 2'))).toEqual(['a', 1, 1, 0, 0, 1, 1.505, 2])
  })

  it('leaves every real logo with the same commands, flags and numbers, each within half a hundredth', () => {
    const icons = Object.entries(simpleIcons as Record<string, { path?: string }>).filter(([, icon]) => icon?.path)
    expect(icons.length).toBeGreaterThan(1000)
    let mismatchCount = 0
    const problems: string[] = []
    const record = (problem: string) => {
      mismatchCount += 1
      if (problems.length < 20) problems.push(problem)
    }
    for (const [name, { path }] of icons as [string, { path: string }][]) {
      const before = parsePath(path)
      const after = parsePath(roundPath(path))
      if (after.length !== before.length) record(`${name}: ${before.length} parts became ${after.length}`)
      before.forEach((part, i) => {
        const rounded = after[i]
        if (!rounded) return
        if (rounded.command !== part.command) record(`${name} part ${i}: ${part.command} became ${rounded.command}`)
        if (rounded.args.length !== part.args.length) {
          record(`${name} part ${i}: ${part.args.length} numbers became ${rounded.args.length}`)
          return
        }
        part.args.forEach((n, j) => {
          if (Math.abs(rounded.args[j] - n) > 0.005 + 1e-9) {
            record(`${name} part ${i} number ${j}: ${n} became ${rounded.args[j]}`)
          }
        })
      })
    }
    expect({ mismatchCount, problems }).toEqual({ mismatchCount: 0, problems: [] })
  })
})
