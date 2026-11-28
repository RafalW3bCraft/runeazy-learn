import type { MouseEvent } from 'react'
import { activityRoute, openActivity, openTopic } from '../../lib/next'
import { formatRoute } from '../../lib/route'

/**
 * The two doors of every topic (DESIGN.md 9): the reading link opens Idea, the flask opens Practise (its Try it step). A real system opens its topic's Real system step. Each is a
 * link with the real address, so it can be opened in a new tab, and a click is one move of the store.
 */
const plainClick = (e: MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)

export const understandHref = (id: string) => formatRoute(activityRoute(id, 'learn'))
export const practiseHref = (id: string) => formatRoute(activityRoute(id, 'try'))
export const realHref = (id: string) => formatRoute(activityRoute(id, 'real'))

export function understand(id: string, e?: MouseEvent) {
  if (e && !plainClick(e)) return
  e?.preventDefault()
  openTopic(id)
}

export function practise(id: string, e?: MouseEvent) {
  if (e && !plainClick(e)) return
  e?.preventDefault()
  openActivity(id, 'try')
}

export function realStep(id: string, e?: MouseEvent) {
  if (e && !plainClick(e)) return
  e?.preventDefault()
  openActivity(id, 'real')
}
