import { useEffect, useState } from 'react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { SUBJECTS } from '../lib/explore'
import { loadSoftware, softwareNow } from '../lib/softwareLoad'
import { pathNow, screenNow, useAppStore } from '../store/useAppStore'
import { useHomeView } from './explore/homeView'

const SITE = 'RunEazy'
const PLACE = { tools: ['Tools', 'use'], internals: ['Internals', 'inside'], cloud: ['Build a cloud', 'cloud'] } as const

/**
 * The page's title, as a shared link and the browser tab show it (2026-11-18): "PostgreSQL · Tools · RunEazy",
 * "Caching · RunEazy". Every page has its own address; this gives it its own name.
 */
export function usePageTitle() {
  const name = useAppStore(screenNow)
  const lessonId = useAppStore((s) => s.lessonId)
  const realm = useAppStore((s) => s.realm)
  const path = useAppStore((s) => (s.home ? undefined : pathNow(s)))
  const view = useHomeView((s) => s.view)
  // A software page's name comes with the software data, loaded on demand (lib/softwareLoad.ts): its title follows.
  const [software, setSoftware] = useState(softwareNow)
  const wantsSoftware = name === 'home' && view.view === 'software' && !software
  useEffect(() => {
    if (wantsSoftware) loadSoftware().then((m) => setSoftware(() => m))
  }, [wantsSoftware])
  useEffect(() => {
    const t = (...parts: (string | undefined)[]) => [...parts.filter(Boolean), SITE].join(' · ')
    let title = `${SITE}: computer science, visually`
    if (name === 'landing') title = `${SITE}: computer science, visually`
    else if (name === 'canvas') title = t('Design canvas')
    else if (name === 'home' && realm === 'real') title = t('Real systems')
    else if (name === 'home') {
      if (view.view === 'software') {
        const [label] = PLACE[view.place]
        const sw = software?.softwarePage(view.item)
        title = t(sw?.name ?? (view.item === 'how-a-cloud-is-built' ? 'How a cloud is built' : undefined), label)
      } else if (view.view === 'cases') title = t('Real cases')
      else if (view.view === 'explore') title = t('Explore: behind the screen')
      else if (view.view === 'topics') title = t(view.subject ? SUBJECTS.find((s) => s.id === view.subject)?.name : undefined, 'Learn')
    } else {
      const lesson = getLesson(lessonId)
      const real = path === 'real' && lesson?.real ? `${lesson.real.company}: ${lesson.real.system}` : undefined
      title = t(real ?? lesson?.meta.title)
    }
    document.title = title
  }, [name, lessonId, realm, path, view, software])
}
