import type { Experiment, QuizQuestion } from '@runeazy/learn-engine/types'
import type { Phase as ExperimentPhase } from '@runeazy/learn-engine/lib/loop'
import type { Phase as QuizPhase } from './quizLoop'
import { sentences, speakable, type Beat } from './teacher'

export function cue(key: string, about: string, ...lines: (string | undefined)[]): Beat {
  const text = lines.flatMap(line => {
    const clean = line ? speakable(line) : ''
    return clean ? [/[^.!?]$/.test(clean) ? clean + '.' : clean] : []
  }).join(' ')
  return { key, about, text, parts: [] }
}

/** A short lead from the lesson. Longer reading stays beside the visual. */
export const lead = (text: string | undefined, count = 1, includeActions = false) =>
  sentences(speakable(text ?? ''), includeActions).slice(0, count).join(' ')

export function experimentCue(key: string, phase: ExperimentPhase, title: string, task?: Experiment, question?: string): Beat {
  const metric = task?.watch[0]
  const observation = metric ? `Watch the reading for ${metric}. Compare it with where it started.` : 'Compare what changes with what you predicted.'
  switch (phase) {
    case 'predict':
      return cue(key, 'Make a prediction', 'Let’s change one thing and see what it does', lead(question || title, 1, true), 'What do you expect to happen?')
    case 'do':
      return cue(key, 'Run the experiment', lead(task?.do[0] || title, 1, true), observation)
    case 'watch':
      return cue(key, 'Watch the result', observation)
    case 'why':
      return cue(key, 'Explain the result', lead(task?.why, 2), 'How does this compare with your prediction?')
  }
}

export function quizCue(key: string, phase: QuizPhase | 'complete', question?: QuizQuestion): Beat {
  if (!question) return cue(key, 'Quiz recap', 'Take a moment to recall which clue helped you decide. Try explaining that clue in your own words.')
  if (phase === 'first')
    return cue(key, 'Check your understanding', 'Let’s apply what you learned', question.q, question.evidence ? 'Use the evidence beside the question before choosing.' : 'Pick the answer you could explain to someone else.')
  if (phase === 'think')
    return cue(key, 'Think again', lead(question.hint) || 'Try tying your answer to a specific clue in the question.')
  return cue(key, 'Review the reasoning', phase === 'right' ? 'You got it.' : 'Let’s check the reasoning.', lead(question.explain, 2) || question.options[question.answer])
}
