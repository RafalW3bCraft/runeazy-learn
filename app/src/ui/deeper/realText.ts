import type { RealWorld } from '@runeazy/learn-engine/types'
import { companyKey } from '../../lib/realWorld'

/**
 * The years a real system's facts are from, for the line beside "Facts" (15): the year of the case, then any other
 * year a fact names in brackets, "At peak (2014)" said as "the 2014 peak". "2013, and the 2014 peak".
 */
export function factsYears(real: Pick<RealWorld, 'asOf' | 'facts'>): string {
  const more: string[] = []
  for (const [label] of real.facts) {
    const m = /\((\d{4})\)/.exec(label)
    if (!m || m[1] === real.asOf) continue
    const said = /\bpeak\b/i.test(label) ? `the ${m[1]} peak` : m[1]
    if (!more.includes(said)) more.push(said)
  }
  if (!more.length) return real.asOf
  const last = more.pop()!
  return more.length ? `${[real.asOf, ...more].join(', ')} and ${last}` : `${real.asOf}, and ${last}`
}

/** The logo that stands for a company on its tile (engine/tech.ts), where simple-icons has one; else the tile shows the initial. */
const LOGO: Record<string, string> = {
  Google: 'google', Netflix: 'netflix', Uber: 'uber', GitHub: 'github', Facebook: 'meta', Discord: 'discord', Shopify: 'shopify', Stripe: 'stripe',
  Bitly: 'bitly', Cloudflare: 'cloudflare', 'Cockroach Labs': 'cockroachdb', Figma: 'figma', GitLab: 'gitlab', Kubernetes: 'kubernetes',
  "Let's Encrypt": 'letsencrypt', Notion: 'notion', SoundCloud: 'soundcloud', Spotify: 'spotify', 'Stack Overflow': 'stackoverflow', Twitter: 'x', Wikipedia: 'wikipedia',
}
export const companyLogo = (company: string): string | undefined => LOGO[companyKey(company)]

/** "Facebook, Memcache": the company and the system's short name, for the position line. */
export const realShortName = (company: string, short: string) => `${companyKey(company)}, ${short}`
