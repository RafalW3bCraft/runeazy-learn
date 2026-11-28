import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The contrast floors of DESIGN.md 5, measured on tokens.css itself with the WCAG 2 formula, on both sheets.
const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

// The engine's own tokens: its neutral colours, the defaults any app replaces, keep the same floors.
const engineCss = readFileSync(new URL('../../packages/learn-engine/src/styles/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

function block(selector: string, from = css): Record<string, string> {
  const at = from.indexOf(selector)
  const body = from.slice(from.indexOf('{', at) + 1, from.indexOf('}', at))
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}

// The shared colours are var() references into the theme (src/theme/theme.css) and its accents (src/theme/accents.css): :root is light, .dark is dark.
const theme = readFileSync(new URL('../src/theme/theme.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
function themeBlock(selector: string): Record<string, string> {
  const at = theme.indexOf(`\n${selector} {`)
  const body = theme.slice(theme.indexOf('{', at) + 1, theme.indexOf('}', at))
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}
const resolved = (own: Record<string, string>, from: Record<string, string>) =>
  Object.fromEntries(Object.entries(own).map(([k, v]) => [k, v.replace(/^var\((--[\w-]+)\)$/, (_, name) => from[name] ?? v)]))

const SHEETS = {
  paper: resolved(block(":root,\n[data-theme='light']"), themeBlock(':root')),
  blueprint: resolved(block("[data-theme='dark'] {"), { ...themeBlock(':root'), ...themeBlock('.dark') }),
  'engine paper': block(":root,\n[data-theme='light']", engineCss),
  'engine blueprint': block("[data-theme='dark'] {", engineCss),
}

function rgb(value: string): [number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)
  if (!hex) throw new Error(`not a #rrggbb colour: ${value}`)
  const n = parseInt(hex[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const luminance = (value: string) => {
  const [r, g, b] = rgb(value).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const ratio = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

describe('tokens.css contrast (DESIGN.md 5)', () => {
  for (const [name, t] of Object.entries(SHEETS)) {
    describe(name, () => {
      const papers = ['--paper-sunk', '--paper-0', '--paper-1', '--paper-2']
      it('has both sheets read', () => {
        for (const p of [...papers, '--ink', '--ink-2', '--ink-3', '--line-2', '--signal', '--on-signal']) expect(t[p], p).toMatch(/^#/)
      })
      for (const ink of ['--ink', '--ink-2', '--ink-3'])
        for (const paper of papers)
          it(`${ink} on ${paper} is 4.5:1 or more`, () => {
            expect(ratio(t[ink], t[paper])).toBeGreaterThanOrEqual(4.5)
          })
      for (const paper of papers)
        it(`--line-2 on ${paper} is 3:1 or more`, () => {
          expect(ratio(t['--line-2'], t[paper])).toBeGreaterThanOrEqual(3)
        })
      it('ink on the highlighter is 4.5:1 or more', () => {
        expect(ratio(t['--on-signal'], t['--signal'])).toBeGreaterThanOrEqual(4.5)
      })
    })
  }
  it('the blueprint stage faces stand 1.3:1 or more off the sheet', () => {
    const t = SHEETS.blueprint
    for (const face of ['--stage-top', '--stage-left', '--stage-right']) expect(ratio(t[face], t['--paper-0']), face).toBeGreaterThanOrEqual(1.3)
  })
})
