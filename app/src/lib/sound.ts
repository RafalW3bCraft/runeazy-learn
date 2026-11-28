/**
 * The app's few sounds, made on the spot with the browser's own tone generator: no files to load. Each is a
 * couple of short soft notes. Nothing plays until the learner has clicked something (browsers insist), and
 * nothing plays at all when sound is switched off.
 */
export type Sound = 'points' | 'badge' | 'level' | 'right' | 'wrong' | 'tick'

/** Notes as [frequency in Hz, start in seconds, length in seconds]. */
const TUNES: Record<Sound, [number, number, number][]> = {
  points: [[660, 0, 0.09], [880, 0.08, 0.14]],
  badge: [[523, 0, 0.1], [659, 0.1, 0.1], [784, 0.2, 0.1], [1047, 0.3, 0.26]],
  level: [[392, 0, 0.12], [523, 0.12, 0.12], [659, 0.24, 0.12], [784, 0.36, 0.12], [1047, 0.48, 0.34]],
  right: [[784, 0, 0.08], [1047, 0.07, 0.16]],
  wrong: [[220, 0, 0.16], [196, 0.12, 0.2]],
  tick: [[1200, 0, 0.03]],
}

let context: AudioContext | undefined
let enabled = true

export const setSoundOn = (on: boolean) => {
  enabled = on
}

export function play(sound: Sound) {
  if (!enabled || typeof window === 'undefined') return
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    context ??= new Ctx()
    if (context.state === 'suspended') void context.resume()
    const now = context.currentTime
    for (const [hz, at, length] of TUNES[sound]) {
      const tone = context.createOscillator()
      const volume = context.createGain()
      tone.type = sound === 'wrong' ? 'triangle' : 'sine'
      tone.frequency.value = hz
      // A quick rise and a soft fall, so a note never clicks.
      volume.gain.setValueAtTime(0, now + at)
      volume.gain.linearRampToValueAtTime(0.07, now + at + 0.012)
      volume.gain.exponentialRampToValueAtTime(0.0001, now + at + length)
      tone.connect(volume).connect(context.destination)
      tone.start(now + at)
      tone.stop(now + at + length + 0.02)
    }
  } catch {
    /* no sound on this device: the app works the same without it */
  }
}
