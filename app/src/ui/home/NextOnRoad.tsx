import { BookOpen, FlaskConical } from 'lucide-react'
import { COURSE, type CourseTopic } from '../../lib/course'
import { andList, canExplain, practiseWords, understandWords } from '../../lib/home'
import { outline } from '../../lib/outline'
import { practise, practiseHref, understand, understandHref } from './doors'

/**
 * Next in the course (01), or Start here (01 first): the topic's number, part and name, what you will be able
 * to explain (its idea names), and its two doors as cards with their counts.
 */
export function NextOnRoad({ topic, first }: { topic: CourseTopic; first?: boolean }) {
  const lesson = topic.lesson
  const can = canExplain(lesson, first ? 3 : Infinity)
  const core = outline(lesson).core.minutes
  return (
    <section className="nxt" aria-label={first ? 'Start here' : 'Next in the course'}>
      <div className="y-h">
        {first ? 'Start here' : 'Next in the course'}
        <span>
          {topic.number} of {COURSE.length} · {topic.module}
        </span>
      </div>
      <p className="nxt-t">{topic.title}</p>
      {can.names.length > 0 && (
        <p className="can">
          You will be able to explain {first ? `${can.names.join(', ')}${can.more ? ' and more' : ''}: ${understandWords(lesson).split(',')[0]}, about ${core} minutes for the core.` : `${andList(can.names)}.`}
        </p>
      )}
      <div className="doors">
        <a className="btn" href={understandHref(topic.id)} onClick={(e) => understand(topic.id, e)} aria-label={`Understand ${topic.title}: ${understandWords(lesson)}`}>
          <span>
            <b>Understand</b>
            <small>{understandWords(lesson)}</small>
          </span>
          <BookOpen className="ic is-s" aria-hidden />
        </a>
        <a className="btn" href={practiseHref(topic.id)} onClick={(e) => practise(topic.id, e)} aria-label={`Practise ${topic.title}: ${practiseWords(lesson)}`}>
          <span>
            <b>Practise</b>
            <small>{practiseWords(lesson)}</small>
          </span>
          <FlaskConical className="ic is-s" aria-hidden />
        </a>
      </div>
    </section>
  )
}
