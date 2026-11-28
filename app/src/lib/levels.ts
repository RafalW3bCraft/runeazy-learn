import type { ExampleKind, Level } from '@runeazy/learn-engine/types'

/** How each level is named on screen, and one line on who it is for. */
export const LEVEL_NAME: Record<Level, string> = {
  beginner: 'Beginner',
  associate: 'Associate',
  professional: 'Professional',
  expert: 'Expert',
}

/** The level's name where room is short (the phone's top bar): "Pro" for Professional, so the topic name fits. */
export const LEVEL_SHORT: Record<Level, string> = {
  beginner: 'Beginner',
  associate: 'Associate',
  professional: 'Pro',
  expert: 'Expert',
}

export const LEVEL_ABOUT: Record<Level, string> = {
  beginner: 'New to system design. Start with how each part works.',
  associate: 'You know the parts. See how they fail, and design around it.',
  professional: 'You build systems. Study the failures that reach production.',
  expert: 'You run systems at scale. Look at the subtle, costly failures.',
}

/** What sort of scenario an example is, in the learner's words. */
export const KIND_NAME: Record<ExampleKind, string> = {
  normal: 'How it works',
  failure: 'Failure',
  tradeoff: 'Pitfall',
}
