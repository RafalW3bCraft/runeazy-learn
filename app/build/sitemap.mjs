// Writes dist/sitemap.xml after the build: Learn's home, its two whole-site areas and every written topic, so
// search engines find each lesson by its own address. SITE_URL overrides the host (default learn.runeazy.com).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const site = (process.env.SITE_URL ?? 'https://learn.runeazy.com').replace(/\/$/, '')
const lessons = path.resolve('../packages/learn-content/src/lessons')
const ids = readdirSync(lessons)
  .map((dir) => path.join(lessons, dir, 'meta.json'))
  .filter((file) => existsSync(file))
  .map((file) => JSON.parse(readFileSync(file, 'utf8')).id)
  .filter((id) => typeof id === 'string' && id)
  .sort()

const paths = ['/learn', '/real-systems', '/build-a-cloud', ...ids.map((id) => `/learn/topic/${encodeURIComponent(id)}`)]
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `  <url><loc>${site}${p}</loc></url>`).join('\n')}
</urlset>
`
writeFileSync(path.resolve('dist/sitemap.xml'), xml)
console.log(`sitemap: ${paths.length} pages (${ids.length} topics) for ${site}`)
