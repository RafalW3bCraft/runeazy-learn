import { create } from 'zustand'

/**
 * "Guess the next line before each step" (04): view-only state of the Inside step. When it is on, the code asks which
 * line runs next before the learner moves on; a pick is kept per view and step, and said right or not once made.
 */
interface GuessState {
  on: boolean
  /** `${view}:${step}` to the line picked at that step, for the step after it. */
  picks: Record<string, number>
  setOn: (on: boolean) => void
  pick: (key: string, line: number) => void
}

const KEY = 'inside-guess'
const saved = () => {
  try {
    return globalThis.localStorage?.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export const useGuess = create<GuessState>((set) => ({
  on: saved(),
  picks: {},
  setOn: (on) => {
    try {
      globalThis.localStorage?.setItem(KEY, on ? '1' : '0')
    } catch {
      // The choice is only for this visit then.
    }
    set({ on })
  },
  pick: (key, line) => set((s) => ({ picks: { ...s.picks, [key]: line } })),
}))
