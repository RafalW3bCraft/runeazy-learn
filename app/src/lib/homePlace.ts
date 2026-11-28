import { create } from 'zustand'

/**
 * Which part of home is open: Learn (the ideas, or one idea's map), Tools, Internals or Build a cloud (software, or one
 * product), the real cases, or Explore (Behind the screen). The bar and the home page share it, and the address
 * follows it: lib/route.ts writes it as a path (`/learn/system-design`, `/tools/postgresql`) and lib/address.ts keeps
 * the address bar in step.
 */
export type HomeView = { view: 'explore' | 'shelf' | 'cases' } | { view: 'topics'; subject?: string } | { view: 'software'; place: Place; item?: string }

/** Three separate places for software, one audience each: Tools (developers), Internals (engineers), Build a cloud (cloud builders). */
export type Place = 'tools' | 'internals' | 'cloud'

export const useHomeView = create<{ view: HomeView; set: (v: HomeView) => void }>((set) => ({
  view: { view: 'topics' },
  set: (v) => set({ view: v }),
}))
