import { create } from 'zustand'
import type { NodeType } from '@runeazy/learn-engine/types'
import { getLesson } from '@runeazy/learn-content/lessons'
import { addPart, addStarter, designFromQuery, designFromScene, emptyDesign, linked, movePart, readDesign, removePart, renamePart, saveDesign, savedDesign, toggleLink, type Design, type DesignFrom, type Starter } from '../../lib/design'
import { pathNow, useAppStore } from '../../store/useAppStore'

/** What a picture of the design is drawn from: the 3D as it is on screen, and where each name stands on it. */
export interface Picture {
  canvas: HTMLCanvasElement
  /** Positions in the canvas's own pixels. */
  names: { text: string; x: number; y: number }[]
}

/** What the 3D scene lends the rest of the canvas: a picture of itself, and the floor under a point of the window. */
export const sceneBridge: {
  picture: (() => Picture | undefined) | null
  floorAt: ((clientX: number, clientY: number) => [x: number, z: number] | null) | null
} = { picture: null, floorAt: null }

/** The kind of part being dragged from the strip, in the drag's own data. */
export const PART_DRAG = 'application/x-design-part'

/** How many steps Undo keeps. */
const KEEP = 60

interface CanvasState {
  /** False until the canvas is first opened: the design is chosen then (firstDesign), not when the app loads. */
  ready: boolean
  design: Design
  selected: string | null
  /** The Link tool: the next part clicked is linked to the selected one. */
  linking: boolean
  past: Design[]
  future: Design[]
  /** A short line after an action ("Picture saved"), for a moment. */
  note: string
  /** The field a run of keystrokes is in, and when the last one was: one run is one step for Undo. */
  typing: { field: string; at: number }

  /** The canvas is on screen: choose the design it opens on, the first time. */
  open: () => void
  change: (to: Design | ((d: Design) => Design), typing?: string) => void
  undo: () => void
  redo: () => void
  select: (id: string | null) => void
  setLinking: (on: boolean) => void
  /** A click on a part: select it, or link it to the selected one with the Link tool (or Shift held). */
  pick: (id: string, shift?: boolean) => void
  add: (type: NodeType, place?: [x: number, z: number]) => void
  /** An empty canvas started from a ready-made design: one step for Undo. */
  start: (starter: Starter) => void
  move: (id: string, x: number, z: number) => void
  rename: (id: string, name: string) => void
  remove: () => void
  startNew: () => void
  say: (text: string) => void
}

/** The topic under the canvas (the one open when it was opened), and the step it was on. */
function topicUnder(): DesignFrom | undefined {
  const s = useAppStore.getState()
  const lesson = getLesson(s.lessonId)
  if (!lesson) return undefined
  const step = pathNow(s)
  return { lessonId: lesson.meta.id, step: step === 'try' && s.experiment.sandbox ? 'sandbox' : step }
}

/**
 * The design the canvas opens on: one a link carries (then the link is taken off the address, so a reload does not
 * open it again over later changes), else the one kept in this browser, else one started from the topic under the
 * canvas (Caching when there is none), so the floor is never blank on a first visit.
 */
export function firstDesign(): Design {
  if (typeof location !== 'undefined') {
    const linkedDesign = designFromQuery(location.search)
    if (linkedDesign) {
      try {
        history.replaceState(history.state, '', location.pathname + location.hash)
      } catch {
        // An address that cannot be rewritten: the design still opens.
      }
      saveDesign(linkedDesign)
      return linkedDesign
    }
  }
  const saved = savedDesign()
  if (saved) return saved
  const from = topicUnder() ?? { lessonId: 'caching', step: 'sandbox' }
  const lesson = getLesson(from.lessonId)
  return lesson ? designFromScene(lesson.meta.title, lesson.scene, from) : emptyDesign()
}

let timer: ReturnType<typeof setTimeout> | undefined

/**
 * The design canvas's own state: the design, the selection, the Link tool, Undo and Redo. View state of the canvas
 * screen only (its toolbar, stage, margin and strip all read it); every change of the design is kept in this browser.
 */
export const useCanvas = create<CanvasState>((set, get) => {
  const keep = (design: Design, extra: Partial<CanvasState> = {}) => {
    saveDesign(design)
    set({ design, ...extra })
  }
  return {
    ready: false,
    design: emptyDesign(),
    selected: null,
    linking: false,
    past: [],
    future: [],
    note: '',
    typing: { field: '', at: 0 },

    open: () => {
      if (!get().ready) set({ ready: true, design: firstDesign() })
    },
    change: (to, typing = '') => {
      const { design: before, past, typing: run } = get()
      const after = typeof to === 'function' ? to(before) : to
      if (after === before) return
      const now = Date.now()
      const fresh = !typing || typing !== run.field || now - run.at > 1500
      keep(after, { past: fresh ? [...past.slice(-(KEEP - 1)), before] : past, future: [], typing: { field: typing, at: now } })
    },
    undo: () => {
      const { past, future, design, selected } = get()
      const before = past.at(-1)
      if (!before) return
      keep(before, { past: past.slice(0, -1), future: [design, ...future].slice(0, KEEP), selected: selected && before.parts.some((p) => p.id === selected) ? selected : null, typing: { field: '', at: 0 } })
    },
    redo: () => {
      const { past, future, design, selected } = get()
      const after = future[0]
      if (!after) return
      keep(after, { past: [...past, design].slice(-KEEP), future: future.slice(1), selected: selected && after.parts.some((p) => p.id === selected) ? selected : null, typing: { field: '', at: 0 } })
    },
    select: (id) => set(id ? { selected: id } : { selected: null }),
    setLinking: (on) => set({ linking: on }),
    pick: (id, shift) => {
      const { selected, linking, change } = get()
      if (selected && selected !== id && (linking || shift)) {
        const was = linked(get().design, selected, id)
        change((d) => toggleLink(d, selected, id))
        get().say(was ? 'Link taken away' : 'Linked')
        set({ selected: id })
        return
      }
      set({ selected: id })
    },
    add: (type, place) => {
      const after = addPart(get().design, type, undefined, place)
      get().change(after)
      set({ selected: after.parts[after.parts.length - 1].id })
    },
    start: (starter) => {
      get().change((d) => addStarter(d, starter))
      set({ selected: null, linking: false })
      get().say(`${starter.name} added. Drag parts to move them, or add more from the strip.`)
    },
    move: (id, x, z) => get().change((d) => movePart(d, id, x, z)),
    rename: (id, name) => get().change((d) => renamePart(d, id, name)),
    remove: () => {
      const id = get().selected
      if (!id) return
      get().change((d) => removePart(d, id))
      set({ selected: null })
      get().say('Removed. Undo brings it back.')
    },
    startNew: () => {
      get().change({ ...emptyDesign(), needs: { ...get().design.needs } })
      set({ selected: null, linking: false })
      get().say('A new, empty design. Undo brings the last one back.')
    },
    say: (text) => {
      set({ note: text })
      clearTimeout(timer)
      timer = setTimeout(() => set((s) => (s.note === text ? { note: '' } : s)), 2600)
    },
  }
})

/** Opens a design read from a file: one step for Undo. */
export function openDesign(raw: unknown): boolean {
  const opened = readDesign(raw)
  if (!opened) return false
  useCanvas.getState().change(opened)
  useCanvas.setState({ selected: null, linking: false })
  return true
}
