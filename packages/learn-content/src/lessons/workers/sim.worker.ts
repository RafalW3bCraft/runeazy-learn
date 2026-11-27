/// <reference lib="webworker" />
import { labs } from '../labs'
import { createLogSink, describe, evaluate } from '@runeazy/learn-engine/lab/evaluate'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import type { FromWorker, ToWorker } from '@runeazy/learn-engine/sim/protocol'

/** Seconds of wall-clock time between UI updates when nothing urgent is pending. */
const UI_INTERVAL_MS = 120

let engine: SimEngine | null = null
let lessonId = ''
let lastUi = 0
let crashed = false

const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, transfer)

function sendFrame(forceUi = false) {
  if (!engine) return
  const frame = engine.frame()
  const now = performance.now()
  // Terminal output should feel instant; everything else can wait for the next slot.
  const ui = forceUi || now - lastUi >= UI_INTERVAL_MS ? engine.drain() : undefined
  if (ui) lastUi = now
  post({ type: 'frame', frame, ui }, [frame.positions.buffer, frame.colors.buffer, frame.scales.buffer])
}

/** Build the factory that turns the learner's code into the lab's policy object. */
function policyFactory(code: string) {
  const lab = labs[lessonId]
  if (!lab) throw new Error('This lesson has no lab.')
  const sink = createLogSink()
  let printed = 0
  return () => {
    const policy = lab.toPolicy(evaluate(code, lab.exports, sink.console))
    // Anything the code prints while loading goes to the learner's terminal.
    const lines = sink.lines()
    for (const line of lines.slice(printed)) engine?.print(`your code: ${line}`)
    printed = lines.length
    return policy
  }
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data
  if (crashed && msg.type !== 'init') return
  try {
    switch (msg.type) {
      case 'init':
        crashed = false
        lessonId = msg.lessonId
        engine = new SimEngine(msg.scene, msg.seed)
        engine.setInput(msg.input)
        engine.reset()
        sendFrame(true)
        break
      case 'step':
        if (!engine) break
        if (msg.dt > 0) engine.step(msg.dt, msg.input)
        else engine.setInput(msg.input)
        sendFrame()
        break
      case 'reset':
        engine?.setInput(msg.input)
        engine?.reset()
        break
      case 'command':
        engine?.command(msg.id)
        break
      case 'spike':
        engine?.spike()
        break
      case 'policy': {
        if (!engine) break
        let error: string | null
        try {
          error = engine.setPolicy(msg.code === null ? null : policyFactory(msg.code))
        } catch (err) {
          error = describe(err)
        }
        post({ type: 'policy', ok: error === null, error })
        break
      }
    }
  } catch (err) {
    crashed = true
    post({ type: 'crash', message: describe(err) })
  }
}
