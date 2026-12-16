import { readFileSync, readdirSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import path from 'node:path'

const root = path.resolve('dist')
const manifest = JSON.parse(readFileSync(path.join(root, '.vite/manifest.json'), 'utf8'))
const visited = new Set()
function include(key) {
  if (visited.has(key) || !manifest[key]) return
  visited.add(key)
  for (const dependency of manifest[key].imports ?? []) include(dependency)
}
// The bootstrap and catalogue screen are immediately opened dynamic entries; count them, too.
for (const [key, entry] of Object.entries(manifest)) {
  if (entry.isEntry || key === 'src/bootstrap.tsx' || key === 'src/ui/explore/Explore.tsx') include(key)
}
const initial = [...new Set([...visited].map((key) => manifest[key].file))].filter((file) => file.endsWith('.js'))
const bytes = (file) => readFileSync(path.join(root, file))
const initialBytes = initial.reduce((sum, file) => sum + bytes(file).length, 0)
const initialGzipBytes = initial.reduce((sum, file) => sum + gzipSync(bytes(file)).length, 0)
const assets = readdirSync(path.join(root, 'assets'))
const chunks = assets.filter((file) => file.endsWith('.js') && !file.includes('.worker-'))
const largest = chunks.map((file) => ({ file, bytes: statSync(path.join(root, 'assets', file)).size })).sort((a, b) => b.bytes - a.bytes)[0]
const catalogueFile = assets.find((file) => file.startsWith('lesson-catalogue-') && file.endsWith('.json'))
if (!catalogueFile) throw new Error('The separately emitted lesson catalogue is missing.')
const catalogue = readFileSync(path.join(root, 'assets', catalogueFile))
// Every page waits on the catalogue before it draws, so the page itself must start its download (see cataloguePreload).
const page = readFileSync(path.join(root, 'index.html'), 'utf8')
const preloads = [...page.matchAll(/<link [^>]*>/g)].map(([tag]) => tag)
if (!preloads.some((tag) => tag.includes('rel="preload"') && tag.includes(`/assets/${catalogueFile}"`) && tag.includes('as="fetch"') && tag.includes('crossorigin'))) {
  throw new Error(`index.html does not preload the catalogue (${catalogueFile}).`)
}
const hooksFile = assets.find((file) => file.startsWith('lesson-hooks-') && file.endsWith('.json'))
if (!hooksFile) throw new Error('The separately emitted hook pictures are missing.')
const hooks = readFileSync(path.join(root, 'assets', hooksFile))
const unexpected = initial.filter((file) => /\/(?:three[~-]|editor~CodeEditor|SearchSheet-|TopicFrame-|Scene-|LiveSystem-)/.test(file))
if (unexpected.length) throw new Error(`Deferred screen dependencies reached startup: ${unexpected.join(', ')}`)
if (initialBytes > 1_500_000) throw new Error(`Startup JavaScript exceeds 1.5 MB: ${initialBytes} bytes`)
if (largest.bytes > 500_000) throw new Error(`JavaScript chunk exceeds 500 kB: ${largest.file} (${largest.bytes} bytes)`)
// 3.2 MB since 2026-11-28: rebuilding the arithmetic-template lessons into full lessons adds about 2 kB each to
// the catalogue (outlines of their examples, views and experiments). Since 2026-12-05 the hook pictures are their
// own asset, loaded when a page first draws one, and the catalogue keeps only each hook's question.
// 2.4 MB since 2026-12-17: it no longer carries the simulation settings, the summaries of examples and Inside views,
// where a real system is used, or more than the first sentence of each thing to try. Nothing outside an open topic
// read them, and a topic loads its own full lesson.
if (catalogue.length > 2_400_000) throw new Error(`The catalogue exceeds 2.4 MB: ${catalogue.length} bytes`)
if (hooks.length > 400_000) throw new Error(`The hook pictures exceed 400 kB: ${hooks.length} bytes`)
const report = {
  initialJavaScript: initialBytes,
  initialJavaScriptGzip: initialGzipBytes,
  catalogue: catalogue.length,
  catalogueGzip: gzipSync(catalogue).length,
  hooks: hooks.length,
  largestMainThreadChunk: largest,
  deferredLessonAssets: assets.filter((file) => file.endsWith('.json') && !/^lesson-(catalogue|search|hooks)-/.test(file)).length,
}
console.log('Bundle budgets passed:', JSON.stringify(report, null, 2))
