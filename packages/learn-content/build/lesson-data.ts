import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { PROVIDER_MODELS, PROVIDER_REBUILT, providerReading, type ProviderTopic } from '../../learn-engine/src/sim/scenarios/providerModels.ts'
import type { ApplicationCheck, OperatingCase, Params } from '../../learn-engine/src/types'

// Resolve authored cloud examples while building lesson assets, using the same presets and math as Try it.
function providerValues(id: string, tries: { set: Params }[][] | undefined): Record<string, string> {
  if (!Object.hasOwn(PROVIDER_MODELS, id) || PROVIDER_REBUILT.has(id as ProviderTopic)) return {}
  const values: Record<string, string> = {}
  for (const [index, name] of ['baseline', 'doubleX', 'doubleY'].entries()) {
    const params = tries?.[index]?.[0]?.set
    if (!params || typeof params.x !== 'number' || typeof params.y !== 'number') throw new Error(`Missing cloud preset ${name} in ${id}`)
    values[name + '.x'] = String(params.x)
    values[name + '.y'] = String(params.y)
    values[name + '.result'] = providerReading(id as ProviderTopic, params).value.toFixed(2)
  }
  return values
}

/** This package's lessons and content, wherever the app or tool that builds them has its root. */
const LESSONS = fileURLToPath(new URL('../src/lessons', import.meta.url))
const CONTENT = fileURLToPath(new URL('../src/content', import.meta.url))

/** Full lesson assets stay outside JavaScript. The catalogue retains only card/progress information. */
export function readLessonData() {
  const base = LESSONS
  const cases: Record<string, OperatingCase> = JSON.parse(readFileSync(path.join(CONTENT, 'operating-decisions.json'), 'utf8'))
  const checks: Record<string, ApplicationCheck> = JSON.parse(readFileSync(path.join(CONTENT, 'application-checks.json'), 'utf8'))
  return readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((entry) => {
    const dir = path.join(base, entry.name)
    const read = (file: string) => {
      try { return readFileSync(path.join(dir, file), 'utf8') } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw error
      }
    }
    const json = (file: string) => { const value = read(file + '.json'); return value === undefined ? undefined : JSON.parse(value) }
    const meta = json('meta')
    if (!meta) return []
    const tries = json('tries')
    const values = providerValues(meta.id, tries)
    function exampleJson(file: string) {
      const raw = read(file + '.json')
      if (raw === undefined) return undefined
      return JSON.parse(raw.replace(/\{\{(baseline|doubleX|doubleY)\.(\w+)\}\}/g, (_, run, field) => {
        const value = values[run + '.' + field]
        if (value === undefined) throw new Error(`Unknown example value ${run}.${field} in ${dir}/${file}.json`)
        return value
      }))
    }
    const lesson = {
      operatingCase: cases[meta.id], applicationCheck: checks[meta.id], meta, scene: json('scene') ?? { nodes: [], edges: [] }, quiz: json('quiz') ?? [], missions: json('missions') ?? [],
      walkthroughs: exampleJson('walkthroughs') ?? [], tries, guesses: json('guesses'), experiments: exampleJson('experiments'),
      learn: json('learn'), inside: exampleJson('inside'), real: json('realworld'), content: read('content.md') ?? '',
    }
    return [{ lesson, hook: json('hook'), explain: json('explain') ?? [] }]
  }).sort((a, b) => a.lesson.meta.order - b.lesson.meta.order)
}

type Data = ReturnType<typeof readLessonData>[number]
const outline = (walk: any) => walk && ({ id: walk.id, title: walk.title, summary: walk.summary, level: walk.level, kind: walk.kind, steps: walk.steps.map(() => ({ title: '', subtitle: '', text: '' })) })

export function previewLesson({ lesson }: Data) {
  // Preserve ids, counts and the original task names. Long prose and every animation/artefact load with the topic.
  const content = lesson.content.split(/^## /m).slice(1).flatMap((section: string) => {
    const [heading, ...lines] = section.split('\n')
    if (!['overview', 'how it works', 'try it'].includes(heading.trim().toLowerCase())) return []
    const text = heading.trim().toLowerCase() === 'try it' ? lines.join('\n') : lines.map((line: string) => line.split(/(?<=[.!?])\s/)[0]).join('\n')
    return [`## ${heading}\n${text}`]
  }).join('\n\n')
  return {
    ...lesson, content, operatingCase: undefined, applicationCheck: undefined,
    scene: { ...lesson.scene, nodes: lesson.scene.nodes.map((node: any) => ({ ...node, info: undefined })) },
    walkthroughs: lesson.walkthroughs.map(outline),
    inside: lesson.inside?.map((view: any) => ({ id: view.id, part: view.part, title: view.title, summary: view.summary, level: view.level, boxes: [], steps: view.steps.map(() => ({ title: '', text: '', set: {} })) })),
    real: lesson.real && { company: lesson.real.company, system: lesson.real.system, headline: lesson.real.headline, asOf: lesson.real.asOf, parts: lesson.real.parts, where: lesson.real.where, story: '', facts: [], takeaway: '', sources: [], walk: outline(lesson.real.walk) },
    learn: lesson.learn?.map((scene: any) => ({ idea: scene.idea, steps: [] })),
    quiz: lesson.quiz.map(() => ({ q: '', options: [], answer: 0, explain: '' })),
    tries: undefined, guesses: undefined, experiments: lesson.experiments?.map((experiment: any) => ({ do: experiment.do, wait: experiment.wait, watch: [], see: [], why: '', then: '' })),
  }
}

/** Search needs the prose, but none of the packets, images, code artefacts or scene geometry. */
export function searchLesson({ lesson }: Data) {
  return {
    ...previewLesson({ lesson } as Data), content: lesson.content,
    walkthroughs: lesson.walkthroughs.map((walk: any) => ({ ...outline(walk), steps: walk.steps.map((step: any) => ({ title: step.title, subtitle: step.subtitle, text: step.text })) })),
    inside: lesson.inside?.map((view: any) => ({ id: view.id, part: view.part, title: view.title, summary: view.summary, level: view.level, boxes: view.boxes.map((box: any) => ({ id: box.id, kind: box.kind, label: box.label })), steps: view.steps.map((step: any) => ({ title: step.title, text: step.text })) })),
  }
}

/** Every topic's hook picture, keyed by topic: its own asset, loaded when a page first draws one. */
export function hooksOf(records: Data[]) {
  return Object.fromEntries(records.filter((record) => record.hook).map((record) => [record.lesson.meta.id, record.hook]))
}

/** Every topic's hook question, a line each: small enough for the catalogue, which lists and maps show at once. */
export function questionsOf(records: Data[]): Record<string, string> {
  return Object.fromEntries(records.filter((record) => record.hook?.question).map((record) => [record.lesson.meta.id, record.hook.question]))
}

export function lessonDataPlugin(): Plugin {
  let testing = false
  let serving = false
  let cached: ReturnType<typeof readLessonData> | undefined
  const data = () => cached ??= readLessonData()
  const prefix = '/@lesson-data/'
  return {
    name: 'lesson-data',
    configResolved(config) { testing = config.mode === 'test' && config.command === 'serve'; serving = config.command === 'serve' },
    resolveId(id) { if (id.startsWith('virtual:lesson-')) return '\0' + id },
    load(id) {
      if (id === '\0virtual:lesson-catalogue') {
        const records = data()
        const catalogue = records.map(previewLesson)
        const hooks = hooksOf(records)
        const questions = questionsOf(records)
        if (testing) {
          const loaders = Object.fromEntries(records.map((record) => [record.lesson.meta.id, `virtual:lesson-payload/${record.lesson.meta.id}`]))
          return `export const catalogue=${JSON.stringify(catalogue)}; export const hookQuestions=${JSON.stringify(questions)}; export const urls=${JSON.stringify(Object.fromEntries(records.map((r) => [r.lesson.meta.id, r.lesson.meta.id])))}; export const searchUrl='search'; export const hooksUrl='hooks'; const loaders={${Object.entries(loaders).map(([key, module]) => `${JSON.stringify(key)}:()=>import(${JSON.stringify(module)}).then(m=>m.default)`).join(',')}}; export const readData=async(url)=>url==='search'?${JSON.stringify(records.map(searchLesson))}:url==='hooks'?${JSON.stringify(hooks)}:loaders[url]();`
        }
        const asset = (name: string, value: unknown) => serving ? JSON.stringify(prefix + name) : `import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'asset', name, source: JSON.stringify(value) })}`
        const urls = records.map((record) => `${JSON.stringify(record.lesson.meta.id)}:${asset(record.lesson.meta.id + '.json', record)}`).join(',')
        const index = asset('lesson-catalogue.json', { catalogue, questions })
        const search = asset('lesson-search.json', records.map(searchLesson))
        const hookPictures = asset('lesson-hooks.json', hooks)
        return `export async function readData(url){const response=await fetch(url);if(!response.ok)throw new Error('Could not load lesson content ('+response.status+')');return response.json()}; const index=await readData(${index}); export const catalogue=index.catalogue; export const hookQuestions=index.questions; export const urls={${urls}}; export const searchUrl=${search}; export const hooksUrl=${hookPictures};`
      }
      if (testing && id.startsWith('\0virtual:lesson-payload/')) {
        const record = data().find((record) => record.lesson.meta.id === id.split('/').at(-1))
        return `export default ${JSON.stringify(record)}`
      }
    },
    configureServer(server) {
      server.watcher.add([LESSONS, path.join(CONTENT, 'operating-decisions.json'), path.join(CONTENT, 'application-checks.json')])
      server.middlewares.use(prefix, (req, res, next) => {
        const file = (req.url ?? '').split('?')[0].replace(/^\//, '')
        const records = data()
        const value = file === 'lesson-catalogue.json' ? { catalogue: records.map(previewLesson), questions: questionsOf(records) }
          : file === 'lesson-search.json' ? records.map(searchLesson) : file === 'lesson-hooks.json' ? hooksOf(records)
          : records.find((r) => r.lesson.meta.id + '.json' === file)
        if (!value) return next()
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-cache')
        res.end(JSON.stringify(value))
      })
    },
    handleHotUpdate(ctx) {
      if (!ctx.file.startsWith(LESSONS + path.sep) && !['operating-decisions.json', 'application-checks.json'].some((name) => ctx.file === path.join(CONTENT, name))) return
      cached = undefined
      const module = ctx.server.moduleGraph.getModuleById('\0virtual:lesson-catalogue')
      if (module) ctx.server.moduleGraph.invalidateModule(module)
      ctx.server.ws.send({ type: 'full-reload' })
      return []
    },
  }
}
