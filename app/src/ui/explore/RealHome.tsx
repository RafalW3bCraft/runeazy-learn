import { ArrowLeft, Building2 } from 'lucide-react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { CASE_KINDS, type CaseKind } from '../../lib/casebook'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { courseTopic } from '../../lib/course'
import type { Progress } from '../../lib/progress'
import { companies, realSystems, type RealSystem } from '../../lib/realWorld'
import { CASES } from '../../lib/casebook'
import { useAppStore } from '../../store/useAppStore'
import { CompanyTile } from '../home/CompanyBlock'
import { useHomeView } from './homeView'
import { Logo } from './Logo'

const open = (id: string) => useAppStore.getState().navigate({ lessonId: id, path: 'real' })

/** One real system as a card, the same card as a subject's topics. */
function SystemCard({ s, been, start }: { s: RealSystem; been: boolean; start: boolean }) {
  const t = courseTopic(s.id)
  const steps = getLesson(s.id)?.real?.walk?.steps.length ?? 0
  return (
    <button type="button" className={cls('bts-item rh-item', been && 'is-been', start && 'is-start')} onClick={() => open(s.id)}>
      {start && <i className="bts-starthere">Start here</i>}
      <span className="rh-item-top">
        <CompanyTile name={s.company} />
        <span className="bts-lic">
          {s.company} · {s.asOf}
        </span>
      </span>
      <b>{s.system}</b>
      <span>{s.headline}</span>
      <small className="rh-topic">
        {t?.title}
        {steps ? ` · ${steps} steps` : ''}
      </small>
      {been && <em className="bts-been">been here</em>}
    </button>
  )
}

/**
 * Real systems, laid out like a subject's page (Learn): one map, its levels numbered down the left and its cards on
 * the right. First the companies with the most systems, then the rest, then the cases still to come.
 */
export function RealHome({ progress }: { progress: Progress }) {
  const all = realSystems()
  const cos = companies(all)
  const big = cos.filter((c) => c.topics.length >= 2)
  const small = cos.filter((c) => c.topics.length < 2)
  const byId = new Map(all.map((s) => [s.id, s]))
  const seen = all.filter((s) => progress[s.id]?.real).length
  const levels: { name: string; about: string; logo?: string; systems?: RealSystem[]; kind?: CaseKind }[] = [
    ...big.map((c) => ({ name: c.name, about: `${c.topics.length} systems`, logo: c.name, systems: c.topics.map((id) => byId.get(id)!).filter(Boolean) })),
    { name: 'More companies', about: `${small.length} companies, one system each`, systems: small.flatMap((c) => c.topics.map((id) => byId.get(id)!)).filter(Boolean) },
    ...(Object.keys(CASE_KINDS) as CaseKind[]).map((k) => ({ name: `Coming: ${CASE_KINDS[k].label}`, about: CASE_KINDS[k].about, kind: k })),
  ]
  // Start here: the first system, top to bottom, not seen yet.
  const start = levels.flatMap((l) => l.systems ?? []).find((s) => !progress[s.id]?.real)?.id
  const toCases = () => {
    useHomeView.getState().set({ view: 'cases' })
    useAppStore.getState().navigate({})
  }

  return (
    <div className="bts-subject">
      <a href="/learn" className="bts-back"><ArrowLeft size={16} aria-hidden /> All subjects</a>
      <header className="bts-subject-top">
        <small>Real systems</small>
        <h1 className="bts-withlogo">
          <span className="bts-logo is-plain" style={{ width: 52, height: 52, borderRadius: 14 }} aria-hidden>
            <Building2 size={29} strokeWidth={1.7} />
          </span>
          How the biggest systems really work
        </h1>
        <p>
          {all.length} systems from {cos.length} companies, as their own engineers described them. Each one is played on a live model of the idea behind it, so you
          can see it work and then break it.
        </p>
        <p className="bts-signature">
          <b>The scene that makes it click</b> Google's Maglev spreads a flood of traffic over ordinary machines, step by step, with the real numbers.
        </p>
        <p className="bts-subject-count">
          <b>{all.length}</b> systems ready, {CASES.length} coming{seen ? ` · you have seen ${seen}` : ''}. Start at the top, or pick any company.
        </p>
      </header>
      <ol className="bts-levels">
        {levels.map((l, i) => (
          <li key={l.name} className="bts-level">
            <div className="bts-level-name">
              <span className="bts-level-no">{i + 1}</span>
              <div>
                <h2 className="rh-level-t">
                  {l.logo && <Logo name={l.logo} size={26} />}
                  {l.name}
                </h2>
                <p>{l.about}</p>
              </div>
            </div>
            <div className="bts-items">
              {l.systems?.map((s) => (
                <SystemCard key={s.id} s={s} been={Boolean(progress[s.id]?.real)} start={s.id === start} />
              ))}
              {l.kind &&
                CASES.filter((c) => c.kind === l.kind).map((c) => (
                  <button type="button" key={`${c.company}-${c.system}`} className="bts-item is-coming rh-item" onClick={toCases}>
                    <span className="rh-item-top">
                      <Logo name={c.company} size={28} />
                      <span className="bts-lic">
                        {c.company} · {c.year}
                      </span>
                    </span>
                    <b>{c.system}</b>
                    <span>{c.teaches}</span>
                    <em>coming</em>
                  </button>
                ))}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
