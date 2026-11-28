import { cameraBridge } from '@runeazy/learn-engine/cameraBridge'
import { getLesson } from '@runeazy/learn-content/lessons'
import { insideNow, moveAfter, useAppStore } from '../store/useAppStore'

/** How long the camera closes in on a part before its inside opens. */
const DIVE_MS = 460
let diving = false

/**
 * Zoom from the topic's stage into one of its parts: the camera closes in on the part, the stage fades, and the
 * part's inside opens (its first view, or the view the learner was last on when no part is named). The dive is
 * one move, so going deeper feels like going nearer, not like changing page.
 */
export function diveInside(part?: string, code = false) {
  const store = useAppStore.getState
  const lesson = getLesson(store().lessonId)
  const views = lesson?.inside ?? []
  if (!lesson || !views.length || diving) return
  const view = part ? Math.max(0, views.findIndex((v) => v.part === part)) : insideNow(store()).view
  const open = () => {
    diving = false
    // The learner went somewhere else while the camera was closing in: the dive is dropped.
    if (store().lessonId !== lesson.meta.id || store().home) return
    // One move: the Inside step, the view of this part from its first step, and the code drawer as asked.
    store().navigate({ lessonId: lesson.meta.id, path: 'inside', ...(part ? { example: views[view].id, step: 1 } : {}) }, { code })
  }
  // The part to close in on, if it is on the stage right now (it is not while a real company's system is shown).
  const node = store().step === 'real' ? undefined : lesson.scene.nodes.find((n) => n.id === views[view].part)
  const scene = document.querySelector('.stage-view > .scene')
  if (!node || !scene || store().step === 'inside') return open()
  diving = true
  cameraBridge.focusOn([node])
  scene.classList.add('is-diving')
  // Going somewhere else while the camera closes in drops the dive, and the stage comes back as it was.
  moveAfter(DIVE_MS, open, () => {
    diving = false
    scene.classList.remove('is-diving')
    cameraBridge.fit()
  })
}
