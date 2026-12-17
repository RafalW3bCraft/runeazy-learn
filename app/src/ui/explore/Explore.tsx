import { TopicHero } from '../landing/TopicHero'
import { useEffect, useRef, useState } from 'react'
import { Activity, CloudCog, Package, Server, ArrowLeft, BookOpen, Boxes, Building2, CalendarClock, Database, FileCode, Flame, GitBranch, Globe, HardDrive, KeyRound, MapPin, Network, Play, Rocket, Workflow, BrainCircuit, CircuitBoard, Cloud, Container, Cpu, Lock, MemoryStick, Search, Ship, Smartphone, Sparkles, TabletSmartphone, Terminal, type LucideIcon } from 'lucide-react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { CASE_KINDS, type CaseKind } from '../../lib/casebook'
import { LAYERS, lowerRole, SUBJECTS, subjectCounts, subjectItemCounts, topicTitle, type Spot, type Subject, type SubjectItem } from '../../lib/explore'
import { formatRoute } from '../../lib/route'
import { STUDIO_OPEN, STUDIO_PATH } from '../../lib/coursesPath'
import { BUILD_CLOUD } from '../../lib/buildCloud'
import { CASES } from '../../lib/casebook'
import type { Software } from '../../lib/software'
import type { SoftwareModule } from '../../lib/softwareLoad'
import { Loading } from '../Loading'
import { useSoftware } from './useSoftware'
import type { LessonProgress, Progress } from '../../lib/progress'
import { writeTopicHref } from '../../lib/contribute'
import { useAppStore } from '../../store/useAppStore'
import { goContinue } from '../home/resume'
import { useHome } from '../home/useHome'
import { RealHome } from './RealHome'
import { PRODUCT_IDS, useHomeView, type HomeView, type Place } from './homeView'
import { HOOK_QUESTIONS } from '@runeazy/learn-content/lessons/explain/hook'
import { useHooks } from '../explain/useHooks'
import { HookPlayer } from '../explain/HookPlayer'
import { Bar } from '../bar/Bar'
import { hasLogo, Logo } from './Logo'
import { KindView } from '../explain/kinds'
import '../../styles/explore.css'

const ICON: Record<string, LucideIcon> = {
  'android-app': Smartphone,
  'ios-app': TabletSmartphone,
  linux: Terminal,
  processes: Cpu,
  ram: MemoryStick,
  cpu: Cpu,
  gpu: CircuitBoard,
  parallel: Cpu,
  docker: Container,
  kubernetes: Ship,
  'aws-lab': Cloud,
  'gcp-lab': Cloud,
  'ai-infra': BrainCircuit,
}

const START = 'page-load'



/** Icons for the subjects that are ideas, and for anything with no logo of its own. */
const SUBJECT_ICON: Record<string, LucideIcon> = { 'build-a-cloud': CloudCog, 'system-design': Boxes, networking: Globe, distributed: Network, parallel: Cpu, aws: Cloud, azure: Cloud, 'cloud-computing': Cloud, 'cloud-infra': Server, ai: Sparkles, 'ai-infra': BrainCircuit }
/** One icon per layer of the Open Source Shelf, for its heading and for projects with no logo. */
const LAYER_ICON: Record<string, LucideIcon> = {
  runtime: Cpu, ai: BrainCircuit, providers: Cloud,
  hw: CircuitBoard, os: Terminal, vcs: GitBranch, db: Database, kv: MemoryStick, msg: Workflow, search: Search, obj: HardDrive, ctr: Container,
  orch: Ship, net: Network, iac: FileCode, cicd: Rocket, obs: Activity, sec: KeyRound, jobs: CalendarClock, cloud: Cloud,
}
const KIND_ICON: Record<string, LucideIcon> = { how: BookOpen, outage: Flame, india: MapPin }
const ideasHref = (lessonId: string) => formatRoute({ lessonId, path: 'learn', list: true })

/** Somewhere the person has been: any idea, example, look inside, experiment or quiz. */
const visited = (p?: LessonProgress) => !!p && (p.ideas.length > 0 || p.examples.length > 0 || p.views.length > 0 || p.experiments.length > 0 || p.real || !!p.quiz)

/** The first puzzle's picture on the home page, once the hook pictures have arrived. */
function StartHook() {
  const hook = useHooks()?.[START]
  return hook ? <HookPlayer hook={hook} /> : null
}

/** A puzzle's picture: still until pointed at, then it plays its steps. */
function MiniHook({ id, playing }: { id: string; playing: boolean }) {
  const hook = useHooks()?.[id]
  const last = (hook?.steps.length ?? 1) - 1
  const [step, setStep] = useState(last)
  useEffect(() => {
    if (!playing) return setStep(last)
    setStep(0)
    const t = setInterval(() => setStep((s) => (s >= last ? 0 : s + 1)), 1500)
    return () => clearInterval(t)
  }, [playing, last])
  if (!hook) return null
  return <KindView spec={hook} step={step} />
}

// For teachers: the studio, where they put Learn's topics in their own order and share the course as a link.
export function TeachLink() {
  return (
    <p className="bts-teach">
      Teaching? <a href={STUDIO_PATH}>Make a course from these topics</a> and share it as a link.
    </p>
  )
}

function Card({ spot, been }: { spot: Spot; been: boolean }) {
  const [hover, setHover] = useState(false)
  const Icon = ICON[spot.id] ?? Lock
  if (!spot.ready)
    return (
      <a className="bts-card is-coming" href={writeTopicHref(spot.name)} target="_blank" rel="noopener noreferrer" title="Coming soon: help write it on GitHub">
        <span className="bts-coming-pic" aria-hidden>
          {hasLogo(spot.id) ? <Logo name={spot.id} size={44} /> : <Icon size={34} strokeWidth={1.4} />}
        </span>
        <b className="bts-q">{spot.question}</b>
        <span className="bts-name">
          {spot.name} <em>coming · help write it</em>
        </span>
      </a>
    )
  return (
    <a href={ideasHref(spot.id)} className={cls('bts-card', been && 'is-been')} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}>
      <span className="bts-pic" aria-hidden>
        <MiniHook id={spot.id} playing={hover} />
      </span>
      <b className="bts-q">{spot.question}</b>
      <span className="bts-name">
        {spot.name}
        {been && <i className="bts-been">been here</i>}
      </span>
    </a>
  )
}

function SubjectItemCard({ item, been, start, onProduct }: { item: SubjectItem; been: boolean; start: boolean; onProduct?: (id: string) => void }) {
  // A product with its own Make it cloud track: ready, and opens that track.
  if (typeof item !== 'string' && item.product && onProduct) {
    const product = item.product
    return (
      <button type="button" className="bts-item is-product" onClick={() => onProduct(product)}>
        <span className="bts-item-head">
          <Logo name={product} size={28} />
          <b>{item.name}</b>
        </span>
        <span>{item.about}</span>
        <em className="bts-ready">service map</em>
      </button>
    )
  }
  const lesson = typeof item === 'string' ? getLesson(item) : undefined
  if (typeof item !== 'string' || !lesson) {
    const it = typeof item === 'string' ? { name: item, about: '' } : item
    return (
      <a className="bts-item is-coming" href={writeTopicHref(it.name, it.about)} target="_blank" rel="noopener noreferrer" title="Coming soon: help write it on GitHub">
        <b>{it.name}</b>
        <span>{it.about}</span>
        <em>coming · help write it</em>
      </a>
    )
  }
  return (
    <a href={ideasHref(item)} className={cls('bts-item', been && 'is-been', start && 'is-start')}>
      {start && <i className="bts-starthere">Start here</i>}
      <span className="bts-item-head">
        <b>{lesson.meta.title}</b>
      </span>
      <span>{HOOK_QUESTIONS[item] ?? lesson.meta.summary}</span>
      {been && <em className="bts-been">been here</em>}
    </a>
  )
}

/** One subject, all of it on one page: its levels from using it down to its source, built and coming. */
function SubjectPage({ subject, progress, onBack, onProduct, only, related, eyebrow, backLabel = 'All subjects' }: { subject: Subject; progress: Progress; onBack: () => void; onProduct?: (id: string) => void; only?: 'use' | 'inside' | 'cloud'; related?: React.ReactNode; eyebrow?: string; backLabel?: string }) {
  if (only) subject = { ...subject, levels: subject.levels.filter((l) => l.track === only) }
  const whoFor = (t: 'use' | 'inside' | 'cloud') => (t === 'use' ? subject.useFor : t === 'inside' ? subject.insideFor : subject.cloudFor)
  const { ready, coming, products } = subjectCounts(subject)
  const builtIds = subject.levels.flatMap((l) => l.items).filter((i): i is string => typeof i === 'string' && !!getLesson(i))
  const start = builtIds.find((id) => !visited(progress[id]))
  const been = builtIds.filter((id) => visited(progress[id])).length
  return (
    <div className="bts-subject">
      <button type="button" className="bts-back" onClick={onBack}>
        <ArrowLeft size={16} /> {backLabel}
      </button>
      <header className="bts-subject-top">
        <small>{eyebrow ?? subject.kind}</small>
        <h1 className="bts-withlogo">
          <Logo name={subject.id} fallback={SUBJECT_ICON[subject.id] ?? BookOpen} size={52} />
          {subject.name}
        </h1>
        <p>{subject.about}</p>
        {subject.signature && (
          <p className="bts-signature">
            <b>The scene that makes it click</b> {subject.signature}
          </p>
        )}
        {only && whoFor(only) && <p className="bts-for">For {lowerRole(whoFor(only)!)}</p>}
        <p className="bts-subject-count">
          <b>{ready}</b> {ready === 1 ? 'topic' : 'topics'} ready{coming ? <>, {coming} coming</> : null}
          {products ? <> · {products} service maps</> : null}
          {been ? <> · you have been in {been}</> : null}. Open any section, in any order.
        </p>
      </header>
      {related}
      <ol className="bts-levels">
        {subject.levels.map((l, i) => (
          <li key={l.name} className="bts-level">
            <div className="bts-level-name">
              <span className="bts-level-no">{i + 1}</span>
              <div>
                <h2>{l.name}</h2>
                <p>{l.about}</p>
              </div>
            </div>
            <div className="bts-items">
              {l.items.map((item, k) => (
                <SubjectItemCard key={typeof item === 'string' ? item : `${item.name}-${k}`} item={item} been={typeof item === 'string' && visited(progress[item])} start={item === start} onProduct={onProduct} />
              ))}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Every subject, concepts first, then the open-source projects. */
/**
 * One card for every map in the app (Learn subjects, and Tools, Internals and Build a cloud): logo, name, what it is,
 * a dot per topic (filled once visited, faint while not written) and how many are ready, then its sections in order.
 */
function MapCard({ logo, name, about, levels, progress, onPick }: { logo: React.ReactNode; name: string; about: string; levels: { name: string; items: SubjectItem[] }[]; progress: Progress; onPick?: () => void }) {
  const ids = levels.flatMap((l) => l.items)
  const { ready, coming, products } = subjectItemCounts(ids)
  const body = (
    <>
      <span className="bts-shead">
        {logo}
        <b className="bts-sname">{name}</b>
      </span>
      <span className="bts-sabout">{about}</span>
      <span className="bts-dots">
        {ids.map((i, k) => (
          <i key={k} className={cls(!(typeof i === 'string' ? getLesson(i) : i.product) && 'is-coming', typeof i === 'string' && visited(progress[i]) && 'is-been')} />
        ))}
      </span>
      <span className="bts-name">
        {ids.length ? `${ready ? `${ready} ready · ` : ''}${coming ? `${coming} coming · ` : ''}${products ? `${products} service maps · ` : ''}${levels.map((l) => l.name).join(' → ')}` : 'Not written yet'}
      </span>
    </>
  )
  return onPick ? (
    <button type="button" className="bts-card bts-subject-card" onClick={onPick}>
      {body}
    </button>
  ) : (
    <div className="bts-card bts-subject-card is-coming">{body}</div>
  )
}

function Subjects({ progress, onPick }: { progress: Progress; onPick: (id: string) => void }) {
  const { cont } = useHome()
  return (
    <div className="bts-subjects">
      <header className="bts-subject-top">
        <small>Learn</small>
        <h1>Go deep on one subject.</h1>
        <p>The ideas, whatever software you use: each one a map from the basics down. To use a product, open Tools; to see how it works inside, open Internals.</p>
        {STUDIO_OPEN && <TeachLink />}
        {cont && (
          <button type="button" className="bts-continue" onClick={() => goContinue(cont)}>
            <Play size={16} aria-hidden />
            <span>
              <small>Continue where you were</small>
              {cont.title}
              {cont.task ? ` · ${cont.task}` : ''}
            </span>
          </button>
        )}
      </header>
      {(
        [
          ['Concept', 'Ideas', 'How things work, whatever software you use'],
          ['Cloud and AI', 'Cloud and AI', 'Renting computers, how a cloud is built, and how AI works and runs'],
        ] as const
      ).map(([kind, title, about]) => (
        <section key={kind} className="bts-layer">
          <header>
            <h2>{title}</h2>
            <p>{about}</p>
          </header>
          <div className="bts-grid">
            {SUBJECTS.filter((s) => s.kind === kind && !PRODUCT_IDS.has(s.id)).map((s) => {
              return (
                <MapCard key={s.id} logo={<Logo name={s.id} fallback={SUBJECT_ICON[s.id] ?? BookOpen} size={36} />} name={s.name} about={s.about} levels={s.levels} progress={progress} onPick={() => onPick(s.id)} />
              )
            })}
            {kind === 'Concept' && (
              <a href="/real-systems" className="bts-card bts-subject-card">
                <span className="bts-shead">
                  <Logo name="real-systems" fallback={Building2} size={36} />
                  <b className="bts-sname">Real systems</b>
                </span>
                <span className="bts-sabout">See how companies apply these ideas in systems they’ve built.</span>
              </a>
            )}
          </div>
        </section>
      ))}
    </div>
  )
}

/** The Real Systems Casebook: how real systems work, famous outages, and India-scale exercises, each tied to its topic. */
function Cases() {
  const [kind, setKind] = useState<CaseKind | 'all'>('all')
  return (
    <div className="bts-subjects">
      <header className="bts-subject-top">
        <button type="button" className="bts-back" onClick={() => useAppStore.getState().navigate({ realm: 'real' })}>
          <ArrowLeft size={16} /> The {lessonsWithReal} real systems you can open now
        </button>
        <small>Real systems · coming</small>
        <h1>How the real ones are built, and how they broke.</h1>
        <p>
          {CASES.length} new cases, each with its public source and the topic it belongs to, all coming.
        </p>
      </header>
      <div className="bts-legend">
        {(Object.entries(CASE_KINDS) as [CaseKind, (typeof CASE_KINDS)[CaseKind]][]).map(([k, c]) => (
          <div key={k}>
            <span className={cls('bts-kind', `is-${k}`)}>
              {c.label} · {CASES.filter((x) => x.kind === k).length}
            </span>
            <span>{c.about}</span>
          </div>
        ))}
      </div>
      <div className="bts-filter" role="group" aria-label="Filter by kind">
        {(['all', 'how', 'outage', 'india'] as const).map((k) => (
          <button type="button" key={k} className={cls(kind === k && 'is-on')} onClick={() => setKind(k)}>
            {k === 'all' ? `All ${CASES.length}` : CASE_KINDS[k].label}
          </button>
        ))}
      </div>
      {(Object.keys(CASE_KINDS) as CaseKind[])
        .filter((k) => kind === 'all' || kind === k)
        .map((k) => (
          <section key={k} className="bts-layer">
            <header>
              <h2 className="bts-withicon">
                {(() => {
                  const I = KIND_ICON[k]
                  return <I size={22} aria-hidden />
                })()}{' '}
                {CASE_KINDS[k].label}
              </h2>
              <p>{CASES.filter((c) => c.kind === k).length}</p>
            </header>
            <div className="bts-grid">
              {CASES.filter((c) => c.kind === k).map((c) => {
                const built = !!getLesson(c.topic)
                return (
                  <article key={`${c.company}-${c.system}`} className="bts-proj">
                    <div className="bts-proj-top">
                      <Logo name={c.company} size={36} />
                      <span className="bts-casehead">
                        <span className="bts-lic">
                          {c.company} · {c.year}
                        </span>
                        <b>{c.system}</b>
                      </span>
                    </div>
                    <span className="bts-what">{c.teaches}</span>
                    <span className="bts-note">
                      <b>Source</b> {c.source}
                    </span>
                    <span className="bts-proj-foot">
                      <em>coming</em>
                      {built ? (
                        <a href={ideasHref(c.topic)}>
                          Topic: {topicTitle(c.topic)}
                        </a>
                      ) : (
                        <span className="bts-newtopic">New topic: {topicTitle(c.topic)}</span>
                      )}
                    </span>
                  </article>
                )
              })}
            </div>
          </section>
        ))}
    </div>
  )
}

const lessonsWithReal = LAYERS.flatMap((l) => l.spots).filter((s) => s.ready && getLesson(s.id)?.real).length


/** The three places for software, one audience each, kept apart: Tools, Internals and Build a cloud. */
const PLACES = {
  tools: { track: 'use', label: 'Tools', who: 'For developers', title: 'The tools you use at work.', about: 'Run it, configure it, fix it when it breaks. Most people start here.' },
  internals: { track: 'inside', label: 'Internals', who: 'For engineers who want to know how it works', title: 'How the software really works inside.', about: 'The data structures, algorithms and code under the tools. For when using it is not enough.' },
  cloud: { track: 'cloud', label: 'Build a cloud', who: 'For cloud builders', title: 'How a cloud is built.', about: 'Every part of a cloud, from the building to the bill, with the open-source software for each. Open any part, in any order.' },
} as const

/** The id of "How a cloud is built" as an item of Build a cloud: `/build-a-cloud/how-a-cloud-is-built`. */
export const BUILD_CLOUD_ITEM = 'how-a-cloud-is-built'

/** Tools, Internals and Build a cloud: laid out like Learn, one card per product, grouped by layer. */
function PlaceList({ data, place, progress, onPick, onPlace }: { data: SoftwareModule; place: Place; progress: Progress; onPick: (id: string) => void; onPlace: (p: Place) => void }) {
  const { LAYERS: SW_LAYERS, SOFTWARE } = data
  const P = PLACES[place]
  const levelsOf = (sw: Software) => sw.page.levels.filter((l) => l.track === P.track)
  const list = SOFTWARE.filter((sw) => levelsOf(sw).some((l) => l.items.length))
  const first = place === 'cloud' ? [] : list.filter((sw) => sw.page.kind === 'Build first')
  // Most people come for the everyday tools; chips and devices go last.
  const order = [...SW_LAYERS.filter(([id]) => id !== 'hw'), ...SW_LAYERS.filter(([id]) => id === 'hw')]
  const logo = (sw: Software) => <Logo name={hasLogo(sw.id) ? sw.id : sw.name} fallback={LAYER_ICON[sw.layer] ?? Package} size={36} />
  const card = (sw: Software) => <MapCard key={sw.id} logo={logo(sw)} name={sw.name} about={sw.about} levels={levelsOf(sw)} progress={progress} onPick={() => onPick(sw.id)} />
  const group = (key: string, title: string, about: string, cards: React.ReactNode) => (
    <section key={key} className="bts-layer">
      <header>
        <h2>{title}</h2>
        <p>{about}</p>
      </header>
      <div className="bts-grid">{cards}</div>
    </section>
  )
  const later = place === 'cloud' ? SOFTWARE.filter((sw) => sw.host && !list.includes(sw) && ['Build first', 'DevOps and platform'].includes(sw.page.kind)) : []
  return (
    <div className="bts-subjects">
      <header className="bts-subject-top">
        <small>{P.label}</small>
        <h1>{P.title}</h1>
        <p>{P.about}</p>
      </header>
      {place === 'cloud' &&
        group(
          'map',
          'The whole cloud',
          'Every part, from the building to the bill',
          <MapCard logo={<Logo name={BUILD_CLOUD.id} fallback={CloudCog} size={36} />} name={BUILD_CLOUD.name} about={BUILD_CLOUD.about} levels={BUILD_CLOUD.levels} progress={progress} onPick={() => onPick(BUILD_CLOUD_ITEM)} />,
        )}
      {first.length > 0 && group('first', 'Start with these', `The ${first.length} that most engineers meet first`, first.map(card))}
      {order.map(([id, name]) => {
        const here = list.filter((sw) => sw.layer === id && !first.includes(sw))
        return here.length ? group(id, name, `${here.length} ${here.length === 1 ? 'product' : 'products'}`, here.map(card)) : null
      })}
      {later.length > 0 &&
        group(
          'later',
          'Not written yet',
          'Open-source software that could be offered as a service',
          later.map((sw) => <MapCard key={sw.id} logo={logo(sw)} name={sw.name} about={sw.about} levels={[]} progress={progress} />),
        )}
      {place === 'tools' && (
        <p className="bts-elsewhere">
          Building a hosted service from one of these, like a managed database for many customers?{' '}
          <button type="button" onClick={() => onPlace('cloud')}>Build a cloud</button>. How a tool works inside is in <button type="button" onClick={() => onPlace('internals')}>Internals</button>.
        </p>
      )}
    </div>
  )
}

type View = HomeView

export default function Explore() {
  const progress = useAppStore((s) => s.progress)
  const view = useHomeView((st) => st.view)
  const software = useSoftware(view.view === 'software')
  const realm = useAppStore((st) => st.realm)
  const sections = useRef<Record<string, HTMLElement | null>>({})
  const page = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (realm === 'real') page.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [realm])
  const ready = LAYERS.flatMap((l) => l.spots.filter((s) => s.ready))
  const beenCount = ready.filter((s) => visited(progress[s.id])).length
  const setView = (v: View) => {
    useHomeView.getState().set(v)
    page.current?.scrollTo({ top: 0 })
  }
  const subject = view.view === 'topics' && view.subject ? SUBJECTS.find((s) => s.id === view.subject) : undefined
  const pickSubject = (id: string) => {
    setView(PRODUCT_IDS.has(id) ? { view: 'software', place: 'tools', item: id } : { view: 'topics', subject: id })
  }

  return (
    <div className="bts-page" ref={page}>
      <div className="bts-head">
        <Bar />
      </div>

      {view.view === 'topics' && !subject && realm !== 'real' && (
        <div className="lc learn-animation">
          <section className="lc-stage" aria-label="Live caching system animation">
            <TopicHero />
          </section>
        </div>
      )}

      {view.view === 'software' && realm !== 'real' ? (
        <div className="bts-wide">
          {(() => {
            const place = view.place
            if (!software) return <Loading label="Loading…" />
            const sw = software.softwarePage(view.item)
            const go = (p: Place, item?: string) => setView({ view: 'software', place: p, item })
            if (place === 'cloud' && view.item === BUILD_CLOUD_ITEM)
              return <SubjectPage subject={BUILD_CLOUD} progress={progress} onBack={() => go(place)} onProduct={(id) => go('cloud', id)} only="cloud" eyebrow={PLACES.cloud.label} backLabel="All of Build a cloud" />
            if (!sw) return <PlaceList data={software} place={place} progress={progress} onPick={(id) => go(place, id)} onPlace={(p) => go(p)} />
            const has = (t: 'use' | 'inside' | 'cloud') => sw.page.levels.some((l) => l.track === t)
            const others = (Object.keys(PLACES) as Place[]).filter((p) => p !== place && has(PLACES[p].track))
            return (
              <>
                <SubjectPage
                  subject={sw.page}
                  progress={progress}
                  onBack={() => go(place)}
                  only={PLACES[place].track}
                  eyebrow={PLACES[place].label}
                  backLabel={`All ${PLACES[place].label.toLowerCase()}`}
                  related={
                    others.length > 0 && (
                      <p className="bts-elsewhere">
                        {others.map((p, i) => (
                          <span key={p}>
                            {i > 0 && ' · '}
                            {p === 'internals' ? `How ${sw.name} works inside: ` : p === 'tools' ? `Using ${sw.name} day to day: ` : `Offering ${sw.name} as a service: `}
                            <button type="button" onClick={() => go(p, sw.id)}>
                              {PLACES[p].label}
                            </button>
                          </span>
                        ))}
                      </p>
                    )
                  }
                />
              </>
            )
          })()}
        </div>
      ) : realm === 'real' ? (
        <div className="bts-wide">
          <RealHome progress={progress} />
        </div>
      ) : view.view === 'cases' ? (
        <div className="bts-wide">
          <Cases />
        </div>
      ) : view.view === 'topics' ? (
        <div className="bts-wide" id="learn-topics">{subject ? <SubjectPage subject={subject} progress={progress} onBack={() => setView({ view: 'topics' })} /> : <Subjects progress={progress} onPick={pickSubject} />}</div>
      ) : (
        <>
          <section className="bts-hero">
            <div className="bts-hero-words">
              <small>Behind the screen</small>
              <h1>Everything that happens after you tap.</h1>
              <p>From the app in your hand, through the network and the servers, down to the data centre. Pick a puzzle that makes you curious and follow it as deep as you like. To find anything, use Search at the top.</p>
              <a className="bts-start" href={ideasHref(START)}>
                <Sparkles size={18} /> Start with this puzzle
              </a>
            </div>
            <div className="bts-hero-pic"><StartHook /></div>
          </section>

          <div className="bts-body">
            <nav className="bts-depthbar" aria-label="How deep behind the screen">
              <small>How deep</small>
              <ol>
                {LAYERS.map((l) => {
                  const built = l.spots.filter((s) => s.ready)
                  return (
                    <li key={l.id}>
                      <button type="button" onClick={() => sections.current[l.id]?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                        <b>{l.name}</b>
                        <span className="bts-dots" aria-label={`${built.filter((s) => visited(progress[s.id])).length} of ${built.length} visited`}>
                          {l.spots.map((s) => (
                            <i key={s.id} className={cls(!s.ready && 'is-coming', visited(progress[s.id]) && 'is-been')} />
                          ))}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
              <p className="bts-mine">
                {beenCount ? (
                  <>
                    You have been behind the screen in <b>{beenCount}</b> places. The dark dots are still to explore.
                  </>
                ) : (
                  <>Your map lights up as you explore.</>
                )}
              </p>
            </nav>

            <main className="bts-layers">
              {LAYERS.map((l) => (
                <section key={l.id} className="bts-layer" ref={(el) => void (sections.current[l.id] = el)}>
                  <header>
                    <h2>{l.name}</h2>
                    <p>{l.about}</p>
                  </header>
                  <div className="bts-grid">
                    {l.spots.map((s) => (
                      <Card key={s.id} spot={s} been={visited(progress[s.id])} />
                    ))}
                  </div>
                </section>
              ))}
            </main>
          </div>
        </>
      )}

    </div>
  )
}
