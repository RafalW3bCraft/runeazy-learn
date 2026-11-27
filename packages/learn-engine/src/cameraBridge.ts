import type { SceneNode } from './types'

/** Lets buttons outside the canvas zoom the view and re-frame it. Set while a stage is mounted. */
export const cameraBridge: {
  zoomBy: (factor: number) => void
  /** Frame the parts the current step is about. */
  fit: () => void
  /** Frame everything on stage. */
  fitAll: () => void
  /** Frame the given parts (a part the learner clicked, with room around it). */
  focusOn: (nodes: SceneNode[]) => void
  /** Stop any glide in progress: the learner has taken hold of the view. */
  stop: () => void
  /** Where the current zoom is written as a percentage, if anything on the page shows it. */
  readout: HTMLElement | null
} = { zoomBy: () => {}, fit: () => {}, fitAll: () => {}, focusOn: () => {}, stop: () => {}, readout: null }
