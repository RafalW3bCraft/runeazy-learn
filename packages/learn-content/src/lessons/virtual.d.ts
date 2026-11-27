declare module 'virtual:lesson-catalogue' {
  import type { Lesson } from '@runeazy/learn-engine/types'
  import type { ExplainSpec } from './explain/spec'
  import type { HookSpec } from './explain/hook'
  export const catalogue: Lesson[]
  export const hooks: Record<string, HookSpec>
  export const urls: Record<string, string>
  export const searchUrl: string
  export function readData(url: string): Promise<{ lesson: Lesson; explain: ExplainSpec[] } | Lesson[]>
}
