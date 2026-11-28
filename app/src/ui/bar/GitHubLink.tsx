import { siGithub } from 'simple-icons'
import { REPO_URL } from '../../lib/contribute'

/** The app's source on GitHub, in the bar on every screen: RunEazy Learn is open source, and anyone can help write it. */
export function GitHubLink() {
  return (
    <a className="ibtn is-boxed" href={REPO_URL} target="_blank" rel="noopener noreferrer" aria-label="RunEazy Learn on GitHub: read the code, help write a topic" title="Open source on GitHub: help write a topic">
      <svg className="ic" viewBox="0 0 24 24" aria-hidden>
        <path d={siGithub.path} fill="currentColor" />
      </svg>
    </a>
  )
}
