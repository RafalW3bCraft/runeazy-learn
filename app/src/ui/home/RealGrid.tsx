import { ArrowRight, Check, FlaskConical, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { courseTopic } from '../../lib/course'
import { rowState } from '../../lib/home'
import { companies, realSystems } from '../../lib/realWorld'
import type { Progress } from '../../lib/progress'
import { CASES } from '../../lib/casebook'
import { useAppStore } from '../../store/useAppStore'
import { useHomeView } from '../explore/homeView'
import { CompanyTile } from './CompanyBlock'
import { practise, practiseHref, realHref, realStep } from './doors'

/**
 * By company, as a gallery (home): what each real system is, said in its own one-line headline, so a learner sees
 * why it is worth opening. Company chips and a search find one; each card opens its topic's Real system step, and the
 * flask practises the topic.
 */
export function RealGrid({ progress }: { progress: Progress }) {
  const all = realSystems()
  const cos = companies()
  const [company, setCompany] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const order = useMemo(() => new Map(cos.map((c, i) => [c.name, i])), [cos])
  const words = q.trim().toLowerCase()
  const shown = all
    .filter((s) => !company || s.company === company)
    .filter((s) => {
      if (!words) return true
      const t = courseTopic(s.id)
      return [s.company, s.system, s.headline, t?.title ?? ''].join(' ').toLowerCase().includes(words)
    })
    .sort((a, b) => (order.get(a.company)! - order.get(b.company)!) || (courseTopic(a.id)?.number ?? 0) - (courseTopic(b.id)?.number ?? 0))
  const big = cos.filter((c) => c.topics.length > 1)
  const singles = cos.length - big.length
  return (
    <div className="rg">
      <div className="rg-hook">
        <h3>How the biggest systems on the internet really work</h3>
        <p>
          {all.length} systems from {cos.length} companies, as their own engineers described them. Each one opens on a live model of the idea behind it, so you
          can see it work and then break it.
        </p>
        <button
          type="button"
          className="rg-coming"
          onClick={() => {
            useHomeView.getState().set({ view: 'cases' })
            useAppStore.getState().navigate({})
          }}
        >
          <span>
            <small>Coming next</small>
            {CASES.length} more cases: how Bigtable and Spanner work, the day Facebook left the internet, UPI and Tatkal at India scale
          </span>
          <ArrowRight className="ic" aria-hidden />
        </button>
      </div>

      <div className="rg-find">
        <label className="rg-search">
          <Search className="ic is-s" aria-hidden />
          <span className="sr">Find a company, system or topic</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a company, system or topic" />
        </label>
        <div className="rg-chips" role="group" aria-label="Show one company">
          <button type="button" className="rg-chip" aria-pressed={company === null} onClick={() => setCompany(null)}>
            All <i>{all.length}</i>
          </button>
          {big.map((c) => (
            <button key={c.name} type="button" className="rg-chip" aria-pressed={company === c.name} onClick={() => setCompany(company === c.name ? null : c.name)}>
              <CompanyTile name={c.name} />
              {c.name} <i>{c.topics.length}</i>
            </button>
          ))}
          {singles > 0 && <span className="rg-more">and {singles} more with one system each</span>}
        </div>
      </div>

      {shown.length ? (
        <div className="rg-cards">
          {shown.map((s) => {
            const t = courseTopic(s.id)
            const done = t ? rowState(t.lesson, progress[s.id]) === 'done' : false
            return (
              <article key={s.id} className="rg-card">
                <div className="rg-top">
                  <CompanyTile name={s.company} size={40} />
                  <span className="rg-who">
                    <span className="rg-co">{s.company}</span>
                    <span className="rg-yr">{s.asOf}</span>
                  </span>
                  {done && (
                    <span className="rg-done" role="img" aria-label="Topic done">
                      <Check className="ic is-s" aria-hidden />
                    </span>
                  )}
                </div>
                <h4>
                  <a href={realHref(s.id)} onClick={(e) => realStep(s.id, e)}>
                    {s.system}
                  </a>
                </h4>
                <p className="rg-head">{s.headline}</p>
                <div className="rg-foot">
                  <span className="rg-topic">
                    Topic {t?.number} · {t?.title}
                  </span>
                  <a className="rg-go" href={realHref(s.id)} onClick={(e) => realStep(s.id, e)} aria-label={`See how ${s.system} works`}>
                    See how it works
                    <ArrowRight className="ic is-s" aria-hidden />
                  </a>
                  <a className="rg-prac" href={practiseHref(s.id)} onClick={(e) => practise(s.id, e)} aria-label={`Practise ${t?.title}`} title={`Practise ${t?.title}`}>
                    <FlaskConical className="ic is-s" aria-hidden />
                  </a>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <p className="hint">No system matches. Try a company name such as Netflix, or a word such as cache.</p>
      )}
    </div>
  )
}
