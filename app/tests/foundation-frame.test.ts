import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { kindOfColour } from '@runeazy/learn-engine/stage/KeyItem'
import { BottomGo, TitleBlock } from '../src/ui/frame/TitleBlock'
import { stepLabel } from '../src/ui/lane/StepTab'
import { SCREENS } from '../src/ui/screens'
import type { NextSpec } from '../src/ui/screens/types'

/** The frame's pure parts and its contract: every screen in the registry, the title block, the lane's words. */
describe('the frame', () => {
  it('has a screen module for every screen screenNow names, but the landing page', () => {
    expect(Object.keys(SCREENS).sort()).toEqual(['canvas', 'examples', 'home', 'idea', 'inside', 'quiz', 'real', 'try'])
    for (const [name, s] of Object.entries(SCREENS)) {
      expect(['live', 'narrated', 'plain'], name).toContain(s.kind)
      expect(typeof s.Margin, name).toBe('function')
      expect(typeof s.useNext, name).toBe('function')
      if (name !== 'canvas' && name !== 'home') expect(s.Caption, name).toBeDefined()
    }
  })

  it('says a step\'s progress in words, never as a position', () => {
    expect(stepLabel('try', { count: 5, done: 1 }, true)).toBe('Try it: 1 of 5 done, part of the core')
    expect(stepLabel('learn', { count: 6, done: 6 }, true)).toBe('Idea: done, part of the core')
    expect(stepLabel('real', { count: 1, done: 0 }, false)).toBe('Real system: not started')
    expect(stepLabel('inside', { count: 5, done: 0 }, false)).toBe('Inside: 0 of 5 done')
  })

  it('reads the old legend colours as the five message kinds', () => {
    expect(kindOfColour('#ffc53d')).toBe('request')
    expect(kindOfColour('#34d399')).toBe('answer')
    expect(kindOfColour('#fb923c')).toBe('slow')
    expect(kindOfColour('#60a5fa')).toBe('background')
    expect(kindOfColour('#ef4444')).toBe('failed')
    expect(kindOfColour('#22a06b')).toBe('answer')
    expect(kindOfColour('#f97316')).toBe('slow')
    expect(kindOfColour('#3b82f6')).toBe('background')
    expect(kindOfColour('#dc2626')).toBe('failed')
    expect(kindOfColour('#9ca3af')).toBe('request')
  })

  it('draws the lesson position and a single Next action', () => {
    const spec: NextSpec = {
      position: ['Caching', 'Try it', 'Experiment 2 of 5', 'Watch'],
      back: { label: 'Back', onClick: () => {} },
      next: { small: 'Why opens in 6 s', large: 'What happened, and the reason', onClick: () => {} },
      then: { lead: 'Experiment 3 of 5:', rest: 'Turn off Cache enabled.' },
    }
    const html = renderToStaticMarkup(createElement(TitleBlock, { useNext: () => spec }))
    expect(html).toContain('class="tblock lesson-nav"')
    expect(html).not.toContain('Caching')
    expect(html).toContain('<span class="pos-topic">Try it</span><i>·</i><span class="pos-mid">Experiment 2 of 5</span><i>·</i><b>Watch</b>')
    expect(html).not.toContain('is-back')
    expect(html).toContain('<small>Next</small><span class="t">What happened, and the reason</span>')
    expect(html).toContain('<span>Then</span><span class="tt"><b>Experiment 3 of 5:</b> Turn off Cache enabled.</span>')
    const waiting = renderToStaticMarkup(createElement(TitleBlock, { useNext: () => ({ ...spec, next: { small: 'Next: Do', large: 'Pick a guess first', waiting: true } }) }))
    expect(waiting).toContain('is-next is-wait')
    expect(waiting).toContain('aria-disabled="true"')
  })

  it('shows caption progress only once and keeps message progress in the footer', () => {
    const positionInCaption = ['Idea 2 of 7', 'Scene 1 of 2']
    const spec: NextSpec = {
      position: ['CAP Theorem', ...positionInCaption, 'Message 1 of 4'],
      positionInCaption,
      next: { small: 'Next', large: 'Message 2 of 4', onClick: () => {} },
    }
    for (const Footer of [TitleBlock, BottomGo]) {
      const props = { useNext: () => spec, lesson: true }
      const captioned = renderToStaticMarkup(createElement(Footer, { ...props, captionVisible: true }))
      expect(captioned).not.toContain('Idea 2 of 7')
      expect(captioned).not.toContain('Scene 1 of 2')
      expect(captioned).toContain('<b>Message 1 of 4</b>')
      expect(captioned).toContain('Message 2 of 4')
      const withoutCaption = renderToStaticMarkup(createElement(Footer, props))
      expect(withoutCaption).toContain('Idea 2 of 7')
      expect(withoutCaption).toContain('Scene 1 of 2')
    }
  })
})
