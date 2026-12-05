declare module 'virtual:lesson-catalogue' {
  import type { Lesson } from '@runeazy/learn-engine/types'
  import type { ExplainSpec } from './explain/spec'
  import type { HookSpec } from './explain/hook'
  export const catalogue: Lesson[]
  /** Each topic's hook question, for lists and maps; the pictures are in the asset at `hooksUrl`. */
  export const hookQuestions: Record<string, string>
  export const urls: Record<string, string>
  export const searchUrl: string
  export const hooksUrl: string
  export function readData(url: string): Promise<{ lesson: Lesson; explain: ExplainSpec[] } | Lesson[] | Record<string, HookSpec>>
}
