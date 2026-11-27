import { describe, expect, it } from 'vitest'
import { assert } from '@runeazy/learn-engine/lab/assert'
import { createLogSink, evaluate, LoadError } from '@runeazy/learn-engine/lab/evaluate'
import { format } from '@runeazy/learn-engine/lab/format'
import { runTests } from '@runeazy/learn-engine/lab/runTests'
import type { Lab } from '@runeazy/learn-engine/lab/types'

const lab: Lab<{ next: () => number }> = {
  title: 'Counter',
  brief: '',
  exports: ['next'],
  starter: 'function next() { return 0 }',
  solution: 'let n = 0\nfunction next() { return ++n }',
  hints: [],
  tests: [
    { name: 'starts at 1', run: (api, t) => t.equal(api.next(), 1) },
    { name: 'counts up', run: (api, t) => t.deepEqual([api.next(), api.next()], [1, 2]) },
  ],
  toPolicy: (api) => api,
}

describe('evaluate', () => {
  it('returns the named top-level functions and classes', () => {
    const api = evaluate<{ add: (a: number, b: number) => number; Box: new () => object }>(
      'function add(a, b) { return a + b }\nclass Box {}',
      ['add', 'Box'],
    )
    expect(api.add(2, 3)).toBe(5)
    expect(new api.Box()).toBeInstanceOf(api.Box)
  })

  it('accepts const arrow functions too', () => {
    expect(evaluate<{ f: () => number }>('const f = () => 7', ['f']).f()).toBe(7)
  })

  it('explains a missing export', () => {
    expect(() => evaluate('function other() {}', ['pickServer'])).toThrow(LoadError)
    expect(() => evaluate('function other() {}', ['pickServer'])).toThrow(/must define `pickServer`/)
  })

  it('reports syntax errors and load-time throws', () => {
    expect(() => evaluate('function (', ['f'])).toThrow(/Syntax error/)
    expect(() => evaluate('null.x; function f() {}', ['f'])).toThrow(/threw while loading/)
  })

  it('does not leak learner globals into each other', () => {
    evaluate('var leaked = 1; function f() {}', ['f'])
    expect((globalThis as any).leaked).toBeUndefined()
  })
})

describe('runTests', () => {
  it('passes the solution and fails the starter with a readable message', () => {
    const good = runTests(lab, lab.solution)
    expect(good.ok).toBe(true)
    expect(good.passed).toBe(2)

    const bad = runTests(lab, lab.starter)
    expect(bad.ok).toBe(true)
    expect(bad.passed).toBe(0)
    expect(bad.results[0].message).toBe('expected 1, got 0')
  })

  it('gives every test a fresh copy of the code', () => {
    // If state leaked, the second test would see 2 and 3.
    expect(runTests(lab, lab.solution).results.every((r) => r.pass)).toBe(true)
  })

  it('reports load errors instead of test results', () => {
    const run = runTests(lab, 'const x = ')
    expect(run.ok).toBe(false)
    expect(run.error).toMatch(/Syntax error/)
    expect(run.total).toBe(2)
  })

  it('turns runtime errors and infinite recursion into messages', () => {
    const run = runTests(lab, 'function next() { return next() }')
    expect(run.results[0].pass).toBe(false)
    expect(run.results[0].message).toMatch(/keeps calling itself/)
    expect(runTests(lab, 'function next() { return nope.x }').results[0].message).toMatch(/ReferenceError/)
  })

  it('captures console output and caps floods', () => {
    const run = runTests(lab, 'function next() { for (let i = 0; i < 5000; i++) console.log("x", { a: 1 }); return 1 }')
    expect(run.logs[0]).toBe('x { a: 1 }')
    expect(run.logs.length).toBeLessThanOrEqual(201)
    expect(run.logs.at(-1)).toMatch(/more lines not shown/)
  })
})

describe('assert + format', () => {
  it('compares deeply', () => {
    expect(() => assert.deepEqual({ a: [1, new Map([['k', 2]])] }, { a: [1, new Map([['k', 2]])] })).not.toThrow()
    expect(() => assert.deepEqual([1, 2], [1, 3])).toThrow('expected [1, 3], got [1, 2]')
    expect(() => assert.equal('a', 'b', 'first pick')).toThrow('first pick: expected "b", got "a"')
    expect(() => assert.near(0.34, 0.25, 0.05)).toThrow(/about 0.25/)
    expect(() => assert.throws(() => 1)).toThrow(/expected the call to throw/)
  })

  it('formats values like a console', () => {
    expect(format('hi')).toBe('hi')
    expect(format([1, 'a', null])).toBe('[1, "a", null]')
    expect(format(new Set([1]))).toBe('Set(1) {1}')
    class Node {
      v = 1
    }
    expect(format(new Node())).toBe('Node { v: 1 }')
    const cyc: any = { a: 1 }
    cyc.self = cyc
    expect(() => format(cyc)).not.toThrow()
  })
})

describe('log sink', () => {
  it('truncates very long lines', () => {
    const sink = createLogSink()
    sink.console.log('y'.repeat(2000))
    expect(sink.lines()[0].length).toBeLessThanOrEqual(501)
  })
})
