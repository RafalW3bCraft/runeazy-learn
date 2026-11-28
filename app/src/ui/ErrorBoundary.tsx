import { Component, type ErrorInfo, type ReactNode } from 'react'
import { addressOf } from '../lib/route'
import { useAppStore } from '../store/useAppStore'

interface Props {
  /** Where the visitor is: the address. When the visitor changes it, what failed is drawn again. */
  place: string
  /**
   * The store's `quiet` count: it goes up with a move the visitor did not make (what plays moving on by itself).
   * Such a move changes the address too, but does not draw what failed again, or it would fail over and over.
   */
  quiet?: number
  /** "Back to topics". */
  onHome: () => void
  /** "Reload". */
  onReload: () => void
  children: ReactNode
}

interface State {
  failed: boolean
  /** The place the visitor was at when this was last drawn, and the `quiet` count then. */
  place: string
  quiet?: number
}

/**
 * A mistake in one screen does not blank the page. When something under this fails while it is drawn, a plain
 * message takes its place, with the way back to the topics and a reload, and the error goes to the console.
 * Going to another place (Back, a link, the way back to the topics) draws what failed again.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, place: this.props.place, quiet: this.props.quiet }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    // (A quiet write that left the address as it was is only counted, so the visitor's next move is still theirs.)
    if (props.place === state.place) return props.quiet === state.quiet ? null : { quiet: props.quiet }
    // A quiet move only follows the new address; a move of the visitor's tries the screen again.
    return props.quiet !== state.quiet ? { place: props.place, quiet: props.quiet } : { failed: false, place: props.place }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('A screen failed and was replaced by a message:', error, info.componentStack ?? '')
  }

  /** Back to the topics, and try drawing again (the home page may be the place that failed). */
  home = () => {
    this.props.onHome()
    this.setState({ failed: false })
  }

  render() {
    return this.state.failed ? <ScreenError onHome={this.home} onReload={this.props.onReload} /> : this.props.children
  }
}

/** What stands in for a screen that failed: what happened, in plain words, and the two ways on. */
export function ScreenError({ onHome, onReload }: { onHome: () => void; onReload: () => void }) {
  return (
    <div className="br-scrim">
      <div className="br" role="alert">
        <div className="br-h">
          <b>This screen hit a problem</b>
        </div>
        <p className="br-q">Something on it went wrong and it stopped. Your progress is kept. Go back to the topics, or reload the page.</p>
        <div className="br-go">
          <button type="button" className="btn is-l is-next" onClick={onHome}>
            Back to topics
          </button>
          <button type="button" className="btn is-l" onClick={onReload}>
            Reload
          </button>
        </div>
      </div>
    </div>
  )
}

/** "Back to topics": one move to the home page, showing the topics. */
export const backToTopics = () => useAppStore.getState().navigate({})
const reload = () => location.reload()

/** The error boundary as the app uses it: the place is the address, and the way back leads to the topics. */
export function ScreenGuard({ children }: { children: ReactNode }) {
  const place = useAppStore(addressOf)
  const quiet = useAppStore((s) => s.quiet)
  return (
    <ErrorBoundary place={place} quiet={quiet} onHome={backToTopics} onReload={reload}>
      {children}
    </ErrorBoundary>
  )
}
