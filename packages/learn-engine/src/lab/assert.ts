import type { Assert } from './types'
import { show } from './format'

export class AssertionError extends Error {
  name = 'AssertionError'
}

function isEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (a instanceof Map && b instanceof Map) {
    return a.size === b.size && [...a].every(([k, v]) => b.has(k) && isEqual(v, b.get(k)))
  }
  if (a instanceof Set && b instanceof Set) {
    return a.size === b.size && [...a].every((v) => b.has(v))
  }
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  return ka.length === kb.length && ka.every((k) => k in b && isEqual((a as any)[k], (b as any)[k]))
}

const fail = (message: string | undefined, detail: string): never => {
  throw new AssertionError(message ? `${message}: ${detail}` : detail)
}

export const assert: Assert = {
  equal(actual, expected, message) {
    if (!Object.is(actual, expected)) fail(message, `expected ${show(expected)}, got ${show(actual)}`)
  },
  deepEqual(actual, expected, message) {
    if (!isEqual(actual, expected)) fail(message, `expected ${show(expected)}, got ${show(actual)}`)
  },
  ok(value, message) {
    if (!value) fail(message, `expected a truthy value, got ${show(value)}`)
  },
  near(actual, expected, tolerance, message) {
    if (typeof actual !== 'number' || Number.isNaN(actual) || Math.abs(actual - expected) > tolerance) {
      fail(message, `expected about ${show(expected)} (±${tolerance}), got ${show(actual)}`)
    }
  },
  throws(fn, message) {
    let threw = false
    try {
      fn()
    } catch {
      threw = true
    }
    if (!threw) fail(message, 'expected the call to throw an error, but it returned normally')
  },
}
