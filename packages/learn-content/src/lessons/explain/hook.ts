import { lessonHookQuestions, loadLessonHooks } from '..'
import type { DiagramSpec } from './spec'

/*
 * A topic's hook (packages/learn-content/src/lessons/<NN-topic>/hook.json): the puzzle on its home page that makes a learner want to start.
 * A question, and a short picture that plays it out on a loop, drawn with the explainer kinds (spec.ts):
 *
 *   {
 *     "question": "Why is the second visit 50 times faster?",     at most 72 characters, ends with "?"
 *     "idea": "hook",
 *     "kind": "bars", "title": "...", "setup": { ... },              as in explain.json
 *     "steps": [ { "say": "...", ... } ]                             3 to 5 steps, `say` at most 140 characters
 *   }
 *
 * The steps show the problem, then the surprise; the answer itself is what the topic teaches, so the last step
 * points at it without giving all of it away.
 */

export type HookSpec = DiagramSpec & { question: string }

export const HOOK_LIMITS = { question: 72, say: 140, minSteps: 3, maxSteps: 5 } as const

/** Each topic's hook question, in the catalogue: lists and maps show it before any picture has loaded. */
export const HOOK_QUESTIONS: Record<string, string> = lessonHookQuestions

/*
 * The pictures are their own asset, downloaded the first time a page draws one: a topic opened from a link never
 * needs them. A tiny store lets the app's components re-render when they arrive (useSyncExternalStore).
 */
let pictures: Record<string, HookSpec> | null = null
const listeners = new Set<() => void>()

/** Every topic's hook, downloading them once; later calls share the download. */
export async function loadHooks(): Promise<Record<string, HookSpec>> {
  const hooks = await loadLessonHooks()
  if (!pictures) {
    pictures = hooks
    for (const listener of listeners) listener()
  }
  return hooks
}
/** The hooks, if they have arrived. */
export const hooksSnapshot = (): Record<string, HookSpec> | null => pictures
export function subscribeHooks(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
