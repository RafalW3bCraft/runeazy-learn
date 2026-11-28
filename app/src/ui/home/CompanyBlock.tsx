import { courseTopic } from '../../lib/course'
import { rowState, type CompanyBlock as Company } from '../../lib/home'
import { realSystem } from '../../lib/realWorld'
import { LogoTile } from '@runeazy/learn-engine/parts/LogoTile'
import { realHref, realStep } from './doors'
import type { RowMarks } from './DistrictBlock'
import { TopicRow } from './TopicRow'

/** The logo that stands for a company, where the stage has one (engine/tech.ts); else the tile shows its initial. */
const LOGO: Record<string, string> = {
  Google: 'google', Netflix: 'netflix', Uber: 'uber', GitHub: 'github', Facebook: 'meta', Discord: 'discord', Shopify: 'shopify', Stripe: 'stripe',
  Bitly: 'bitly', Cloudflare: 'cloudflare', 'Cockroach Labs': 'cockroachdb', Figma: 'figma', GitLab: 'gitlab', Kubernetes: 'kubernetes',
  "Let's Encrypt": 'letsencrypt', Notion: 'notion', SoundCloud: 'soundcloud', Spotify: 'spotify', 'Stack Overflow': 'stackoverflow', Twitter: 'x', Wikipedia: 'wikipedia',
}

/** Glyphs that are a wordmark, not a mark: unreadable at tile size, so a mono tile shows the initial instead. */
const WORDMARK = new Set(['uber'])

/** A company's tile. `mono` (the Map): one treatment for all, the mark in ink where there is one, else the initial. `size` overrides the tile's size (the gallery's cards). */
export const CompanyTile = ({ name, mono, size }: { name: string; mono?: boolean; size?: number }) => (
  <span className="co-t" style={size ? { width: size, height: size } : undefined}>
    <LogoTile tech={mono && WORDMARK.has(LOGO[name]) ? undefined : LOGO[name]} name={name} size={size ?? (mono ? 20 : 22)} mono={mono} />
  </span>
)

/** One real system's row: the system, its topic's name and number; the name opens the Real system step, the flask practises the topic. */
export function SystemRow({ id, marks, single }: { id: string; marks: RowMarks; single?: string }) {
  const sys = realSystem(id)
  const t = courseTopic(id)
  if (!sys || !t) return null
  return (
    <TopicRow
      id={id}
      number={t.number}
      className={single ? 'co-one' : 'co-row'}
      lead={single ? <CompanyTile name={single} /> : undefined}
      name={
        single ? (
          <>
            <b>{single}</b> {sys.system}
          </>
        ) : (
          sys.system
        )
      }
      sub={single ? undefined : t.title}
      state={rowState(t.lesson, marks.progress[id]) === 'done' ? 'done' : 'new'}
      here={marks.here === id}
      href={realHref(id)}
      onOpen={(e) => realStep(id, e)}
      openLabel={`Real system: ${sys.company}, ${sys.system} (topic ${t.number}, ${t.title})`}
      practiseLabel={`Practise ${t.title}`}
    />
  )
}

/** A company with two systems or more: its logo, name and count, then its systems in the course's order. */
export function CompanyBlock({ company, marks }: { company: Company; marks: RowMarks }) {
  const ids = [...company.ids].sort((a, b) => (courseTopic(a)?.number ?? 0) - (courseTopic(b)?.number ?? 0))
  return (
    <section className="c-d co-d" aria-label={company.name}>
      <div className="c-dh">
        <CompanyTile name={company.name} />
        <b>{company.name}</b>
        <i>{ids.length}</i>
      </div>
      <div className="c-rows">
        {ids.map((id) => (
          <SystemRow key={id} id={id} marks={marks} />
        ))}
      </div>
    </section>
  )
}
