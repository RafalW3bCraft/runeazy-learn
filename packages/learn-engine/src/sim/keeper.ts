/**
 * Keeps the live system of the topic on screen while the visitor is on another step of the same topic.
 *
 * The 3D <Simulation> is only mounted in Play and Check. Without this, leaving them for the idea, the examples,
 * the real system or Inside threw the simulation away, and with it its counters and what its caches held. Now
 * the simulation is parked instead: nothing steps it, so it is paused exactly where it was, and the next
 * <Simulation> of the same topic and scene picks it up again. Another topic, or a reset or mission started
 * while it was parked, starts afresh.
 *
 * Plain module with no worker in it (the simulation is made by the caller), so it is tested in Node.
 */

/** What the keeper needs of a running simulation. */
export interface Disposable {
  dispose(): void
}

/** A simulation in use or parked, with what it belongs to. */
export interface Kept<C extends Disposable> {
  lessonId: string
  scene: object
  client: C
  /** The store's simEpoch when it was parked: a different one now means it has been reset since. */
  epoch: number
  /** False while parked: what the simulation reports then is not shown. */
  live: boolean
}

let parked: Kept<Disposable> | null = null

/**
 * The simulation for this topic and scene: the parked one if it is theirs, or a new one from `make`. A parked
 * simulation of anything else is disposed. `stale` is true when the store was reset (Reset, a mission, another
 * topic) since it was parked, so the caller must reset it.
 */
export function takeSim<C extends Disposable>(lessonId: string, scene: object, epoch: number, make: (live: () => boolean) => C): { kept: Kept<C>; stale: boolean } {
  const was = parked as Kept<C> | null
  parked = null
  if (was && was.lessonId === lessonId && was.scene === scene) {
    was.live = true
    return { kept: was, stale: was.epoch !== epoch }
  }
  was?.client.dispose()
  const kept: Kept<C> = { lessonId, scene, client: undefined as unknown as C, epoch, live: true }
  kept.client = make(() => kept.live)
  return { kept, stale: false }
}

/** Puts a simulation aside, paused, for the next <Simulation> of the same topic. One is kept at most. */
export function parkSim(kept: Kept<Disposable>, epoch: number) {
  if (parked && parked !== kept) parked.client.dispose()
  kept.live = false
  kept.epoch = epoch
  parked = kept
}

/** Disposes the parked simulation unless it belongs to this topic. Called when the topic on screen changes. */
export function dropSimUnless(lessonId: string | null) {
  if (!parked || lessonId === null || parked.lessonId === lessonId) return
  parked.client.dispose()
  parked = null
}

/** The parked simulation, if any (for tests). */
export function parkedSim(): Kept<Disposable> | null {
  return parked
}
