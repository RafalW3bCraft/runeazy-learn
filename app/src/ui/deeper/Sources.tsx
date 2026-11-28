import { ExternalLink } from 'lucide-react'

/**
 * A real system's sources (15): each a link that names what it is ("usenix.org: Scaling Memcache at Facebook (NSDI
 * 2013)"), opening in a new tab.
 */
export function Sources({ sources, id }: { id?: string; sources: { label: string; url: string }[] }) {
  if (!sources.length) return null
  return (
    <div className="panel" id={id} tabIndex={id ? -1 : undefined}>
      <span className="p-h">{sources.length > 1 ? 'Sources' : 'Source'}</span>
      {sources.map((s) => (
        <a key={s.url} className="src-l" href={s.url} target="_blank" rel="noopener noreferrer" title={`${s.label} (opens in a new tab)`}>
          <ExternalLink className="ic is-s" aria-hidden />
          {s.label}
        </a>
      ))}
    </div>
  )
}
