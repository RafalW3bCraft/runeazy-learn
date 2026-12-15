// Writes dist/llms.txt after the build: a short Markdown summary of Learn for AI agents and LLMs, in the format
// llmstxt.org describes (a title, a one-paragraph summary, then sections of links), with every written topic, its
// address and its one-line summary, read from each lesson folder's meta.json like build/sitemap.mjs.
// SITE_URL overrides the host (default learn.runeazy.com).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Every written topic: { id, title, summary }, in the course's order. */
export function readTopics(lessonsDir) {
  return readdirSync(lessonsDir)
    .map((dir) => path.join(lessonsDir, dir, 'meta.json'))
    .filter((file) => existsSync(file))
    .map((file) => JSON.parse(readFileSync(file, 'utf8')))
    .filter((meta) => typeof meta.id === 'string' && meta.id && typeof meta.title === 'string')
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.id.localeCompare(b.id))
    .map(({ id, title, summary }) => ({ id, title, summary: typeof summary === 'string' ? summary : '' }))
}

/** One line of a Markdown link list; brackets in a title would end the link text, so they become parentheses. */
const link = (title, url, note) => `- [${title.replace(/\[/g, '(').replace(/\]/g, ')')}](${url})${note ? `: ${note}` : ''}`

export function llmsText(site, topics) {
  const base = site.replace(/\/$/, '')
  return [
    '# RunEazy Learn',
    '',
    '> Computer science you can see: system design, networks, cloud and AI, taught with live 3D systems you can watch, change and break. Free and open source (MPL-2.0 code, CC BY-SA 4.0 lessons).',
    '',
    `Every topic has its own address, ${base}/learn/topic/<id>, with the same screens: the ideas, worked examples, a live simulation to try, a quiz, the inside of the real software, and a real company's system. Lessons cite their sources: official documentation, source code and engineering write-ups.`,
    '',
    '## Areas',
    '',
    link('Learn', `${base}/learn`, 'every subject and its topics, from the basics up'),
    link('Real systems', `${base}/real-systems`, 'the systems named companies run, and what the topics teach about them'),
    link('Build a cloud', `${base}/build-a-cloud`, 'a cloud built up from racks and networks to managed services'),
    '',
    '## Topics',
    '',
    ...topics.map((t) => link(t.title, `${base}/learn/topic/${encodeURIComponent(t.id)}`, t.summary)),
    '',
    '## Optional',
    '',
    link('Source code', 'https://github.com/runeazy/runeazy-learn', 'the app, the engine and the lessons as data'),
    link('Sitemap', `${base}/sitemap.xml`),
    '',
  ].join('\n')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const site = process.env.SITE_URL ?? 'https://learn.runeazy.com'
  const topics = readTopics(path.resolve('../packages/learn-content/src/lessons'))
  writeFileSync(path.resolve('dist/llms.txt'), llmsText(site, topics))
  console.log(`llms.txt: ${topics.length} topics for ${site}`)
}
