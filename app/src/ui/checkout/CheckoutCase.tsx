import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Boxes, Check, CheckCheck, CircleCheck, FlaskConical, GitFork, Layers3, Lightbulb, ListChecks, Moon, Sun, X } from 'lucide-react'
import { Idea } from './Idea'
import { Examples } from './Examples'
import { TryIt, QuizIt } from './Practice'
import { RealSystem, Inside } from './Systems'
import './studio.css'

const views = [
  { id:'idea', label:'Idea', icon: Lightbulb, title:'Read a counter. Find the rate.', prompt:'Use three readings from the cart service to work out how fast requests are arriving.', outcome:'Calculate a request rate from two counter readings and the time between them.', path:'ideas/overview' },
  { id:'examples', label:'Examples', icon: Layers3, title:'Follow a slow cart request.', prompt:'Walk through one trace and find the operation that holds up checkout.', outcome:'Read a trace waterfall and identify the span that contributes most to checkout latency.', path:'examples' },
  { id:'try-it', label:'Try It', icon: FlaskConical, title:'Keep the traces that matter.', prompt:'Compare sampling policies on the same batch of 100 requests. Can you keep all four slow traces?', outcome:'Compare how each sampling policy affects the traces you keep and the slow requests you can investigate.', path:'try' },
  { id:'quiz-it', label:'Quiz It', icon: ListChecks, title:'What does the evidence tell you?', prompt:'Make two incident decisions using latency readings and a sampled trace.', outcome:'Use the latency distribution and sample size to justify your incident decisions.', path:'quiz' },
  { id:'real-system', label:'Real System', icon: Boxes, title:'How Twitter traced a request.', prompt:'Follow a sampled request through the original Zipkin architecture.', outcome:'Explain where Zipkin sends spans for storage and where it goes to retrieve them.', path:'real' },
  { id:'inside', label:'Inside', icon: GitFork, title:'Build a trace from loose spans.', prompt:'Join records by their IDs and see what happens when the parent arrives last.', outcome:'Connect spans using their parent IDs even when they arrive out of order.', path:'inside' },
] as const

type ViewId = typeof views[number]['id']
const previewKey = 'runeazy:prototype:observability:v1'
const studyKey = 'runeazy:checkout-study:v1'
const lesson = '/learn/topic/observability/'
const isView = (id: unknown): id is ViewId => views.some(v => v.id === id)
const currentView = (): ViewId => {
  const id = window.location.hash.slice(1)
  return isView(id) ? id : 'idea'
}
function savedProgress(key: string): ViewId[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? [...new Set(saved.filter(isView))] : []
  } catch { return [] }
}

// Return to the original lesson step even after the learner explores another case activity.
function returnPath(path: string) {
  const from = new URLSearchParams(location.search).get('from')
  if (from && /^\/learn\/topic\/observability\/(?:ideas|examples|try|quiz|real|inside)(?:\/[\w-]+){0,2}$/.test(from)) return from
  return lesson + path
}

function Brand() {
  return <a className="brand" href="/learn" aria-label="RunEazy Learn home">
    <svg className="mark" viewBox="0 0 26 26" aria-hidden="true"><rect width="26" height="26" rx="3" fill="var(--signal)"/><path d="M13 5.2 20 9.2v7.6l-7 4-7-4V9.2z" fill="var(--tile)" stroke="var(--on-signal)" strokeWidth="1.4"/><path d="m6 9.2 7 4 7-4m-7 4v7.6" fill="none" stroke="var(--on-signal)" strokeWidth="1.4"/></svg>
    <b>RunEazy</b>
  </a>
}

const sections = [['Learn', '/learn'], ['Tools', '/tools'], ['Internals', '/internals'], ['Build a cloud', '/build-a-cloud']]

export default function CheckoutCase({ preview = false }: { preview?: boolean }) {
  const key = preview ? previewKey : studyKey
  const themeKey = preview ? 'runeazy:prototype:theme' : 'theme'
  const [active, setActive] = useState(currentView)
  const [light, setLight] = useState(() => document.documentElement.dataset.theme === 'light')
  const [completed, setCompleted] = useState(() => savedProgress(key))
  const dialog = useRef<HTMLDialogElement>(null)
  const activityHeading = useRef<HTMLHeadingElement>(null)
  const focusActivity = useRef(false)
  useEffect(() => {
    const update = () => {
      const next = currentView()
      if (window.location.hash && window.location.hash !== '#' + next) history.replaceState(null, '', '#' + next)
      setActive(next)
    }
    update()
    window.addEventListener('hashchange',update)
    return () => window.removeEventListener('hashchange',update)
  }, [])
  useEffect(() => {
    const view = views.find(v => v.id === active)!
    document.title = view.label + ' · Checkout investigation · RunEazy'
    if (focusActivity.current) {
      activityHeading.current?.focus()
      focusActivity.current = false
    }
  }, [active])
  const complete = useCallback((id: ViewId) => {
    setCompleted(previous => previous.includes(id) ? previous : [...previous,id])
  }, [])
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(completed)) } catch { /* Browsing without storage keeps progress in memory. */ }
  }, [completed, key])
  const index = views.findIndex(v => v.id === active)
  const view = views[index]
  const next = views[index+1]
  const previous = views[index-1]
  const finished = completed.includes(active)
  function follow(e: MouseEvent<HTMLAnchorElement>, focusHeading = true) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const id = e.currentTarget.hash.slice(1)
    if (!isView(id)) return
    e.preventDefault()
    dialog.current?.close()
    if (active === id) {
      if (focusHeading) activityHeading.current?.focus()
      return
    }
    focusActivity.current = focusHeading
    history.pushState(null, '', '#' + id)
    setActive(id)
  }
  function switchTheme() {
    const next = light ? 'dark' : 'light'
    document.documentElement.dataset.theme = next
    document.documentElement.classList.toggle('dark', next === 'dark') // shadcn's dark mode
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#0a0b12' : '#f5f6fa')
    try { localStorage.setItem(themeKey, next) } catch { /* Session-only preview. */ }
    setLight(!light)
  }
  return <>
    <a href="#lesson-views" className="skip-link" onClick={e=>{e.preventDefault(); document.querySelector<HTMLAnchorElement>('.mode-nav [aria-current]')?.focus()}}>Skip to lesson activities</a>
    <header className="bar"><Brand/>
      <nav className="bar-nav" aria-label="Sections">{sections.map(([label, href]) => <a key={href} href={href} className={href==='/learn' ? 'is-here' : undefined}>{label}</a>)}</nav>
      <div className="preview-links">{preview && <span className="preview-label">Prototype</span>}<a href={returnPath(view.path)}>Back to topic <ArrowUpRight size={14}/></a>
        <button className="icon-button" type="button" onClick={switchTheme} aria-label={'Switch to '+(light?'dark':'light')+' theme'}>{light?<Moon size={16}/>:<Sun size={16}/>}</button>
      </div>
    </header>
    <main className="studio-main">
      <div className="topic-lane">
        <h1>{preview ? 'Metrics, logs and traces' : 'Investigate a slow checkout'}</h1>
        <nav id="lesson-views" className="mode-nav" aria-label="Lesson activities">{views.map(v=><a key={v.id} href={'#'+v.id} onClick={e=>follow(e,false)} aria-current={active===v.id?'page':undefined}>
          {v.label}{completed.includes(v.id) && <Check size={13} aria-label="completed"/>}
        </a>)}</nav>
        <button type="button" className="progress-card" aria-label={`Review lesson progress: ${completed.length} of 6 activities complete`} onClick={()=>dialog.current?.showModal()}>
          <span className="progress-meter" aria-hidden="true">{views.map(v=><i key={v.id} className={completed.includes(v.id) ? 'filled' : ''}/>)}</span>
          <span><b>{completed.length} of 6</b> done</span>
        </button>
      </div>
      <h2 className="activity-title" id="activity-title" tabIndex={-1} ref={activityHeading}>{view.title}</h2>
      <div className="activity-body" role="region" aria-labelledby="activity-title">
        <section aria-label="Idea activity" hidden={active!=='idea'}><Idea active={active==='idea'} onComplete={()=>complete('idea')}/></section>
        <section aria-label="Examples activity" hidden={active!=='examples'}><Examples active={active==='examples'} onComplete={()=>complete('examples')}/></section>
        <section aria-label="Try It activity" hidden={active!=='try-it'}><TryIt active={active==='try-it'} onComplete={()=>complete('try-it')}/></section>
        <section aria-label="Quiz It activity" hidden={active!=='quiz-it'}><QuizIt onComplete={()=>complete('quiz-it')}/></section>
        <section aria-label="Real System activity" hidden={active!=='real-system'}><RealSystem onComplete={()=>complete('real-system')}/></section>
        <section aria-label="Inside activity" hidden={active!=='inside'}><Inside active={active==='inside'} onComplete={()=>complete('inside')}/></section>
      </div>
      <details key={active} className="activity-brief">
        <summary>Context and outcome</summary>
        <p><strong>Context</strong> {view.prompt}</p>
        <p><strong>What you’ll be able to do</strong> {view.outcome}</p>
      </details>
      <footer className="lesson-footer">
        <div className="footer-context">{finished && <CircleCheck size={17}/>}<span aria-live="polite">{finished ? view.label+' complete' : view.label+' · Activity '+(index+1)+' of 6'}</span></div>
        <div className="footer-nav">{previous && <a className="back-link" href={'#'+previous.id} onClick={follow}><ArrowLeft size={15}/>{previous.label}</a>}
          {next ? <a className="primary-button continue" href={'#'+next.id} onClick={follow}>Next: {next.label} <ArrowRight size={16}/></a>
            : <button type="button" className="primary-button continue" onClick={()=>dialog.current?.showModal()}>Review lesson <CheckCheck size={17}/></button>}
        </div>
      </footer>
    </main>
    <dialog className="progress-dialog" ref={dialog} aria-labelledby="progress-title" onClick={e=>{if(e.target===e.currentTarget) dialog.current?.close()}}>
      <div><div className="dialog-top"><BookOpen size={22}/><button type="button" className="icon-button" aria-label="Close progress" onClick={()=>dialog.current?.close()}><X size={20}/></button></div>
      <h2 id="progress-title">{completed.length===6 ? (preview ? 'Lesson complete' : 'Investigation complete') : 'Your progress'}</h2>
      <p>{completed.length} of 6 activities complete in {preview ? 'this design preview' : 'the checkout investigation'}.</p>
      <ul>{views.map(v=><li key={v.id}><a href={'#'+v.id} onClick={follow}><v.icon size={17}/><span>{v.label}</span><span>{completed.includes(v.id)?'Complete':'Explore'}</span>{completed.includes(v.id)?<CircleCheck size={16}/>:<ArrowDownRight size={16}/>}</a></li>)}</ul></div>
    </dialog>
  </>
}
