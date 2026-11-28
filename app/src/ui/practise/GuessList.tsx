import type { Guess } from '@runeazy/learn-engine/types'
import { KeyCap } from '../parts'

/**
 * Predict's options (DESIGN.md 3): one row each with its number, which is also its key (1, 2, 3). Picking one makes
 * the guess; the task's control unlocks after it.
 */
export function GuessList({ guess, onPick }: { guess: Guess; onPick: (option: number) => void }) {
  return (
    <ol className="guess" aria-label={`Your guess, keys 1 to ${guess.options.length}`}>
      {guess.options.map((option, i) => (
        <li key={i}>
          <button type="button" className="g-opt" onClick={() => onPick(i)} aria-keyshortcuts={String(i + 1)}>
            <span className="radio" aria-hidden />
            <span>{option}</span>
            <KeyCap>{i + 1}</KeyCap>
          </button>
        </li>
      ))}
    </ol>
  )
}
