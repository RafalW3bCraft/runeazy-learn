import { create } from 'zustand'
import type { Params } from '@runeazy/learn-engine/types'
import type { RunLine } from '../../lib/runlog'

/**
 * What the Try it screen remembers for itself, beside the app's store (FRAME.md 4: view-only state of a package's own):
 * the experiment kept on screen after it ticked itself (so its Why can be read), the results the learner opened,
 * the moments "Do it again for me" set an experiment up, the guesses kept for the run log, and whether the strip
 * shows the terminal.
 */
export interface PractiseState {
  /** The experiment the margin keeps showing after it was done (its Why), until Next moves on. */
  latch: { lesson: string; index: number } | null
  /** `lesson:index` of experiments whose results were opened. */
  early: string[]
  /** "Do it again for me": when, on the live system's clock, and what the controls were before. */
  setups: Record<string, { t: number; from: Params }>
  /** Notes for the run log: a guess kept. */
  notes: (RunLine & { lesson: string })[]
  /** The strip shows the terminal instead of the control cards. */
  terminal: boolean
  setLatch: (latch: PractiseState['latch']) => void
  askWhy: (key: string) => void
  noteSetup: (key: string, t: number, from: Params) => void
  note: (lesson: string, t: number, text: string) => void
  setTerminal: (on: boolean) => void
}

export const usePractise = create<PractiseState>()((set) => ({
  latch: null,
  early: [],
  setups: {},
  notes: [],
  terminal: false,
  setLatch: (latch) => set((s) => (s.latch?.lesson === latch?.lesson && s.latch?.index === latch?.index ? s : { latch })),
  askWhy: (key) => set((s) => (s.early.includes(key) ? s : { early: [...s.early, key] })),
  noteSetup: (key, t, from) => set((s) => ({ setups: { ...s.setups, [key]: { t, from } } })),
  note: (lesson, t, text) => set((s) => ({ notes: [...s.notes, { lesson, t, text }].slice(-20) })),
  setTerminal: (terminal) => set({ terminal }),
}))
