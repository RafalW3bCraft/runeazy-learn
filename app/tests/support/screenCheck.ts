/**
 * The drawing rules of DESIGN.md 10 ("what check.py proves"), ported from design/final/_work/check.py to the app:
 * the browser measures its own rectangles on every screen of the design (MEASURE, run in the page), and judge()
 * turns what it measured into problems. judge() is pure, so tests/screen-check.test.ts proves it on made-up pages;
 * the same test runs it over the 18 screens of the design when a built app and the shot tool are given.
 *
 *  1 regions  no panel (bar, lane, margin, strip, title block, caption, flag line, key line) over a part or a label;
 *             every label, note and card inside the stage's camera rectangle
 *  2 labels   no label, note or narration card over a part; none over another; no message token under a label
 *  3 card     the narration card within 48 px of the message it narrates (unless it stands on the free floor)
 *  4 leaders  every leader 96 px or shorter
 *  5 targets  every control 32 x 32 or more (44 x 44 on a phone), counting a ::before hit area; links inside running
 *             text are exempt (WCAG 2.5.8)
 *  6 text     nothing under 13 px except the lane's brackets; nothing cut by an ellipsis or by its box
 */

export interface Box {
  x: number
  y: number
  w: number
  h: number
  /** What it is, for the report: a part id, a class, or a little of its text. */
  id?: string
}

export interface Measured {
  phone: boolean
  /** The camera rectangle of the stage (labels, notes and the card stay inside it); null where there is no stage. */
  cam: Box | null
  parts: Box[]
  labels: Box[]
  notes: Box[]
  cards: (Box & { side: string })[]
  tokens: Box[]
  panels: Box[]
  simulationButtons: Box[]
  leaders: { x1: number; y1: number; x2: number; y2: number }[]
  /** Controls with the size they offer a finger or a pointer (the larger of the box and an absolute ::before). */
  targets: Box[]
  /** Text smaller than 13 px, with its size. */
  small: { px: number; text: string }[]
  /** Text cut by an ellipsis or by its box. */
  cut: string[]
}

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
const inside = (a: Box, b: Box) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1
const gap = (a: Box, b: Box) =>
  Math.hypot(Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w)), Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h)))

/** The problems on one screen, by rule. An empty list for every rule is a clear screen. */
export function judge(m: Measured): Record<'regions' | 'labels' | 'card' | 'leaders' | 'targets' | 'text', string[]> {
  const out = { regions: [] as string[], labels: [] as string[], card: [] as string[], leaders: [] as string[], targets: [] as string[], text: [] as string[] }
  if (m.panels.some(p => p.id === 'lesson-playback')) out.regions.push('the lesson reserves a separate playback row')
  if (m.simulationButtons.length) {
    const controls = m.panels.filter(p => p.id === 'strip' || p.id === 'ph-ctl' || p.id === 'stage-sim-menu')
    if (m.simulationButtons.length !== 1 || !controls.some(p => inside(m.simulationButtons[0], p)))
      out.regions.push('the active simulation needs one Run or Pause button in its controls')
  }
  const marks = [...m.labels.map((b) => ({ ...b, kind: 'label' })), ...m.notes.map((b) => ({ ...b, kind: 'note' })), ...m.cards.map((b) => ({ ...b, kind: 'card' }))]
  for (const t of [...m.parts.map((b) => ({ ...b, kind: 'part' })), ...marks])
    for (const p of m.panels) if (overlap(t, p) > 2) out.regions.push(`${p.id} over the ${t.kind} ${t.id ?? ''}`.trim())
  if (m.cam) for (const t of marks) if (!inside(t, m.cam)) out.regions.push(`the ${t.kind} ${t.id ?? ''} is outside the stage`.replace('  ', ' '))
  for (const t of marks) for (const p of m.parts) if (overlap(t, p) > 4) out.labels.push(`the ${t.kind} ${t.id ?? ''} is over the part ${p.id ?? ''}`.replace(/\s+/g, ' '))
  for (let i = 0; i < marks.length; i++)
    for (let j = i + 1; j < marks.length; j++) if (overlap(marks[i], marks[j]) > 2) out.labels.push(`the ${marks[i].kind} ${marks[i].id ?? ''} and the ${marks[j].kind} ${marks[j].id ?? ''} overlap`.replace(/\s+/g, ' '))
  for (const t of m.tokens) for (const l of m.labels) if (overlap(t, l) > 4) out.labels.push(`a message under the label ${l.id ?? ''}`.trim())
  for (const c of m.cards) {
    if (c.side === 'floor') continue
    for (const t of m.tokens) {
      const d = Math.round(gap(c, t))
      if (d > 48) out.card.push(`the card is ${d} px from its message`)
    }
  }
  for (const l of m.leaders) {
    const len = Math.round(Math.hypot(l.x2 - l.x1, l.y2 - l.y1))
    if (len > 96) out.leaders.push(`a leader ${len} px long`)
  }
  const need = m.phone ? 44 : 32
  for (const t of m.targets) if (t.w < need - 0.5 || t.h < need - 0.5) out.targets.push(`${t.id ?? 'a control'} is ${Math.round(t.w)} x ${Math.round(t.h)}`)
  for (const s of m.small) out.text.push(`${Math.round(s.px * 10) / 10} px: "${s.text}"`)
  for (const c of m.cut) out.text.push(`cut: "${c}"`)
  for (const k of Object.keys(out) as (keyof typeof out)[]) out[k] = [...new Set(out[k])]
  return out
}

/**
 * Runs in the page (the body of an async function, as the shot tool takes it) and returns a Measured as JSON. It
 * reads the stage engine's own layout (__stage, development builds) for the parts' boxes.
 */
export const MEASURE = String.raw`
await new Promise((r) => setTimeout(r, 300));
const B = (e, id) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, id: id ?? ((e.innerText || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30) || String(e.className.baseVal ?? e.className).split(' ')[0]) } };
const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth };
const Q = (s) => [...document.querySelectorAll(s)].filter(vis);
const phone = innerWidth <= 600;
const simulationButtons = Q('.frame button.is-play, .ph.is-frame button.is-play').filter(e => !e.closest('[inert]')).map((e) => B(e));
const marks = document.querySelector('.stage-marks'); const at = marks ? marks.getBoundingClientRect() : { left: 0, top: 0 };
const st = globalThis.__stage;
const parts = st && marks && vis(marks) ? [...st.parts].map(([id, r]) => ({ id, x: r.x + at.left, y: r.y + at.top, w: r.w, h: r.h })).filter((r) => r.w > 0) : [];
const camEl = Q('.stage-cam')[0];
const labels = Q('.stage-marks > .pl:not(.is-off)').map((e) => B(e, e.dataset.part));
const notes = Q('.stage-marks > .note').map((e) => B(e, e.dataset.part));
const cards = Q(".stage-marks > .ncard[data-on='1']").map((e) => ({ ...B(e, 'card'), side: e.dataset.side || '' }));
const tokens = Q(".walk-token[data-on='1']").map((e) => B(e, 'message'));
const panels = Q('.bar, .lane, .margin, .strip, .tblock, .stage > .cap, .stage-flag, .keyline, .lesson-playback, .ph-top, .ph-lane, .ph-words, .ph-run, .ph-ctl').map((e) => B(e, String(e.className).split(' ')[0]));
panels.push(...Q('.stage-sim-menu[open] > .phone-sim-controls').map(e => B(e, 'stage-sim-menu')));
const leaders = [...document.querySelectorAll('.stage-marks > .leader line')].filter((l) => l.style.visibility !== 'hidden' && l.getAttribute('x1') && (!l.parentElement || l.parentElement.style.visibility !== 'hidden')).map((l) => ({ x1: +l.getAttribute('x1'), y1: +l.getAttribute('y1'), x2: +l.getAttribute('x2'), y2: +l.getAttribute('y2') }));
const targets = [];
for (const e of Q('a[href], button, input, [role=switch], .c-door')) {
  if (e.closest('.cap, .then, .position, .hint, .rs-story, .st-b, .prose, p, li > a, .stage-marks, .lp-page')) continue;
  if (e.matches('a.lnk, a.src-l, input[type=range]')) continue;
  const b = B(e); const be = getComputedStyle(e, '::before'); let w = b.w, h = b.h;
  if (be.content !== 'none' && be.position === 'absolute') { w = Math.max(w, parseFloat(be.width) || 0); h = Math.max(h, parseFloat(be.height) || 0) }
  targets.push({ ...b, w, h, id: e.tagName.toLowerCase() + ' "' + b.id + '"' });
}
const small = []; const seen = new Set(); const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
while ((n = walker.nextNode())) { const el = n.parentElement; if (!el || !n.textContent.trim() || seen.has(el) || !vis(el)) continue; seen.add(el);
  if (el.closest('.group-name, .lp-page .zm, canvas, .sr-only, [aria-hidden=true] .bracket')) continue;
  const fs = parseFloat(getComputedStyle(el).fontSize); const sv = el.closest('svg'); const px = sv && sv.getScreenCTM() ? fs * sv.getScreenCTM().a : fs;
  if (px < 12.5) small.push({ px, text: n.textContent.trim().slice(0, 24) }) }
const cut = [];
for (const e of Q('*')) { const s = getComputedStyle(e);
  if (s.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1 && e.innerText.trim()) cut.push(e.innerText.trim().slice(0, 30));
  else if ((s.overflowX === 'hidden') && e.matches('.btn, .chip, .step, .c-nm, .m-t, .pl-name, .nc-l, .position, .then') && e.scrollWidth > e.clientWidth + 1) cut.push(e.innerText.trim().slice(0, 30)) }
return JSON.stringify({ phone, cam: camEl ? B(camEl, 'stage') : null, parts, labels, notes, cards, tokens, panels, simulationButtons, leaders, targets, small: small.slice(0, 20), cut: [...new Set(cut)].slice(0, 20) });
`

/** Saved progress for the screens that need a returning learner: the home page's (01) and Try it's (03). */
const HOME = {
  'learn-runeazy:progress:v3': JSON.stringify({
    'client-server': { earlier: { complete: true } },
    'http-https': { earlier: { complete: true } },
    'apis-rest': { earlier: { complete: true } },
    dns: { earlier: { complete: true } },
    'scaling-up-out': { earlier: { complete: true } },
    'load-balancer': { ideas: ['overview'] },
    caching: { experiments: [0], earlier: { learn: true }, quiz: { attempts: 1, best: 1, passed: false, last: [true, false, false, false] } },
  }),
  layout: JSON.stringify({ level: 'beginner', last: '/learn/topic/caching/try', entered: true }),
}
const PRACTISE = {
  'learn-runeazy:progress:v3': JSON.stringify({
    caching: { ideas: ['overview', 'cache-aside', 'hit-rate'], examples: [], views: [], real: false, experiments: [0], predictions: { 0: 1 }, missions: [], lab: false, quiz: null },
  }),
}
const PRO = { ...PRACTISE, layout: JSON.stringify({ level: 'professional', entered: true }) }
const wait = (ms: number) => `await new Promise((r) => setTimeout(r, ${ms}));`
/** Try it after a guess: the experiment set up and watched for a while (03, 12). */
const WATCH = `dispatchEvent(new KeyboardEvent('keydown', { key: '1' })); ${wait(3000)} __store.getState().setParam('cacheSize', 40); ${wait(9000)}`
/** The Sandbox with the cache shrunk and then a rush (14). */
const SANDBOX = `__store.getState().openSandbox(); ${wait(2000)} __store.getState().setParam('cacheSize', 40); ${wait(5000)} __store.getState().setPreset('rps', 10, 'Rush hour'); ${wait(8000)}`
/** The quiz with question 2 answered and question 3 tried (05). */
const QUIZ = `const k = (x) => dispatchEvent(new KeyboardEvent('keydown', { key: x, bubbles: true })); k('2'); ${wait(400)} document.querySelector('.tblock .is-next')?.click(); ${wait(600)} k('3'); ${wait(400)} k('2'); ${wait(400)}`

export interface ScreenSpec {
  /** The mock-up it is drawn after (design/final/<mock>.html). */
  mock: string
  route: string
  sizes: [number, number][]
  storage?: Record<string, string>
  /** Run in the page before measuring. */
  js?: string
  fresh?: boolean
  /** The sheet: paper (light, the default) or blueprint (dark). */
  theme?: 'light' | 'dark'
}

const WIDE: [number, number][] = [
  [1440, 900],
  [1280, 720],
]
/** The 18 screens of the design at the sizes their mock-ups are drawn for (check.py's list). */
export const SCREENS: ScreenSpec[] = [
  { mock: '01-home', route: '/learn', sizes: WIDE, storage: HOME },
  { mock: '01-home-first', route: '/learn', sizes: [[1440, 900]], storage: { layout: JSON.stringify({ entered: true }) } },
  { mock: '02-understand', route: '/learn/topic/caching/ideas', sizes: WIDE },
  { mock: '03-practise', route: '/learn/topic/caching/try', sizes: WIDE, storage: PRACTISE, js: WATCH },
  { mock: '03-predict', route: '/learn/topic/caching/try', sizes: WIDE, storage: PRACTISE },
  { mock: '04-deeper', route: '/learn/topic/caching/inside/cache-aside/3', sizes: WIDE },
  { mock: '05-quiz', route: '/learn/topic/caching/quiz', sizes: WIDE, js: QUIZ },
  { mock: '05-quiz-no-replay', route: '/learn/topic/dns/quiz', sizes: WIDE },
  { mock: '06-phone-practise', route: '/learn/topic/caching/try', sizes: [[390, 844]], storage: PRACTISE },
  { mock: '08-blueprint', route: '/learn/topic/caching/try', sizes: [[1440, 900]], storage: PRACTISE, js: WATCH, theme: 'dark' },
  { mock: '07-landing', route: '/welcome', sizes: [[1440, 900]], fresh: true },
  { mock: '10-example', route: '/learn/topic/caching/examples/cache-stampede/2', sizes: WIDE },
  { mock: '11-phone-home', route: '/learn', sizes: [[390, 844]], storage: HOME },
  { mock: '12-professional', route: '/learn/topic/caching/try', sizes: WIDE, storage: PRO, js: WATCH },
  { mock: '13-outline', route: '/learn/topic/caching', sizes: WIDE, storage: PRO },
  { mock: '14-sandbox', route: '/learn/topic/caching/try', sizes: WIDE, storage: PRO, js: SANDBOX },
  { mock: '15-real-system', route: '/learn/topic/caching/real/3', sizes: [...WIDE, [390, 844]] },
  { mock: '16-by-company', route: '/real-systems', sizes: [[1440, 900]], storage: HOME },
  { mock: '17-canvas', route: '/design-canvas', sizes: WIDE },
  { mock: '18-load-balancer', route: '/learn/topic/load-balancer/try', sizes: [[1280, 720], [390, 844]] },
]
