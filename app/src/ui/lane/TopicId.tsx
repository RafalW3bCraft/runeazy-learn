import { courseTopic } from '../../lib/course'
import { activityRoute } from '../../lib/next'
import { formatRoute } from '../../lib/route'

/**
 * The topic name links to its list of ideas.
 */
export function TopicId({ id }: { id: string }) {
  const topic = courseTopic(id)
  if (!topic) return null
  return (
    <div className="topic-id">
      <a className="topic-home" href={formatRoute(activityRoute(id, 'learn'))} title={`${topic.title}: Ideas`}>
        <b>{topic.title}</b>
      </a>
    </div>
  )
}
