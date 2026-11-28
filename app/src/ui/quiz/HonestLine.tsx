import { RotateCcw } from 'lucide-react'
import type { QuizQuestion } from '@runeazy/learn-engine/types'
import { honestLine } from '../../lib/quizLoop'

/** The honest line at the foot of the quiz (margin.css .honest): what is right first time, and what comes back. */
export function HonestLine({ quiz, tries, retry }: { quiz: QuizQuestion[]; tries: Record<number, number[]>; retry: Record<number, number[]> }) {
  const { bold, rest } = honestLine(quiz, tries, retry)
  return (
    <p className="honest" role="status">
      <RotateCcw className="ic is-s" aria-hidden />
      <span>
        <b>{bold}</b>
        {rest}
      </span>
    </p>
  )
}
