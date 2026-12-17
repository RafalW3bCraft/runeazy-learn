import { useEffect, useState } from 'react'
import { BookmarkPlus, Check, Trash2 } from 'lucide-react'
import { decodeCourseLink, type CourseLinkRead } from '@runeazy/learn-content/course/link'
import { getLesson } from '@runeazy/learn-content/lessons'
import { Button } from '@/components/ui/button'
import { STUDIO_OPEN, STUDIO_PATH } from '../../lib/coursesPath'
import { answerQuestion, courseAnswers, forgetCourse, saveCourse, savedCourses, type CourseAnswers, type SavedCourse } from '../../lib/courses'
import { extensions } from '../../slots/extensions'
import { CourseView } from './CourseView'

/** /courses/: the course in the link's fragment, or the learner's saved courses when there is none. */
export default function CoursePage() {
  const [hash, setHash] = useState(() => location.hash)
  const [read, setRead] = useState<CourseLinkRead | undefined>()
  useEffect(() => {
    const onHash = () => setHash(location.hash)
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => {
    let live = true
    setRead(undefined)
    if (hash.length > 1) void decodeCourseLink(hash).then((r) => live && setRead(r))
    return () => {
      live = false
    }
  }, [hash])

  return (
    <div className="min-h-dvh bg-background px-4 py-6 text-foreground">
      <nav className="mx-auto mb-6 flex max-w-3xl items-center justify-between text-sm">
        <a href="/learn" className="font-medium">Learn</a>
        <span className="flex gap-4">
          <a href="/courses/" className="text-muted-foreground hover:text-foreground">Your courses</a>
          {STUDIO_OPEN && <a href={STUDIO_PATH} className="text-muted-foreground hover:text-foreground">Make a course</a>}
        </span>
      </nav>
      <main>{hash.length <= 1 ? <Saved /> : !read ? <p className="mx-auto max-w-3xl text-muted-foreground">Opening the course…</p> : read.ok ? <Opened read={read} fragment={hash.slice(1)} /> : <Broken />}</main>
    </div>
  )
}

function Opened({ read, fragment }: { read: Extract<CourseLinkRead, { ok: true }>; fragment: string }) {
  const [answers, setAnswers] = useState<CourseAnswers>(() => courseAnswers(read.id))
  const [saved, setSaved] = useState(() => savedCourses().some((c) => c.id === read.id))
  useEffect(() => {
    document.title = `${read.course.title} · Learn`
  }, [read.course.title])
  return (
    <CourseView
      course={read.course}
      lessonOf={getLesson}
      progress={extensions().progress.load()}
      answers={answers}
      onAnswer={(key, option) => setAnswers(answerQuestion(read.id, key, option))}
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            saveCourse({ id: read.id, title: read.course.title, fragment })
            setSaved(true)
          }}
        >
          {saved ? <Check aria-hidden="true" /> : <BookmarkPlus aria-hidden="true" />}
          {saved ? 'Saved on this device' : 'Save to your courses'}
        </Button>
      }
    />
  )
}

function Broken() {
  useEffect(() => {
    document.title = 'Course link broken · Learn'
  }, [])
  return (
    <section className="mx-auto max-w-3xl space-y-2">
      <h1 className="text-2xl font-semibold">This course link is broken</h1>
      <p className="text-muted-foreground">It may have been cut short when it was copied. Ask whoever sent it for the link again.</p>
    </section>
  )
}

function Saved() {
  const [list, setList] = useState<SavedCourse[]>(savedCourses)
  useEffect(() => {
    document.title = 'Your courses · Learn'
  }, [])
  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold">Your courses</h1>
      {list.length === 0 ? (
        <p className="text-muted-foreground">
          When a teacher sends you a course link, open it and save it here.{STUDIO_OPEN && <> To make your own, open <a className="underline" href={STUDIO_PATH}>the studio</a>.</>}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {list.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <a href={`/courses/#${c.fragment}`} className="font-medium hover:underline">{c.title}</a>
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${c.title}`} onClick={() => setList(forgetCourse(c.id))}>
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">Saved on this device only.</p>
    </section>
  )
}
