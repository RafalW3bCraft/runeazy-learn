import { format } from './format'

const MAX_LOG_LINES = 200
const MAX_LINE_LENGTH = 500

/** Collects what learner code prints, capped so a console.log in a loop can't flood the page. */
export function createLogSink() {
  const lines: string[] = []
  let dropped = 0
  const push = (prefix: string, args: unknown[]) => {
    if (lines.length >= MAX_LOG_LINES) {
      dropped++
      return
    }
    const text = prefix + args.map((a) => format(a)).join(' ')
    lines.push(text.length > MAX_LINE_LENGTH ? `${text.slice(0, MAX_LINE_LENGTH)}…` : text)
  }
  const console = {
    log: (...a: unknown[]) => push('', a),
    info: (...a: unknown[]) => push('', a),
    debug: (...a: unknown[]) => push('', a),
    warn: (...a: unknown[]) => push('warn: ', a),
    error: (...a: unknown[]) => push('error: ', a),
  }
  return {
    console,
    /** Printed lines, plus a note if some were dropped. */
    lines: () => (dropped ? [...lines, `… ${dropped} more lines not shown`] : [...lines]),
  }
}

/** Thrown when the learner's code can't be loaded. The message is written for the learner. */
export class LoadError extends Error {
  name = 'LoadError'
}

/**
 * Run the learner's code and return the named top-level functions / classes.
 * Always call this inside a Web Worker (or a test): the code may never return.
 */
export function evaluate<API = Record<string, unknown>>(
  code: string,
  exports: string[],
  console: object = createLogSink().console,
): API {
  const picks = exports.map((n) => `${JSON.stringify(n)}: typeof ${n} === 'undefined' ? undefined : ${n}`).join(', ')
  let load: (console: object) => Record<string, unknown>
  try {
    load = new Function('console', `"use strict";\n${code}\n;return { ${picks} };`) as typeof load
  } catch (e) {
    throw new LoadError(`Syntax error: ${(e as Error).message}`)
  }
  let api: Record<string, unknown>
  try {
    api = load(console)
  } catch (e) {
    throw new LoadError(`Your code threw while loading: ${describe(e)}`)
  }
  const missing = exports.filter((n) => api[n] === undefined)
  if (missing.length) {
    throw new LoadError(
      `Your code must define ${missing.map((n) => `\`${n}\``).join(' and ')} at the top level. Check the name and spelling.`,
    )
  }
  return api as API
}

/** A short, learner-friendly description of anything that was thrown. */
export function describe(e: unknown): string {
  if (e instanceof RangeError && /call stack/i.test(e.message)) {
    return 'Maximum call stack size exceeded (a function keeps calling itself forever)'
  }
  if (e instanceof Error) return e.name === 'Error' || e.name === 'AssertionError' ? e.message : `${e.name}: ${e.message}`
  return `threw ${format(e)}`
}
