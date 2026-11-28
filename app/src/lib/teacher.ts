import { create } from 'zustand'
import type { SceneNode, WalkPacket, Walkthrough } from '@runeazy/learn-engine/types'
import { cameraBridge } from '@runeazy/learn-engine/cameraBridge'
import { getLesson } from '@runeazy/learn-content/lessons'
import { stageLesson } from './path'
import { loadPrefs, savePrefs } from './prefs'
import { extensions } from '../slots/extensions'
import { atEnd, visibleAt, type WalkState } from '@runeazy/learn-engine/lib/walkthrough'
import { screenNow, useAppStore, type AppState } from '../store/useAppStore'

export interface TeacherState {
  on: boolean
  /** The learner wants the captions said aloud (when this build has a voice). */
  voice: boolean
  voiceName: string
  cue: Beat | null
  playing: boolean
  paused: boolean
}

/** The voice this build has (slots/extensions.ts): none by default, when the teacher's captions are read, not said. */
export const teacherVoice = () => extensions().assistant?.voice

const savedVoice = loadPrefs().teacherVoice
const firstVoice = () => {
  const v = teacherVoice()
  if (!v) return ''
  return v.voices.some((option) => option.id === savedVoice) ? savedVoice! : v.defaultVoice
}
export const useTeacher = create<TeacherState>(() => ({
  on: false, voice: true, voiceName: firstVoice(), cue: null, playing: false, paused: false,
}))

export const canSpeak = () => Boolean(teacherVoice()?.available())

export function chooseTeacherVoice(voiceName: TeacherState['voiceName']) {
  useTeacher.setState({ voiceName, voice: true, paused: false })
  savePrefs({ teacherVoice: voiceName })
  replayTeacher()
}

// ── words ────────────────────────────────────────────────────────────────

/** Markdown as it is said: no marks, no code blocks, arrows read as "to". */
export function speakable(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?>/gi, '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/^\s*([-•]|\d+[.)])\s+/gm, '')
    .replace(/\s*(→|->)\s*/g, ' to ')
    .replace(/\s*(←|<-)\s*/g, ' from ')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s*·\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Text cut into sentences, so captions follow along and long text is never one long utterance. */
export function sentences(text: string, includeActions = false): string[] {
  const out: string[] = []
  for (const part of text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)) {
    const s = part.trim()
    // Skip controls mentioned in walkthrough prose unless the action is the lesson.
    if (s && (includeActions || !/^(Press|Click|Tap)\b/.test(s))) out.push(s)
  }
  return out
}

/** What the teacher says as a message sets off: its line in the request log, made into a sentence. */
export function messageWords(packet: WalkPacket, no: number): string {
  const line = speakable(packet.info).replace(/:\s*/, ': ')
  const end = /[.!?]$/.test(line) ? '' : '.'
  const failed = packet.drop ? ' It never arrives.' : ''
  return `Message ${no}. ${line}${end}${failed}`
}

/** What one beat of the tour is: where the walk is, as the teacher sees it. Null when there is nothing to say. */
export interface Beat {
  key: string
  about: string
  text: string
  /** Ids of the parts the camera goes to; empty is the whole system. */
  parts: string[]
}

export function beatOf(walkthrough: Walkthrough, walk: WalkState, unit: 'Step' | 'Scene' = 'Step'): Beat | null {
  const base = `${walkthrough.id}|${walk.example}`
  if (walk.overview) {
    const text = [walkthrough.title + '.', speakable(walkthrough.overview?.text ?? walkthrough.summary)].join(' ')
    return { key: `${base}|overview`, about: 'Overview', text, parts: [] }
  }
  const step = walkthrough.steps[walk.step]
  if (!step) return null
  const packets = step.packets ?? []
  if (walk.moving && packets[walk.sent]) {
    const packet = packets[walk.sent]
    return { key: `${base}|${walk.step}|m${walk.sent}`, about: `Message ${walk.sent + 1}`, text: messageWords(packet, walk.sent + 1), parts: packet.path }
  }
  if (atEnd(walkthrough, walk)) {
    const text = `That is the whole flow. ${speakable(walkthrough.summary)}`
    return { key: `${base}|end`, about: 'Recap', text, parts: [] }
  }
  if (walk.sent === 0) {
    const title = `${unit} ${walk.step + 1}: ${speakable(step.title)}.`
    const parts = step.focus ?? (step.show?.length ? step.show : visibleAt(walkthrough, walk.step))
    return { key: `${base}|${walk.step}|intro`, about: `${unit} ${walk.step + 1}`, text: `${title} ${speakable(step.text)}`, parts }
  }
  return null
}

// ── speaking ─────────────────────────────────────────────────────────────

/** Bumped by every new beat and every stop: whatever an older one still has queued does nothing. */
let turn = 0
let readTimer: ReturnType<typeof setTimeout> | undefined
let sentenceIndex = 0

export const readSeconds = (sentence: string) => Math.max(1.2, sentence.split(/\s+/).length / 3 + 0.4)

function quiet() {
  turn++
  clearTimeout(readTimer)
  teacherVoice()?.stop()
  useTeacher.setState({ playing: false })
}

function say(cue: Beat, speed: number, from = 0) {
  quiet()
  const mine = turn
  const lines = sentences(cue.text, true)
  if (!lines.length) return
  const { voice, voiceName } = useTeacher.getState()
  const speaker = voice ? teacherVoice() : undefined
  useTeacher.setState({ playing: true })

  function advance(i: number) {
    if (mine !== turn) return
    clearTimeout(readTimer)
    if (i >= lines.length) {
      useTeacher.setState({ playing: false })
      return
    }
    sentenceIndex = i
    const line = lines[i]
    let finished = false
    const next = () => {
      if (mine !== turn || finished) return
      finished = true
      advance(i + 1)
    }
    const reading = () => { readTimer = setTimeout(next, readSeconds(line) * 1000 / speed) }
    if (!speaker) return reading()
    // Said aloud; a sentence the voice could not say is shown for its reading time instead.
    speaker.say(line, voiceName, speed).then(next, () => { if (mine === turn && !finished) reading() })
  }
  advance(from)
}

// ── camera ───────────────────────────────────────────────────────────────

let focusTimer: ReturnType<typeof setTimeout> | undefined

/** The camera goes to these parts (all of them when none), unless the learner has taken the view. */
function look(s: AppState, ids: string[]) {
  clearTimeout(focusTimer)
  if (!s.autoFocus) return
  const lesson = getLesson(s.lessonId)
  if (!lesson) return
  const nodes: SceneNode[] = stageLesson(lesson, s.step).scene.nodes
  const picked = ids.length ? nodes.filter((n) => ids.includes(n.id)) : []
  // After the stage has framed the new step itself (FitCamera runs on the next render).
  focusTimer = setTimeout(() => {
    if (!useAppStore.getState().autoFocus) return
    if (picked.length) cameraBridge.focusOn(picked)
    else cameraBridge.fitAll()
  }, 120)
}

// ── the guide ────────────────────────────────────────────────────────────

export function presentTeacherCue(cue: Beat) {
  const previous = useTeacher.getState()
  if (previous.cue?.key === cue.key && previous.cue.text === cue.text) return
  useTeacher.setState({ cue })
  sentenceIndex = 0
  if (!previous.on || previous.paused) return
  const state = useAppStore.getState()
  if (cue.parts.length) look(state, cue.parts)
  say(cue, state.speed)
}

/** Enable at the learner's current position and leave the lesson's Play control in their hands. */
export function startTeacher() {
  useTeacher.setState({ on: true, paused: false })
  replayTeacher()
}

export function stopTeacher() {
  useTeacher.setState({ on: false, paused: false })
  clearTimeout(focusTimer)
  quiet()
}

export function replayTeacher(from = 0) {
  const { cue, on, voice } = useTeacher.getState()
  if (!on || !cue) return
  if (voice) teacherVoice()?.unlock()
  useTeacher.setState({ paused: false })
  say(cue, useAppStore.getState().speed, from)
}

export function toggleTeacherPause() {
  const { playing } = useTeacher.getState()
  if (!playing) return replayTeacher(sentenceIndex)
  quiet()
  useTeacher.setState({ paused: true })
}

export function setTeacherVoice(voice: boolean) {
  const { playing, paused } = useTeacher.getState()
  useTeacher.setState({ voice })
  if (playing) replayTeacher(sentenceIndex)
  else if (voice && !paused) replayTeacher()
}

/** A route change cancels old audio before the next reading step supplies its cue. */
export function runTeacher(): () => void {
  const stop = useAppStore.subscribe((s, before) => {
    if (s.lessonId === before.lessonId && s.step === before.step && s.mode === before.mode
      && s.home === before.home && s.outline === before.outline && s.landing === before.landing) return
    if (s.lessonId === before.lessonId && screenNow(s) === screenNow(before)) return
    clearTimeout(focusTimer)
    if (useTeacher.getState().on) quiet()
    useTeacher.setState({ cue: null })
  })
  return () => {
    stop()
    quiet()
    clearTimeout(focusTimer)
  }
}
