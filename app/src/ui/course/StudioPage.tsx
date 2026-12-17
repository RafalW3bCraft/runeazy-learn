import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, Copy, Download, Eye, FilePlus2, Plus, StickyNote, Trash2, Upload } from 'lucide-react'
import { COURSE_LIMITS, COURSE_STEPS, validateCourse, type Course, type CourseItem, type CourseQuestion, type NoteItem, type TopicItem } from '@runeazy/learn-content/course/format'
import { COURSE_LINK_MAX, COURSE_LINK_WARN, encodeCourseLink, type CourseLinkWrite } from '@runeazy/learn-content/course/link'
import { courseFile, readCourseFile } from '@runeazy/learn-content/course/file'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { Button } from '@/components/ui/button'
import { PATH } from '../../lib/path'
import { addNote, addTopic, moveItem, newDraft, newQuestion, putStudioCourse, removeItem, removeStudioCourse, setItem, studioCourse, studioCourses, toggleStep, type StudioCourse } from '../../lib/studio'
import { extensions } from '../../slots/extensions'
import { CourseView } from './CourseView'

const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground'
const label = 'mb-1 block text-xs text-muted-foreground'

/** /studio/: a teacher's courses in this browser (`#`), one open in the editor (`#<id>`), or its preview (`#<id>/preview`). */
export default function StudioPage() {
  const [hash, setHash] = useState(() => location.hash.slice(1))
  useEffect(() => {
    const onHash = () => setHash(location.hash.slice(1))
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  const [id, view] = hash.split('/')
  const open = id ? studioCourse(id) : undefined
  return (
    <div className="min-h-dvh bg-background px-4 py-6 text-foreground">
      <nav className="mx-auto mb-6 flex max-w-3xl items-center justify-between text-sm">
        <a href="/learn" className="font-medium">Learn</a>
        <span className="flex gap-4">
          <a href="/studio/" className="text-muted-foreground hover:text-foreground">Your drafts</a>
          <a href="/courses/" className="text-muted-foreground hover:text-foreground">Your courses</a>
        </span>
      </nav>
      <main>{open ? view === 'preview' ? <Preview course={open} /> : <Editor key={open.id} start={open} /> : <Drafts />}</main>
    </div>
  )
}

const go = (hash: string) => (location.hash = hash)

function Drafts() {
  const [list, setList] = useState<StudioCourse[]>(studioCourses)
  const [problem, setProblem] = useState('')
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    document.title = 'Studio · Learn'
  }, [])
  const create = (draft: Course) => {
    const id = crypto.randomUUID()
    if (!putStudioCourse(id, draft)) return setProblem('This browser would not keep the course. Its storage may be full or blocked.')
    go(id)
  }
  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold">Make a course from Learn's topics</h1>
      <p className="text-muted-foreground">Put topics in your order, add your notes and questions, and share it as a link. Nothing leaves this browser until you share it.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => create(newDraft())}><FilePlus2 aria-hidden="true" /> New course</Button>
        <Button variant="outline" onClick={() => file.current?.click()}><Upload aria-hidden="true" /> Import course.json</Button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            const read = readCourseFile(await f.text())
            if (read.ok) return create(read.course)
            if (read.reason === 'invalid') setProblem(`That course has problems: ${read.problems.map((p) => `${p.at} ${p.problem}`).join('; ')}.`)
            else setProblem(read.reason === 'too-big' ? 'That file is too big to be a course.' : "That file isn't a course.json.")
          }}
        />
      </div>
      {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{problem}</p>}
      {list.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {list.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <a href={`#${c.id}`} className="font-medium hover:underline">{c.draft.title || 'Untitled course'}</a>
              <span className="flex items-center gap-3 text-sm text-muted-foreground">
                {c.draft.items.length} {c.draft.items.length === 1 ? 'item' : 'items'}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${c.draft.title || 'Untitled course'}`}
                  onClick={() => {
                    if (!confirm(`Delete "${c.draft.title || 'Untitled course'}" from this browser? Links you shared keep working.`)) return
                    removeStudioCourse(c.id)
                    setList(studioCourses())
                  }}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">Drafts are kept in this browser only. Export a course to keep a copy.</p>
    </section>
  )
}

function Editor({ start }: { start: StudioCourse }) {
  const [draft, setDraft] = useState(start.draft)
  const [saved, setSaved] = useState(true)
  const change = (next: Course) => {
    setDraft(next)
    setSaved(putStudioCourse(start.id, next))
  }
  useEffect(() => {
    document.title = `${draft.title || 'Untitled course'} · Studio · Learn`
  }, [draft.title])
  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div className="grid gap-3">
        <div>
          <label className={label} htmlFor="course-title">Title</label>
          <input id="course-title" className={field} value={draft.title} maxLength={COURSE_LIMITS.title} placeholder="Week 3: how a request reaches a server" onChange={(e) => change({ ...draft, title: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="course-by">Your name, as learners will see it (optional)</label>
            <input id="course-by" className={field} value={draft.by ?? ''} maxLength={COURSE_LIMITS.by} onChange={(e) => change({ ...draft, by: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="course-summary">Summary (optional)</label>
            <input id="course-summary" className={field} value={draft.summary ?? ''} maxLength={COURSE_LIMITS.summary} onChange={(e) => change({ ...draft, summary: e.target.value })} />
          </div>
        </div>
      </div>

      <ol className="space-y-3">
        {draft.items.map((item, i) => (
          <ItemEditor
            key={i}
            item={item}
            index={i}
            count={draft.items.length}
            onChange={(next) => change(setItem(draft, i, next))}
            onMove={(by) => change(moveItem(draft, i, by))}
            onRemove={() => change(removeItem(draft, i))}
          />
        ))}
      </ol>

      {draft.items.length < COURSE_LIMITS.items ? (
        <div className="space-y-2 rounded-lg border border-dashed border-border p-4">
          <TopicPicker onPick={(topicId) => change(addTopic(draft, topicId))} />
          <Button variant="outline" size="sm" onClick={() => change(addNote(draft))}><StickyNote aria-hidden="true" /> Add a note</Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">A course holds at most {COURSE_LIMITS.items} topics and notes.</p>
      )}

      <Share id={start.id} draft={draft} />
      {!saved && <p role="alert" className="text-sm text-red-700 dark:text-red-400">This browser would not keep your last change. Export the course to keep a copy.</p>}
    </section>
  )
}

function TopicPicker({ onPick }: { onPick: (topicId: string) => void }) {
  const [q, setQ] = useState('')
  const found = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    return lessons.filter((l) => words.every((w) => `${l.meta.title} ${l.meta.id}`.toLowerCase().includes(w))).slice(0, 8)
  }, [q])
  return (
    <div>
      <label className={label} htmlFor="topic-search">Add a Learn topic</label>
      <input id="topic-search" type="search" className={field} value={q} placeholder="DNS, caching, load balancer…" onChange={(e) => setQ(e.target.value)} />
      {found.length > 0 && (
        <ul className="mt-2 divide-y divide-border rounded-md border border-border">
          {found.map((l) => (
            <li key={l.meta.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => {
                  onPick(l.meta.id)
                  setQ('')
                }}
              >
                {l.meta.title} <Plus className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && found.length === 0 && <p className="mt-2 text-sm text-muted-foreground">No topic matches "{q.trim()}".</p>}
    </div>
  )
}

function ItemEditor({ item, index, count, onChange, onMove, onRemove }: { item: CourseItem; index: number; count: number; onChange: (item: CourseItem) => void; onMove: (by: -1 | 1) => void; onRemove: () => void }) {
  const title = item.kind === 'topic' ? getLesson(item.topicId)?.meta.title ?? `${item.topicId} (this topic has moved)` : 'Note'
  return (
    <li className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium">{index + 1}. {title}</h2>
        <span className="flex gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Remove ${title}`} onClick={onRemove}><Trash2 aria-hidden="true" /></Button>
        </span>
      </div>
      {item.kind === 'topic' ? <TopicFields item={item} index={index} onChange={onChange} /> : <NoteFields item={item} index={index} onChange={onChange} />}
    </li>
  )
}

function TopicFields({ item, index, onChange }: { item: TopicItem; index: number; onChange: (item: TopicItem) => void }) {
  const questions = item.questions ?? []
  const setQuestions = (qs: CourseQuestion[]) => onChange({ ...item, questions: qs.length ? qs : undefined })
  return (
    <>
      <fieldset className="m-0 border-0 p-0">
        <legend className={label}>Steps to take (none picked: the whole topic)</legend>
        <div className="flex flex-wrap gap-3 text-sm">
          {COURSE_STEPS.map((step) => (
            <label key={step} className="flex items-center gap-1.5">
              <input type="checkbox" checked={item.steps?.includes(step) ?? false} onChange={() => onChange({ ...item, steps: toggleStep(item.steps, step, COURSE_STEPS) })} />
              {PATH[step].label}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className={label} htmlFor={`note-${index}`}>Your note (optional; **bold**, *italic*, lists, `code` and https links)</label>
        <textarea id={`note-${index}`} className={field} rows={3} maxLength={COURSE_LIMITS.note} value={item.note ?? ''} onChange={(e) => onChange({ ...item, note: e.target.value })} />
      </div>
      {questions.map((q, j) => (
        <QuestionEditor key={j} question={q} id={`q-${index}-${j}`} onChange={(next) => setQuestions(questions.map((x, k) => (k === j ? next : x)))} onRemove={() => setQuestions(questions.filter((_, k) => k !== j))} />
      ))}
      {questions.length < COURSE_LIMITS.questions && (
        <Button variant="outline" size="sm" onClick={() => setQuestions([...questions, newQuestion()])}><Plus aria-hidden="true" /> Add a question</Button>
      )}
    </>
  )
}

function NoteFields({ item, index, onChange }: { item: NoteItem; index: number; onChange: (item: NoteItem) => void }) {
  return (
    <>
      <div>
        <label className={label} htmlFor={`note-title-${index}`}>Heading</label>
        <input id={`note-title-${index}`} className={field} maxLength={COURSE_LIMITS.title} value={item.title} onChange={(e) => onChange({ ...item, title: e.target.value })} />
      </div>
      <div>
        <label className={label} htmlFor={`note-${index}`}>Note (**bold**, *italic*, lists, `code` and https links)</label>
        <textarea id={`note-${index}`} className={field} rows={4} maxLength={COURSE_LIMITS.note} value={item.note} onChange={(e) => onChange({ ...item, note: e.target.value })} />
      </div>
    </>
  )
}

function QuestionEditor({ question, id, onChange, onRemove }: { question: CourseQuestion; id: string; onChange: (q: CourseQuestion) => void; onRemove: () => void }) {
  const setOption = (k: number, text: string) => onChange({ ...question, options: question.options.map((o, i) => (i === k ? text : o)) })
  const dropOption = (k: number) =>
    onChange({ ...question, options: question.options.filter((_, i) => i !== k), answer: question.answer === k ? 0 : question.answer > k ? question.answer - 1 : question.answer })
  return (
    <fieldset className="m-0 space-y-2 rounded-md border border-solid border-border p-3">
      <div className="flex items-center justify-between">
        <legend className="text-xs text-muted-foreground">Your question</legend>
        <Button variant="ghost" size="icon-xs" aria-label="Remove this question" onClick={onRemove}><Trash2 aria-hidden="true" /></Button>
      </div>
      <input aria-label="Question" className={field} maxLength={COURSE_LIMITS.question} value={question.q} placeholder="A record has a TTL of 1 hour. When do all users see the change?" onChange={(e) => onChange({ ...question, q: e.target.value })} />
      {question.options.map((o, k) => (
        <div key={k} className="flex items-center gap-2">
          <input type="radio" name={id} aria-label={`Option ${k + 1} is the right answer`} checked={question.answer === k} onChange={() => onChange({ ...question, answer: k })} />
          <input aria-label={`Option ${k + 1}`} className={field} maxLength={COURSE_LIMITS.option} value={o} onChange={(e) => setOption(k, e.target.value)} />
          {question.options.length > COURSE_LIMITS.options.min && (
            <Button variant="ghost" size="icon-xs" aria-label={`Remove option ${k + 1}`} onClick={() => dropOption(k)}><Trash2 aria-hidden="true" /></Button>
          )}
        </div>
      ))}
      {question.options.length < COURSE_LIMITS.options.max && (
        <Button variant="ghost" size="xs" onClick={() => onChange({ ...question, options: [...question.options, ''] })}><Plus aria-hidden="true" /> Add an option</Button>
      )}
      <input aria-label="A hint after a wrong answer (optional)" className={field} maxLength={COURSE_LIMITS.hint} value={question.hint ?? ''} placeholder="A hint after a wrong answer (optional)" onChange={(e) => onChange({ ...question, hint: e.target.value })} />
      <input aria-label="Why the answer is right (optional)" className={field} maxLength={COURSE_LIMITS.explain} value={question.explain ?? ''} placeholder="Why the answer is right (optional)" onChange={(e) => onChange({ ...question, explain: e.target.value })} />
      <p className="text-xs text-muted-foreground">Pick the right answer with the round button beside it.</p>
    </fieldset>
  )
}

/** The checks, the link's size, and Copy link, Preview and Export. */
function Share({ id, draft }: { id: string; draft: Course }) {
  const check = useMemo(() => validateCourse(draft), [draft])
  const [link, setLink] = useState<CourseLinkWrite | undefined>()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let live = true
    setCopied(false)
    if (check.ok) void encodeCourseLink(check.course).then((l) => live && setLink(l))
    else setLink(undefined)
    return () => {
      live = false
    }
  }, [check])
  const url = link?.ok ? `${location.origin}/courses/#${link.fragment}` : undefined
  return (
    <section aria-label="Share" className="space-y-3 rounded-lg border border-border p-4">
      {!check.ok ? (
        <div>
          <p className="text-sm font-medium">Before you can share it</p>
          <ul className="list-disc pl-6 text-sm text-muted-foreground">{check.problems.map((p, i) => <li key={i}>{describe(p.at, p.problem, draft)}</li>)}</ul>
        </div>
      ) : link && !link.ok ? (
        <p className="text-sm text-red-700 dark:text-red-400">This course is too long for a link ({Math.round(link.size / 1024)} KB of {COURSE_LINK_MAX / 1024} KB). Shorten some notes, or Export it as a file.</p>
      ) : link?.ok ? (
        <p className="text-sm text-muted-foreground">
          Link size: {(link.size / 1024).toFixed(1)} KB of {COURSE_LINK_MAX / 1024} KB.
          {link.size > COURSE_LINK_WARN ? ' Long links may be cut short in text messages and some forms: send it by email or chat, or share the file.' : ''}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!url}
          onClick={async () => {
            if (!url) return
            await navigator.clipboard.writeText(url).then(() => setCopied(true), () => prompt('Copy this link:', url))
          }}
        >
          <Copy aria-hidden="true" /> {copied ? 'Link copied' : 'Copy link'}
        </Button>
        <Button variant="outline" disabled={!check.ok} onClick={() => go(`${id}/preview`)}><Eye aria-hidden="true" /> Preview</Button>
        <Button
          variant="outline"
          disabled={!check.ok}
          onClick={() => {
            if (!check.ok) return
            const a = document.createElement('a')
            a.href = URL.createObjectURL(new Blob([courseFile(check.course)], { type: 'application/json' }))
            a.download = 'course.json'
            a.click()
            URL.revokeObjectURL(a.href)
          }}
        >
          <Download aria-hidden="true" /> Export
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">The course travels inside the link, so anyone with it can open the course. A changed course needs a new link.</p>
    </section>
  )
}

/** A problem from validateCourse, in the editor's words. */
export function describe(at: string, problem: string, draft: Course): string {
  const m = /^items\.(\d+)(?:\.questions\.(\d+))?(?:\.(.+))?$/.exec(at)
  if (!m) return `${at === 'items' ? 'The course' : at === 'title' ? 'The title' : at === 'by' ? 'Your name' : at === 'summary' ? 'The summary' : at} ${problem === 'must hold at least one topic or note' ? 'needs at least one topic or note' : problem}.`
  const n = Number(m[1])
  const item = draft.items[n]
  const name = item?.kind === 'topic' ? getLesson(item.topicId)?.meta.title ?? item.topicId : item?.title || 'the note'
  const where = m[2] !== undefined ? `question ${Number(m[2]) + 1} of ${n + 1}. ${name}` : `${n + 1}. ${name}`
  const what = (m[3] ?? '').replace(/^q$/, 'the question').replace(/^options\.(\d+)$/, (_, k: string) => `option ${Number(k) + 1}`).replace(/^options$/, 'the options').replace(/^answer$/, 'the right answer').replace(/^note$/, 'the note').replace(/^title$/, 'the heading')
  return `In ${where}: ${what ? `${what} ` : ''}${problem}.`
}

function Preview({ course }: { course: StudioCourse }) {
  const check = validateCourse(course.draft)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  useEffect(() => {
    document.title = `Preview: ${course.draft.title || 'Untitled course'} · Studio · Learn`
  }, [course.draft.title])
  const back = <Button variant="outline" size="sm" onClick={() => go(course.id)}><ArrowLeft aria-hidden="true" /> Back to editing</Button>
  if (!check.ok) return <div className="mx-auto max-w-3xl space-y-3"><p>This course has problems to fix before it can be previewed.</p>{back}</div>
  return <CourseView course={check.course} lessonOf={getLesson} progress={extensions().progress.load()} answers={answers} onAnswer={(key, option) => setAnswers({ ...answers, [key]: option })} actions={back} />
}
