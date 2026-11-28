import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * The literal ban of DESIGN.md 12.2 over the app's own style sheets (src/styles/*.css, the region files; not
 * tokens.css): no colour, font size, weight, line height, z-index or space
 * literal outside the tokens (fonts.css, the @font-face rules, sits with them); px for geometry is allowed. And one laptop block per file, last.
 */
const dir = new URL('../src/styles/', import.meta.url)
const sheets: Record<string, string> = {}
for (const f of readdirSync(dir)) if (f.endsWith('.css') && f !== 'tokens.css' && f !== 'index.css' && f !== 'fonts.css') sheets[`styles/${f}`] = readFileSync(new URL(f, dir), 'utf8')
if (existsSync(new URL('pkg/', dir))) for (const f of readdirSync(new URL('pkg/', dir))) if (f.endsWith('.css')) sheets[`styles/pkg/${f}`] = readFileSync(new URL(`pkg/${f}`, dir), 'utf8')
// The engine's own sheets (packages/learn-engine/src/styles) keep the same rules: they read the same tokens.
const engineDir = new URL('../../packages/learn-engine/src/styles/', import.meta.url)
for (const f of readdirSync(engineDir)) if (f.endsWith('.css') && f !== 'tokens.css') sheets[`engine/styles/${f}`] = readFileSync(new URL(f, engineDir), 'utf8')
const files = Object.keys(sheets)

const LAPTOP = '@media (max-height: 800px), (max-width: 1360px)'
const SPACE = /^(padding|margin|gap|row-gap|column-gap)(-[a-z-]+)?$/
const OK_SPACE = /^(0|auto|calc\([^;]*var\(--s-[^;]*\)|var\(--s-[\w-]+\)|var\(--from\)|-?[\d.]+(em|%)|\s|calc\([^)]*%[^)]*\))+$/
const NAMED = /(^|[\s,(])(white|black|red|green|blue|yellow|orange|gray|grey|silver|navy|purple|pink|gold)(?=$|[\s,)])/i
const COLOUR_PROPS = /^(color|background(-color)?|fill|stroke|border(-[a-z]+)?(-color)?|outline(-color)?|box-shadow|text-decoration(-color)?|caret-color|column-rule)$/

export function problems(source: string): string[] {
  const s = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: string[] = []
  for (const [, p, raw] of s.matchAll(/(?<![\w-])([a-z-]+)\s*:\s*([^;{}]+)/g)) {
    const v = raw.trim()
    if (/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(v)) out.push(`colour literal: ${p}: ${v}`)
    if (COLOUR_PROPS.test(p) && NAMED.test(v)) out.push(`named colour: ${p}: ${v}`)
    if (p === 'font-size' && !v.startsWith('var(--t-') && !v.endsWith('em') && v !== 'inherit') out.push(`font size: ${v}`)
    if (p === 'font') {
      const m = /^(italic\s+)?(\S+)\s+(\S+)/.exec(v)
      if (m && !m[2].startsWith('var(--w-') && m[2] !== 'inherit') out.push(`weight: ${v}`)
      if (m && !m[3].startsWith('var(--t-')) out.push(`font size: ${v}`)
      const lh = /\/\s*(\S+)/.exec(v)
      if (lh && !lh[1].startsWith('var(--lh-')) out.push(`line height: ${v}`)
    }
    if (p === 'font-weight' && !v.startsWith('var(--w-') && v !== 'inherit' && v !== 'normal') out.push(`weight: ${v}`)
    if (p === 'line-height' && !v.startsWith('var(--lh-') && v !== 'inherit') out.push(`line height: ${v}`)
    if (p === 'z-index' && !v.startsWith('var(--z-')) out.push(`z-index: ${v}`)
    if (SPACE.test(p) && !OK_SPACE.test(v)) out.push(`space: ${p}: ${v}`)
  }
  const laptops = s.split(LAPTOP).length - 1
  if (laptops > 1) out.push('more than one laptop block')
  if (laptops === 1) {
    // The laptop block is the last top-level block of the file.
    const at = s.indexOf(LAPTOP)
    let depth = 0
    let end = -1
    for (let i = s.indexOf('{', at); i < s.length; i++) {
      if (s[i] === '{') depth++
      else if (s[i] === '}' && --depth === 0) {
        end = i
        break
      }
    }
    if (s.slice(end + 1).trim()) out.push('the laptop block is not last')
  }
  return out
}

describe('the literal ban (DESIGN.md 12.2)', () => {
  it('finds the style sheets', () => {
    expect(files.length).toBeGreaterThanOrEqual(13)
  })
  for (const file of files)
    it(`${file} uses tokens only`, () => {
      expect(problems(sheets[file])).toEqual([])
    })
  it('catches what it is meant to catch', () => {
    expect(problems('.a { color: #fff; padding: 3px; z-index: 4; }')).toHaveLength(3)
    expect(problems('.a { color: white; }')).toHaveLength(1)
    expect(problems('.a { padding: var(--s-2); color: var(--ink); }')).toEqual([])
    expect(problems(`${LAPTOP} { .a { color: var(--ink); } } .b { color: var(--ink); }`)).toEqual(['the laptop block is not last'])
  })
})
