/**
 * The software pages' data (lib/software: every product with its levels, and the tables of contents), loaded when a
 * Tools, Internals or Build a cloud page first needs it rather than with the app. It is the largest piece of data the
 * Learn page does not use, and loading it at start held the Learn page back by most of a second on a cold visit.
 */
export type SoftwareModule = typeof import('./software')

let loaded: SoftwareModule | undefined
let loading: Promise<SoftwareModule> | undefined

/** The data once loaded, else undefined. */
export const softwareNow = () => loaded

/** Loads the data (once); resolves with it. */
export function loadSoftware() {
  loading ??= import('./software').then((m) => (loaded = m))
  return loading
}
