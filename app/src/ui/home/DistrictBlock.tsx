import type { CourseTopic } from '../../lib/course'
import { coreCells, practiseWords, rowState } from '../../lib/home'
import type { Progress } from '../../lib/progress'
import { understand, understandHref } from './doors'
import { TopicRow } from './TopicRow'

export interface RowMarks {
  progress: Progress
  road: string[]
  here?: string
  start?: string
}

/** A topic's row in the contents, its state worked out from the progress. */
export function CourseRow({ t, marks, rowKey }: { t: CourseTopic; marks: RowMarks; rowKey?: string }) {
  const p = marks.progress[t.id]
  const prac = practiseWords(t.lesson)
  return (
    <TopicRow
      id={t.id}
      rowKey={rowKey}
      number={t.number}
      name={t.title}
      state={rowState(t.lesson, p)}
      cells={coreCells(t.lesson, p)}
      onRoad={marks.road.includes(t.id)}
      here={marks.here === t.id}
      start={marks.start === t.id}
      href={understandHref(t.id)}
      onOpen={(e) => understand(t.id, e)}
      openLabel={`Understand ${t.title}`}
      practiseLabel={`Practise ${t.title}: ${prac}`}
    />
  )
}

/** One part of a system on the contents page: its name, what happens there, its count, and its topics in order. */
export function DistrictBlock({ name, about, items, marks }: { name: string; about: string; items: CourseTopic[]; marks: RowMarks }) {
  return (
    <section className="c-d" aria-label={name}>
      <div className="c-dh">
        <b>{name}</b>
        <span>{about}</span>
        <i>{items.length}</i>
      </div>
      <div className="c-rows">
        {items.map((t) => (
          <CourseRow key={t.id} t={t} marks={marks} />
        ))}
      </div>
    </section>
  )
}
