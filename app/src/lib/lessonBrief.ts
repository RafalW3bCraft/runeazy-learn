import type { Lesson, Params, SimControl, SolveStep } from '@runeazy/learn-engine/types'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import type { PathStep } from './path'
import { sentences, speakable } from './teacher'

export interface LessonBrief {
  title: string
  context: string
  outcome: string
}

const websocket: Record<PathStep, LessonBrief> = {
  learn: {
    title: 'How does a browser learn that something changed?',
    context: 'A shopper leaves an order tracker open while the warehouse ships the order. The browser needs a way to find out without asking for the whole page again.',
    outcome: 'Explain who starts each exchange in polling, server-sent events, and WebSockets.',
  },
  watch: {
    title: 'Follow one shipping update',
    context: 'Order 1042 ships at 12:00:07. Follow that one update to the same browser using polling and then a WebSocket.',
    outcome: 'Explain what causes the wait with polling and how the same update reaches an open WebSocket.',
  },
  try: {
    title: 'Compare update speed and request volume',
    context: 'The shop needs shoppers to see status changes quickly. Start by observing polling, then change the interval and compare that with push.',
    outcome: 'Use the request rate and update delay to explain what the shop gains and gives up with each approach.',
  },
  quiz: {
    title: 'Choose a delivery method for each situation',
    context: 'An order tracker and a multiplayer editor both need fresh data. They may differ in how often updates arrive and who needs to send them.',
    outcome: 'Use those requirements to justify a choice of polling, server-sent events, or WebSockets.',
  },
  real: {
    title: 'How Figma sends edits to collaborators',
    context: 'Several people edit one file at once. Figma needs to deliver each edit to the other open clients and keep the document recoverable.',
    outcome: 'Trace an edit through the multiplayer service and explain why the server tracks connections and records changes.',
  },
  inside: {
    title: 'Find the connections that need an update',
    context: 'A Redis message reaches the app server after an order changes. That server can only write to the sockets it holds.',
    outcome: 'Trace how the app server finds the right sockets for an order and how it notices a connection has stopped responding.',
  },
}

const plain = (text?: string) => speakable(text ?? '')
const sentence = (text?: string) => sentences(plain(text), true)[0] ?? ''
const sentencePair = (text?: string) => sentences(plain(text), true).slice(0, 2).join(' ')
const quote = (text: string) => `“${text}”`
const list = new Intl.ListFormat('en', { type: 'conjunction' })

const genericIdea = /^(overview|worked (calculation|example)|operational (decisions|tradeoffs)|calculation|mechanism|operating the service|model (scope|boundaries|assumptions)|request and resource flow)$/i
const genericEvidence = /^(reading to predict|use the documented mechanism|inspect the local state|follow overview)/i

function parameters(steps?: SolveStep[] | null): Params {
  return Object.assign({}, ...(steps ?? []).flatMap(step => 'set' in step ? [step.set] : []))
}

function readingValue(control: SimControl, value: Params[string]): string {
  if (control.type === 'select') return control.options.find(([key]) => key === value)?.[1] ?? String(value)
  if (typeof value === 'boolean') return value ? 'On' : 'Off'
  return control.type === 'slider' && control.unit ? `${value} ${control.unit}` : String(value)
}

/** The first setting the lesson actually changes. Both readings use the same authored baseline. */
function modelComparison(lesson: Lesson) {
  const controls = lesson.scene.sim?.controls ?? []
  const baseline: Params = { ...Object.fromEntries(controls.map(control => [control.key, control.default])), ...parameters(lesson.tries?.[0]) }
  for (const steps of lesson.tries?.slice(1) ?? []) {
    const changes = parameters(steps)
    const changed = controls.find(control => control.key in changes && changes[control.key] !== baseline[control.key])
    if (changed) return {
      control: changed.label,
      before: readingValue(changed, baseline[changed.key]),
      after: readingValue(changed, changes[changed.key]),
    }
  }
  return undefined
}

/** Build optional context and outcomes from the activity's material. */
export function lessonBrief(lesson: Lesson, step: PathStep): LessonBrief {
  const subject = plain(lesson.meta.title)
  if (lesson.meta.id === 'realtime-websockets') return websocket[step]
  const example = lesson.walkthroughs[0]
  const experiment = lesson.experiments?.[0]
  const view = lesson.inside?.[0]
  const mission = lesson.missions[0]
  const metric = plain(experiment?.watch[0])
  const number = metric ? quote(metric) : 'the recorded reading'
  const model = view?.boxes[0]?.label === 'Operation and observed value' || example?.title === 'The baseline system'
  const modelSubject = lesson.real?.company && lesson.real.company !== 'Teaching models'
    ? `${subject} (${lesson.real.company})`
    : subject
  const compare = model ? modelComparison(lesson) : undefined
  const summary = sentencePair(lesson.meta.summary)
  const ideas = () => ideasOf(lesson).map(idea => plain(idea.term)).filter(term => !genericIdea.test(term))

  switch (step) {
    case 'learn': {
      const concepts = ideas().slice(0, 2)
      const handles = concepts.length ? list.format(concepts.map(quote)) : compare ? quote(compare.control) : number
      return {
        title: subject,
        context: summary,
        outcome: `Explain the problem ${subject} addresses and use ${handles} to describe how it works.`,
      }
    }
    case 'watch': {
      if (compare) return {
        title: `Follow the ${subject} example`,
        context: `In the ${modelSubject} example, ${quote(compare.control)} starts at ${compare.before}. Follow the change to ${compare.after} and compare ${number} at both settings.`,
        outcome: `Compare the ${number} readings in the ${modelSubject} example and explain which input accounts for the difference.`,
      }
      const title = plain(example?.title) || `Follow a ${subject} example`
      return {
        title,
        context: sentencePair(example?.overview?.text) || sentencePair(example?.summary) || `Work through the first ${subject} example in order.`,
        outcome: `Retell the sequence in ${quote(title)} and identify the step that determines the outcome.`,
      }
    }
    case 'try': {
      if (mission) return {
        title: plain(mission.title),
        context: sentencePair(mission.story),
        outcome: `Meet the challenge goal in the ${subject} simulator. ${plain(mission.goal)}`,
      }
      if (compare) return {
        title: `Measure ${metric || subject}`,
        context: `Use the ${modelSubject} simulator to test ${quote(compare.control)}. Take a baseline reading before you apply the changed setting.`,
        outcome: `Predict the ${number} reading, then check whether the ${modelSubject} simulator supports your prediction.`,
      }
      const task = sentence(experiment?.do[0])
      const context = sentence(lesson.guesses?.[0]?.q) || task.replace(/^Press (?:play|run)\.?\s*(?:and\s+)?/i, '')
      return {
        title: metric ? `Watch ${metric} change` : `Test ${subject} in the simulator`,
        context: context ? `Start by observing ${number} in the ${subject} simulator. ${context.charAt(0).toUpperCase() + context.slice(1)}` : `Start with the default ${subject} settings to establish a baseline.`,
        outcome: `Use ${number} to check your prediction and explain what happened in the ${subject} experiment.`,
      }
    }
    case 'quiz': {
      const question = lesson.quiz[0]
      const evidence = sentencePair(question?.evidence?.context)
      const idea = plain(question?.idea)
      const concept = idea && !genericIdea.test(idea) ? quote(idea) : ideas()[0] ? quote(ideas()[0]) : subject
      const setup = sentence(question?.q)
      const context = evidence && !genericEvidence.test(evidence) ? evidence : setup && !setup.endsWith('?') ? setup : ''
      return {
        title: `Check your understanding of ${subject}`,
        context: compare
          ? `The ${modelSubject} quiz gives you two settings for ${quote(compare.control)} and asks you to interpret the resulting ${number} readings.`
          : context || `Apply ${concept} to the first ${subject} question and look for the detail that determines your answer.`,
        outcome: compare
          ? `Calculate or interpret ${number} from the given settings and use the ${modelSubject} model to justify your answers.`
          : `Use ${concept} to justify a ${subject} answer and identify the evidence that would change your decision.`,
      }
    }
    case 'real': {
      const real = lesson.real
      const system = plain(real?.system) || subject
      const reference = real?.company === 'Teaching models'
      const takeaway = sentence(real?.takeaway)
      const exampleName = plain(real?.walk?.title) || system
      return {
        title: reference ? `The documented idea behind ${subject}` : system,
        context: (model && sentencePair(real?.story)) || sentencePair(real?.headline) || sentencePair(real?.story) || summary,
        outcome: model
          ? `Use the ${system} reference to explain what ${number} represents and name one assumption to check before applying the result to a real system.`
          : takeaway && !genericEvidence.test(takeaway)
            ? `After reading the ${system} case, explain the design decision behind this takeaway. ${takeaway}`
            : `Identify a design choice in ${quote(exampleName)} and explain the problem it addresses in ${system}.`,
      }
    }
    case 'inside': {
      const box = plain(view?.boxes[0]?.label)
      const title = plain(view?.title) || `Look inside ${subject}`
      const firstStep = sentencePair(view?.steps[0]?.text)
      return {
        title: model ? `Trace state in ${subject}` : title,
        context: model
          ? `The ${modelSubject} board puts the operation and its ${number} reading side by side. Follow the highlighted state as you step through the view.`
          : firstStep || sentencePair(view?.summary) || summary,
        outcome: model
          ? `Read ${number} on the ${modelSubject} state board and explain how it relates to the operation shown at each step.`
          : `Follow the ${subject} operation in ${quote(title)} and explain how its steps read or change ${box ? quote(box) : 'the state on the board'}.`,
      }
    }
  }
}
