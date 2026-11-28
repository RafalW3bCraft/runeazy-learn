/** The key line on the Inside step (04): what the boards' marks mean, not the message kinds of the live system. */
export function InsideKey() {
  return (
    <>
      <span className="key">
        <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden>
          <rect x="1" y="1" width="20" height="12" fill="var(--signal)" stroke="var(--on-signal)" strokeWidth="1.5" />
        </svg>
        In play at this step
      </span>
      <span className="key">
        <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden>
          <rect x="1" y="1" width="20" height="12" fill="none" stroke="var(--stage-edge)" strokeWidth="1.5" strokeDasharray="4 3" />
        </svg>
        Looked for, not there
      </span>
      <span className="key">
        <svg width="26" height="10" viewBox="0 0 26 10" aria-hidden>
          <path d="M1 5h20" stroke="var(--ink)" strokeWidth="1.5" fill="none" />
          <path d="M19 1l6 4-6 4z" fill="var(--ink)" />
        </svg>
        Asked
      </span>
      <span className="key">
        <svg width="26" height="10" viewBox="0 0 26 10" aria-hidden>
          <path d="M1 5h20" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="4 3" fill="none" />
          <path d="M19 1l6 4-6 4z" fill="var(--ink)" />
        </svg>
        Answered
      </span>
    </>
  )
}
