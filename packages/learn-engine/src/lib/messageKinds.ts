import type { MessageKind, WalkPacket } from '../types'
import { KIND_OF } from './walkthrough'

/**
 * The message kind table (DESIGN.md 5, "The message code", and 12.4): which of the five kinds every message a lesson
 * sends is drawn as. One rule covers almost every message; the few it would name wrongly are written out below by
 * topic, walk, step and message. tests/stage-message-kinds.test.ts checks every message of every topic against it.
 *
 * The rule, in order:
 * 1. a message's own `as` wins;
 * 2. then an entry of OVERRIDES;
 * 3. a message that never arrives (`drop`) is Failed;
 * 4. a retry is the Slow path;
 * 5. a miss is the Slow path, never an Answer and never red: `(nil)`, a `MISS` in an answer, a fallback;
 * 6. otherwise the walkthrough kind: request Request, response Answer, internal Background work, error Failed.
 */

/** Where a message is: its topic (meta.id), its walk (the idea's id, the example's id, or the real system's walk id), its step and its place in the step (from 0). */
export interface MessageAt {
  topic: string
  walk: string
  step: number
  message: number
}

/** The key of a message in OVERRIDES. */
export const messageKey = (at: MessageAt) => `${at.topic}/${at.walk}/${at.step}/${at.message}`

/**
 * Messages the rule would name wrongly, each written out. Today: Facebook's memcache walk says a miss in words
 * ("k is not cached"), so the rule cannot see it.
 */
export const OVERRIDES: Readonly<Record<string, MessageKind>> = {
  'caching/real/1/2': 'slow',
  'caching/real/6/1': 'slow',
}

/** A label that says nothing came back: Redis's `(nil)`. */
const NIL = /^\s*\(nil\)/i
/** A CDN's cache status in an answer: `200 OK · MISS`. */
const MISS = /\bmiss\b/i
/** A fallback to something slower. */
const FALLBACK = /\bfall ?backs?\b|\bfalls back\b/i

/** Why a message is the kind it is: the step of the rule that decided it. */
export type KindRule = 'as' | 'override' | 'drop' | 'retry' | 'nil' | 'miss' | 'fallback' | 'kind'

/** The kind a message is drawn as, and the step of the rule that decided it. */
export function kindWithRule(packet: Pick<WalkPacket, 'kind' | 'drop' | 'as' | 'label'>, at?: MessageAt): { kind: MessageKind; rule: KindRule } {
  if (packet.as) return { kind: packet.as, rule: 'as' }
  const listed = at ? OVERRIDES[messageKey(at)] : undefined
  if (listed) return { kind: listed, rule: 'override' }
  if (packet.drop) return { kind: 'failed', rule: 'drop' }
  if (packet.kind === 'retry') return { kind: 'slow', rule: 'retry' }
  const label = packet.label ?? ''
  if (NIL.test(label) && packet.kind !== 'request') return { kind: 'slow', rule: 'nil' }
  if (packet.kind === 'response' && MISS.test(label)) return { kind: 'slow', rule: 'miss' }
  if ((packet.kind === 'response' || packet.kind === 'internal') && FALLBACK.test(label)) return { kind: 'slow', rule: 'fallback' }
  return { kind: KIND_OF[packet.kind], rule: 'kind' }
}

/** The kind a message is drawn as (DESIGN.md 5). */
export const messageKind = (packet: Pick<WalkPacket, 'kind' | 'drop' | 'as' | 'label'>, at?: MessageAt): MessageKind => kindWithRule(packet, at).kind

/** The name of each kind, as the narration card and the key say it when a topic gives it no name of its own. */
export const KIND_NAME: Record<MessageKind, string> = {
  request: 'Request',
  answer: 'Answer',
  slow: 'Slow path',
  background: 'Background work',
  failed: 'Failed',
}
