import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { beatOf, messageWords, sentences, speakable } from '../src/lib/teacher'
import { WALK_START } from '@runeazy/learn-engine/lib/walkthrough'

describe('Teacher tour words', () => {
  it('reads markdown without its marks, arrows as "to"', () => {
    expect(speakable('The **load balancer** at `203.0.113.10` → server')).toBe('The load balancer at 203.0.113.10 to server')
    expect(speakable('Before\n```\nconfig\n```\nafter')).toBe('Before after')
  })

  it('reads a numbered list as plain sentences, and leaves out instructions for the screen', () => {
    const text = speakable('Press **Step** to send each message.\n\n1. The request arrives.\n2. NGINX picks a server.')
    expect(sentences(text)).toEqual(['The request arrives.', 'NGINX picks a server.'])
  })

  it('cuts text into sentences without breaking addresses', () => {
    expect(sentences('One address: 203.0.113.10. Then three servers. Done!')).toEqual(['One address: 203.0.113.10.', 'Then three servers.', 'Done!'])
  })

  it('says a message as a numbered sentence', () => {
    expect(messageWords({ path: ['client', 'lb'], label: 'GET /', kind: 'request', info: 'Customer → load balancer: GET /products' }, 1)).toBe(
      'Message 1. Customer to load balancer: GET /products.',
    )
  })
})

describe('Teacher tour beats', () => {
  const w = getLesson('load-balancer')!.walkthroughs[0]

  it('starts with the overview, the whole system in view', () => {
    const b = beatOf(w, WALK_START)!
    expect(b.about).toBe('Overview')
    expect(b.parts).toEqual([])
    expect(b.text).toContain('Round robin')
  })

  it('visits the parts a step brings in, then follows each message along its path', () => {
    const intro = beatOf(w, { ...WALK_START, overview: false, step: 0 })!
    expect(intro.about).toBe('Step 1')
    expect(intro.parts).toEqual(w.steps[0].show)
    const s = w.steps.findIndex((st) => st.packets?.length)
    const msg = beatOf(w, { ...WALK_START, overview: false, step: s, sent: 0, moving: true })!
    expect(msg.about).toBe('Message 1')
    expect(msg.parts).toEqual(w.steps[s].packets![0].path)
  })

  it('ends with a recap', () => {
    const last = w.steps.length - 1
    const b = beatOf(w, { ...WALK_START, overview: false, step: last, sent: w.steps[last].packets?.length ?? 0 })!
    expect(b.about).toBe('Recap')
  })
})
