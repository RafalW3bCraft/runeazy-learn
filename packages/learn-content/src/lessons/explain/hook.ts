import { lessonHooks } from '..'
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

/** Hooks are small catalogue previews; the full lesson is loaded separately. */
export const HOOKS: Record<string, HookSpec> = lessonHooks
