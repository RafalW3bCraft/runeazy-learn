/**
 * The live dot and the system's status, with failures shown in the error colour.
 */
export function FlagLine({ phrases, failure, live = true }: { phrases: string[]; failure?: string; live?: boolean }) {
  return (
    <span className="lesson-status">
      <span className="live-dot" role="img" aria-label={live ? 'Running' : 'Paused'} />
      {phrases.map((p, i) => (
        <span key={i}>{p}</span>
      ))}
      {failure && <span className="is-bad">{failure}</span>}
    </span>
  )
}
