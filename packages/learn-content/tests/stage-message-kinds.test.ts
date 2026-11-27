import { describe, expect, it } from 'vitest'
import type { MessageKind, WalkPacket, Walkthrough } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { learnWalks } from '@runeazy/learn-content/lessons/ideas'
import { KIND_NAME, OVERRIDES, kindWithRule, messageKey, messageKind, type MessageAt } from '@runeazy/learn-engine/lib/messageKinds'

const KINDS: MessageKind[] = ['request', 'answer', 'slow', 'background', 'failed']

/** Every message of every topic: its ideas (learn.json), its examples (walkthroughs.json) and its real system's walk. */
function everyMessage(): { at: MessageAt; packet: WalkPacket; where: string }[] {
  const all: { at: MessageAt; packet: WalkPacket; where: string }[] = []
  for (const lesson of lessons) {
    const walks: [string, Walkthrough][] = [
      ...(lesson.learn?.length ? learnWalks(lesson).map((w): [string, Walkthrough] => ['learn.json', w]) : []),
      ...lesson.walkthroughs.map((w): [string, Walkthrough] => ['walkthroughs.json', w]),
      ...(lesson.real?.walk ? [['realworld.json', lesson.real.walk] as [string, Walkthrough]] : []),
    ]
    for (const [file, walk] of walks)
      walk.steps.forEach((step, s) =>
        (step.packets ?? []).forEach((packet, m) => {
          const at = { topic: lesson.meta.id, walk: walk.id, step: s, message: m }
          all.push({ at, packet, where: `${lesson.meta.id} ${file} ${walk.id} step ${s + 1} message ${m + 1} "${packet.label}"` })
        }),
      )
  }
  return all
}

describe('the message kind table', () => {
  const messages = everyMessage()

  it('reads thousands of messages from every topic', () => {
    expect(messages.length).toBeGreaterThan(5000)
    expect(new Set(messages.map((m) => m.at.topic)).size).toBe(lessons.length)
  })

  it('gives every message of every topic one of the five kinds', () => {
    for (const { at, packet, where } of messages) expect(KINDS, where).toContain(messageKind(packet, at))
  })

  it('draws a miss and (nil) as the slow path: never a green answer, never red', () => {
    for (const { at, packet, where } of messages) {
      const kind = messageKind(packet, at)
      if (/^\s*\(nil\)/i.test(packet.label) && packet.kind !== 'request') expect(kind, where).toBe('slow')
      if (packet.kind === 'response' && /\bmiss\b/i.test(packet.label) && !packet.drop) expect(kind, where).toBe('slow')
      // "3 × OK, 2 × (nil)" is a majority won: an answer that mentions a nil is still an answer.
      if (/^\s*\(nil\)|^[^,]*\bmiss\b/i.test(packet.label) && packet.kind !== 'error' && !packet.drop && !packet.as) expect(kind === 'answer', where).toBe(false)
    }
  })

  it('draws every retry as the slow path and every refused message as failed', () => {
    for (const { at, packet, where } of messages) {
      if (packet.as) continue
      if (packet.drop) expect(messageKind(packet, at), where).toBe('failed')
      else if (packet.kind === 'retry') expect(messageKind(packet, at), where).toBe('slow')
    }
  })

  it('keeps the plain kinds where nothing says otherwise', () => {
    const plain = messages.filter(({ at, packet }) => kindWithRule(packet, at).rule === 'kind')
    expect(plain.length).toBeGreaterThan(5000)
    for (const { at, packet, where } of plain) {
      const want = { request: 'request', response: 'answer', internal: 'background', error: 'failed', retry: 'slow' }[packet.kind]
      expect(messageKind(packet, at), where).toBe(want)
    }
  })

  it('names in OVERRIDES only messages that exist, and each changes what the rule says', () => {
    const byKey = new Map(messages.map((m) => [messageKey(m.at), m]))
    for (const [key, kind] of Object.entries(OVERRIDES)) {
      const found = byKey.get(key)
      expect(found, `${key} is a message of some topic`).toBeDefined()
      const { at, packet } = found!
      expect(messageKind(packet, at)).toBe(kind)
      expect(messageKind(packet), `${key}: without the entry the rule says something else`).not.toBe(kind)
    }
  })

  it('names Caching as DESIGN.md 5 does', () => {
    const caching = messages.filter((m) => m.at.topic === 'caching')
    const label = (l: string) => caching.filter((m) => m.packet.label === l).map((m) => messageKind(m.packet, m.at))
    expect(new Set(label('(nil)'))).toEqual(new Set(['slow']))
    expect(new Set(label('1 row, 47 ms'))).toEqual(new Set(['answer']))
    expect(new Set(label('GET /products/42'))).toEqual(new Set(['request']))
    // Facebook's walk says a miss in words: the table says it for it.
    const miss = caching.filter((m) => m.at.walk === 'real' && /a miss/.test(m.packet.info))
    expect(miss.length).toBeGreaterThan(0)
    for (const m of miss) expect(messageKind(m.packet, m.at), m.where).toBe('slow')
  })

  it('lets a message say its own kind', () => {
    expect(messageKind({ kind: 'response', label: '200 OK', as: 'background' })).toBe('background')
    expect(messageKind({ kind: 'error', label: '(nil)', as: 'failed' })).toBe('failed')
    expect(messageKind({ kind: 'response', label: '200 OK · MISS' })).toBe('slow')
    expect(messageKind({ kind: 'error', label: '500 · MISS' })).toBe('failed')
    expect(messageKind({ kind: 'request', label: 'GET', drop: true })).toBe('failed')
  })

  it('has a name for every kind', () => {
    for (const k of KINDS) expect(KIND_NAME[k]).toMatch(/^[A-Z][a-z ]+$/)
  })
})
