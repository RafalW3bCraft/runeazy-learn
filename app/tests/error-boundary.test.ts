import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary, ScreenError, ScreenGuard, backToTopics } from '../src/ui/ErrorBoundary'
import { address, addressesSeen, reset, store, writes } from './support/app'

/**
 * A mistake in one screen does not blank the page. These tests run without a browser: they take the boundary
 * through what React does with it (the error, a new place, a click) and draw its message as HTML. That it really
 * catches a failing screen is checked in the built app.
 */
const SCREEN = createElement('p', null, 'the screen')
const props = (place: string, more: Partial<{ onHome: () => void; onReload: () => void }> = {}) => ({ place, onHome: vi.fn(), onReload: vi.fn(), children: SCREEN, ...more })

/** A boundary whose screen has just failed, as React leaves it. */
function failed(place: string, more: Partial<{ onHome: () => void; onReload: () => void }> = {}) {
  const boundary = new ErrorBoundary(props(place, more))
  Object.assign(boundary.state, ErrorBoundary.getDerivedStateFromError())
  // What React would do with a change of state: apply it.
  boundary.setState = ((part: { failed: boolean }) => void Object.assign(boundary.state, part)) as typeof boundary.setState
  return boundary
}
const html = (node: ReactNode) => renderToStaticMarkup(node as ReactElement)

/** Every button in a tree of elements, with its words, its classes and what a click does. */
function buttons(node: ReactNode): { text: string; className: string; onClick: () => void }[] {
  if (Array.isArray(node)) return node.flatMap(buttons)
  if (!isValidElement<{ children?: ReactNode; className?: string; onClick?: () => void }>(node)) return []
  if (node.type === 'button') return [{ text: String(node.props.children), className: node.props.className ?? '', onClick: node.props.onClick! }]
  return buttons(node.props.children)
}

beforeEach(reset)
afterEach(() => vi.restoreAllMocks())

describe('a screen that fails', () => {
  it('is drawn as it is while nothing is wrong', () => {
    expect(html(createElement(ErrorBoundary, props('/learn/topic/caching/try')))).toBe('<p>the screen</p>')
  })

  it('is replaced by a plain message, with the way back to the topics and a reload', () => {
    const shown = html(failed('/learn/topic/caching/try').render())
    expect(shown).toContain('role="alert"')
    expect(shown).toContain('This screen hit a problem')
    expect(shown).not.toContain('the screen')
    const onHome = vi.fn()
    const onReload = vi.fn()
    const [home, again, ...more] = buttons(ScreenError({ onHome, onReload }))
    expect(more).toEqual([])
    // The app's own buttons: the main one, and the plain one beside it.
    expect(home).toMatchObject({ text: 'Back to topics', className: 'btn is-l is-next' })
    expect(again).toMatchObject({ text: 'Reload', className: 'btn is-l' })
    home.onClick()
    again.onClick()
    expect(onHome).toHaveBeenCalledOnce()
    expect(onReload).toHaveBeenCalledOnce()
  })

  it('puts the error in the console', () => {
    const console = vi.spyOn(globalThis.console, 'error').mockImplementation(() => {})
    const error = new Error('a part of the screen broke')
    failed('/learn/topic/caching/try').componentDidCatch(error, { componentStack: '\n    in Broken' })
    expect(console).toHaveBeenCalledOnce()
    expect(console.mock.calls[0]).toContain(error)
  })

  it('is drawn again after "Back to topics", even when the topics were what failed', () => {
    const onHome = vi.fn()
    const boundary = failed('/learn', { onHome })
    const message = boundary.render() as ReactElement<{ onHome: () => void }>
    message.props.onHome()
    expect(onHome).toHaveBeenCalledOnce()
    expect(boundary.state.failed).toBe(false)
    expect(html(boundary.render())).toBe('<p>the screen</p>')
  })

  it('is drawn again when the visitor goes to another place, and not while they stay', () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true })
    expect(ErrorBoundary.getDerivedStateFromProps(props('/learn/topic/dns/quiz'), { failed: true, place: '/learn/topic/caching/try' })).toEqual({ failed: false, place: '/learn/topic/dns/quiz' })
    expect(ErrorBoundary.getDerivedStateFromProps(props('/learn/topic/caching/try'), { failed: true, place: '/learn/topic/caching/try' })).toBeNull()
  })

  it('stays a message through an address replacement, and is drawn again at the visitor\'s next move', () => {
    const app = () => store.getState()
    app().navigate({ lessonId: 'caching', path: 'learn' })
    const failedAt = { failed: true, place: address(), quiet: app().quiet }
    app().navigate({ lessonId: 'caching', path: 'real' }, { replace: true })
    expect(address()).not.toBe(failedAt.place)
    const after = ErrorBoundary.getDerivedStateFromProps({ ...props(address()), quiet: app().quiet }, failedAt)
    expect({ ...failedAt, ...after }).toMatchObject({ failed: true, place: address() })
    // A quiet write that keeps the address is only counted.
    const counted = ErrorBoundary.getDerivedStateFromProps({ ...props(address()), quiet: app().quiet + 1 }, { ...failedAt, ...after })
    expect(counted).toEqual({ quiet: app().quiet + 1 })
    // The visitor opens Ideas: the screen is tried again.
    const still = { ...failedAt, ...after }
    app().goPath('learn')
    expect(ErrorBoundary.getDerivedStateFromProps({ ...props(address()), quiet: app().quiet }, still)).toMatchObject({ failed: false, place: address() })
  })
})

describe('the guard as the app uses it', () => {
  it('draws the app under it', () => {
    expect(html(createElement(ScreenGuard, null, createElement('main', null, 'the app')))).toBe('<main>the app</main>')
  })

  it('"Back to topics" is one move to the topics, from a topic, another section or the landing page', () => {
    store.getState().navigate({ lessonId: 'caching', path: 'try' })
    expect(addressesSeen(() => expect(writes(backToTopics)).toBe(1))).toEqual(['/learn'])
    expect(store.getState()).toMatchObject({ home: true, realm: 'design', landing: false })
    store.getState().navigate({ realm: 'real' })
    backToTopics()
    expect(address()).toBe('/learn')
    store.getState().setLanding(true)
    backToTopics()
    expect(store.getState()).toMatchObject({ home: true, realm: 'design', landing: false })
  })
})
