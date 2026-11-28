import { ChevronLeft, ChevronRight } from 'lucide-react'

type PlaybackProps = {
  step: number
  count: number
  onStep: (step: number) => void
  active: boolean
}

export function Playback({ step, count, onStep, active }: PlaybackProps) {
  if (!active) return null
  return (
    <div className="playback" role="group" aria-label="Walkthrough steps">
      <button type="button" disabled={step === 0} onClick={() => onStep(step - 1)} aria-label="Previous step"><ChevronLeft size={17} /></button>
      <button type="button" disabled={step === count - 1} onClick={() => onStep(step + 1)} aria-label="Next step">Next <ChevronRight size={17} /></button>
      <span className="play-position">Step {step + 1} of {count}</span>
    </div>
  )
}
