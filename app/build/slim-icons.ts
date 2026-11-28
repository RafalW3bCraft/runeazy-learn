import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

/**
 * simple-icons ships each logo with its full metadata (source, guidelines, licence, an `svg` getter) and paths to five
 * decimal places. The app reads only `title`, `hex` and `path`, and draws logos on a 24×24 box: the largest is the 3D
 * plate's 128-pixel glyph (engine/models/LogoPlate.tsx), where a hundredth of a unit is under 0.03 of a pixel (arcs keep a
 * thousandth: see roundPath). This plugin replaces `simple-icons` with one module holding just the logos the app's source names (every
 * `import { si… } from 'simple-icons'` under src/ and each package's src/), with those three fields and paths rounded to two decimals: the same
 * logos, a fifth of the size. One module, so a logo two files use is still bundled once. Source files keep importing
 * from `simple-icons`, so types and editors see the package as usual; tests and tools get the whole package.
 */
const ID = '\0slim-icons'

/** Where the source that names logos lives: the app (src) and the engine and content packages (../packages/<name>/src). */
function sources(root: string): string[] {
  const packages = path.join(root, '..', 'packages')
  const inPackages = existsSync(packages) ? readdirSync(packages).map((name) => path.join(packages, name, 'src')).filter((dir) => existsSync(dir)) : []
  return [path.join(root, 'src'), ...inPackages]
}

/** How many arguments each SVG path command takes per segment. */
const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/

export type PathPart = { command: string; args: number[] }

/**
 * An SVG path as its commands and their numbers, read as a browser reads it: a number ends where the next one can't
 * continue it ("1.5.5" is 1.5 and .5, "5-1" is 5 and -1), and an arc's two flags are one digit each ("0 011.5" is the
 * flags 0 and 1, then 1.5).
 */
export function parsePath(path: string): PathPart[] {
  const parts: PathPart[] = []
  let i = 0
  const skip = () => {
    while (i < path.length && /[\s,]/.test(path[i])) i++
  }
  skip()
  while (i < path.length) {
    const command = path[i]
    const count = ARGS[command.toLowerCase()]
    if (count === undefined) throw new Error(`Unknown path command "${command}" at ${i}`)
    i++
    const args: number[] = []
    if (count === 0) {
      parts.push({ command, args })
      skip()
      continue
    }
    for (;;) {
      skip()
      if (i >= path.length || ARGS[path[i].toLowerCase()] !== undefined) break
      const position = args.length % count
      if (command.toLowerCase() === 'a' && (position === 3 || position === 4)) {
        if (path[i] !== '0' && path[i] !== '1') throw new Error(`Arc flag expected at ${i}`)
        args.push(Number(path[i]))
        i++
        continue
      }
      const match = NUMBER.exec(path.slice(i))
      if (!match) throw new Error(`Number expected at ${i} in ${path.slice(i, i + 12)}`)
      args.push(Number(match[0]))
      i += match[0].length
    }
    if (args.length % count) throw new Error(`"${command}" has ${args.length} numbers, not a multiple of ${count}`)
    parts.push({ command, args })
  }
  return parts
}

/** A number as short as SVG allows: "0.5" → ".5", "-0.5" → "-.5". */
function short(n: number): string {
  return String(n).replace(/^(-?)0\./, '$1.')
}

/**
 * The path again, with its numbers rounded to `places` (arcs to one more: a small arc's shape follows its radii closely,
 * so a logo's tiny details, like an eye's highlight, keep theirs), an arc's flags as they are, and only the separators
 * needed.
 */
export function roundPath(path: string, places = 2): string {
  let out = ''
  for (const { command, args } of parsePath(path)) {
    out += command
    const count = ARGS[command.toLowerCase()]
    let previous = ''
    args.forEach((value, index) => {
      const flag = command.toLowerCase() === 'a' && (index % count === 3 || index % count === 4)
      const arc = command.toLowerCase() === 'a'
      let text = flag ? String(value) : short(Number(value.toFixed(arc ? places + 1 : places)))
      if (text === '-0') text = '0'
      // A separator only where the number could run into the one before: not before "-", nor before "." after a
      // number that already has one. Flags always get one, so they can never join a neighbour.
      const needs =
        previous !== '' && (flag || previous === 'flag' || !(text.startsWith('-') || (text.startsWith('.') && previous.includes('.'))))
      out += (needs ? ' ' : '') + text
      previous = flag ? 'flag' : text
    })
  }
  return out
}

/** The `si…` names an importer takes from `simple-icons`. */
function namesIn(code: string): string[] {
  const names = new Set<string>()
  for (const [, list] of code.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"]simple-icons['"]/g))
    for (const part of list.split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0]
      if (/^si[A-Z0-9]/.test(name)) names.add(name)
    }
  return [...names]
}

/** Every source file under `dir`. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(file)
    return /\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) ? [file] : []
  })
}

export function slimIconsPlugin(): Plugin {
  let root = process.cwd()
  return {
    name: 'runeazy-slim-icons',
    enforce: 'pre',
    configResolved(config) {
      root = config.root
    },
    // Only the app's own code and its packages' get the slim module; tests and tools still see the whole package.
    resolveId(source, importer) {
      if (source !== 'simple-icons' || !importer || !sources(root).some((dir) => importer.startsWith(dir + path.sep))) return null
      return ID
    },
    async load(id) {
      if (id !== ID) return null
      const icons = (await import('simple-icons')) as unknown as Record<string, { title: string; hex: string; path: string }>
      const names = new Set(sources(root).flatMap((dir) => sourceFiles(dir)).flatMap((file) => namesIn(readFileSync(file, 'utf8'))))
      const lines = [...names].sort().map((name) => {
        const icon = icons[name]
        if (!icon) throw new Error(`src imports ${name}, which simple-icons doesn't have`)
        return `export const ${name} = ${JSON.stringify({ title: icon.title, hex: icon.hex, path: roundPath(icon.path) })}`
      })
      return lines.join('\n') + '\n'
    },
  }
}
