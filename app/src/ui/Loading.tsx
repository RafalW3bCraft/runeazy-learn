import { BrandMark } from './bar/Brand'

/**
 * A wait, in the brand's voice: the logo with its chevrons running, and what is being opened. It fades in only after
 * a moment (styles/index.css), so a quick load shows nothing; under reduced motion the chevrons stay still.
 */
export function Loading({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <div className={className ? `loading ${className}` : 'loading'} role="status">
      <BrandMark className="loading-mark" />
      <span>{label}</span>
    </div>
  )
}

/**
 * The still frame the Learn home shows where its live system will run: the board's ground and the mark, the size of
 * the stage, so nothing moves when the system arrives.
 */
export function StageLoading({ label }: { label: string }) {
  return (
    <div className="stage-loading" role="status" aria-label={label}>
      <BrandMark className="loading-mark" />
    </div>
  )
}
