/**
 * The splash in index.html: long enough to be seen and read, then a short fade into the page.
 *
 * On the first page of a visit (per tab) the splash stays until SPLASH_MIN_MS after the page began loading, so a fast
 * load does not flash it for a frame; a slow load is not held any longer. Later loads in the same tab (a reload, a link
 * opened again) skip the hold and the fade, so the brand is shown once, not on every page.
 */
export const SPLASH_MIN_MS = 500
export const SPLASH_FADE_MS = 200
const SEEN = 'runeazy-splash-seen'

/** How long to hold the splash: what is left of the minimum, nothing once shown in this tab. */
export function splashHoldMs(sinceLoadMs: number, seen: boolean) {
  return seen ? 0 : Math.max(0, SPLASH_MIN_MS - sinceLoadMs)
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/** Holds the splash for what is left of its minimum, then fades it; resolves when the page may draw. */
export async function finishSplash() {
  const splash = document.querySelector<HTMLElement>('#root > .boot')
  if (!splash) return
  let seen = false
  try {
    seen = sessionStorage.getItem(SEEN) === '1'
    sessionStorage.setItem(SEEN, '1')
  } catch {
    // Storage blocked: show the splash its full time, as on a first visit.
  }
  if (seen) return
  await wait(splashHoldMs(performance.now(), seen))
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  splash.classList.add('boot-out')
  await wait(SPLASH_FADE_MS)
}
