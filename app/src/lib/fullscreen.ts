/**
 * Asks the browser to show `el` full screen. When it cannot (no Fullscreen API, as on iPhone Safari) or will not
 * (the request is refused), `refused` is called, so that nothing is left saying the stage is full screen.
 */
export function askFullScreen(el: { requestFullscreen?: () => Promise<void> }, refused: () => void) {
  if (typeof el.requestFullscreen !== 'function') {
    refused()
    return
  }
  let asked: Promise<void> | undefined
  try {
    asked = el.requestFullscreen()
  } catch {
    refused()
    return
  }
  // Older browsers return nothing; then the fullscreenchange event is the only answer.
  asked?.catch(() => refused())
}
