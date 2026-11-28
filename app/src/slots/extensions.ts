// What a build can add to Learn, as slots the app defines. The app runs with `noExtensions`: progress kept in this
// browser and no voice. A build that adds more provides its own at start, before the app's store is created (its entry
// imports it before bootstrap.tsx).
import { loadProgress, saveProgress, type Progress } from '../lib/progress'

/** Where a learner's progress is kept. */
export interface ProgressStore {
  /** What is saved, read once when the app starts. */
  load(): Progress
  /** Keeps it, after every change. */
  save(progress: Progress): void
}

/** A voice the learner can pick. */
export interface VoiceOption {
  id: string
  name: string
  gender: 'female' | 'male'
}

/** How the teacher says its captions aloud. Without one, the teacher shows them for as long as they take to read. */
export interface TeacherVoice {
  voices: readonly VoiceOption[]
  defaultVoice: string
  /** Something can speak in this browser. */
  available(): boolean
  /** Called from a press, before speaking: browsers start audio only after one. */
  unlock(): void
  /**
   * Says one sentence: resolves once it was said, rejects when it couldn't be (the teacher then shows it for its reading
   * time). After `stop`, an earlier promise never settles.
   */
  say(sentence: string, voice: string, speed: number): Promise<void>
  /** Stops what is being said. */
  stop(): void
  /** A line for the voice settings about the voice's state (a download, a fallback); a React hook. */
  useStatus(): string
}

/** The assistant: today, the teacher's voice. */
export interface Assistant {
  voice?: TeacherVoice
}

/** Everything a build can add. */
export interface Extensions {
  progress: ProgressStore
  assistant?: Assistant
}

/** Progress in this browser's storage: the app's own, and what an extended build starts from. */
export const browserProgress: ProgressStore = { load: loadProgress, save: saveProgress }

/** The app on its own: progress in this browser, no voice. */
export const noExtensions: Extensions = { progress: browserProgress }

let given: Extensions = noExtensions

/** A build that adds more calls this once, before the app's store is created. */
export function provideExtensions(extensions: Extensions) {
  given = extensions
}

/** What this build has. */
export const extensions = (): Extensions => given
