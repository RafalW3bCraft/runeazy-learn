import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Neural networks: actually training a small network on points it must separate ──
//
// 200 points in two classes, generated the same way every time: XOR (opposite corners share a class) or two
// rings (an inner disc and an outer ring). A network with 0 hidden units is a single neuron, a straight line; with
// 2 or 8 hidden tanh units it can bend its boundary. It is trained by full-batch gradient descent on cross-entropy
// loss with learning rate 0.5 for 50, 500 or 3,000 steps, from fixed starting weights. Accuracy and loss are
// measured on the same 200 points the network learned from.

export interface NnSetup { data: string; hidden: number; steps: number }

export function nnParams(params: Params): NnSetup {
  return {
    data: String(p(params, 'data', 'xor')),
    hidden: Number(p(params, 'hidden', 0)),
    steps: Number(p(params, 'steps', 500)),
  }
}

function lcg(seed: number) {
  let x = seed
  return () => { x = (x * 48271) % 2147483647; return x / 2147483647 }
}

export function dataset(kind: string) {
  const r = lcg(7)
  const pts: { x: number; y: number; c: number }[] = []
  for (let i = 0; i < 200; i++) {
    if (kind === 'rings') {
      const c = i % 2
      const rad = c ? 0.6 + r() * 0.35 : r() * 0.35
      const a = r() * 2 * Math.PI
      pts.push({ x: rad * Math.cos(a), y: rad * Math.sin(a), c })
    } else {
      const x = r() * 2 - 1, y = r() * 2 - 1
      pts.push({ x, y, c: x * y > 0 ? 1 : 0 })
    }
  }
  return pts
}

const cache = new Map<string, { acc: number; loss: number; params: number }>()

export function nnOutcome(s: NnSetup) {
  const key = `${s.data}|${s.hidden}|${s.steps}`
  const hit = cache.get(key)
  if (hit) return { ...hit, ...s }
  const pts = dataset(s.data)
  const r = lcg(11)
  const H = s.hidden
  const sig = (z: number) => 1 / (1 + Math.exp(-z))
  const lr = 0.5
  // weights
  const W1 = Array.from({ length: H }, () => [r() * 2 - 1, r() * 2 - 1])
  const b1 = Array.from({ length: H }, () => 0)
  const W2 = Array.from({ length: H || 2 }, () => r() * 2 - 1)
  let b2 = 0
  const forward = (pt: { x: number; y: number }) => {
    if (!H) return { h: [pt.x, pt.y], out: sig(W2[0] * pt.x + W2[1] * pt.y + b2) }
    const h = W1.map((w, j) => Math.tanh(w[0] * pt.x + w[1] * pt.y + b1[j]))
    return { h, out: sig(h.reduce((a, v, j) => a + v * W2[j], b2)) }
  }
  for (let step = 0; step < s.steps; step++) {
    const gW2 = W2.map(() => 0), gW1 = W1.map(() => [0, 0]), gb1 = b1.map(() => 0)
    let gb2 = 0
    for (const pt of pts) {
      const { h, out } = forward(pt)
      const d = out - pt.c
      gb2 += d
      for (let j = 0; j < W2.length; j++) gW2[j] += d * h[j]
      if (H) for (let j = 0; j < H; j++) {
        const dh = d * W2[j] * (1 - h[j] * h[j])
        gW1[j][0] += dh * pt.x; gW1[j][1] += dh * pt.y; gb1[j] += dh
      }
    }
    const n = pts.length
    b2 -= (lr * gb2) / n
    for (let j = 0; j < W2.length; j++) W2[j] -= (lr * gW2[j]) / n
    if (H) for (let j = 0; j < H; j++) { W1[j][0] -= (lr * gW1[j][0]) / n; W1[j][1] -= (lr * gW1[j][1]) / n; b1[j] -= (lr * gb1[j]) / n }
  }
  let correct = 0, loss = 0
  for (const pt of pts) {
    const { out } = forward(pt)
    if ((out > 0.5 ? 1 : 0) === pt.c) correct++
    loss -= pt.c * Math.log(Math.max(out, 1e-9)) + (1 - pt.c) * Math.log(Math.max(1 - out, 1e-9))
  }
  const res = { acc: Math.round((correct / pts.length) * 1000) / 10, loss: Math.round((loss / pts.length) * 1000) / 1000, params: H ? H * 3 + H + 1 : 3 }
  cache.set(key, res)
  return { ...res, ...s }
}

/** Points flow forward through the layers; the error flows back to adjust the weights. */
export function nnCycle(round: number, ctx: SimContext) {
  const s = nnParams(ctx.params)
  const o = nnOutcome(s)
  ctx.emit({ hops: ['input', 'hidden', 'output'], color: COLORS.request, tag: '200 points forward' })
  ctx.emit({ hops: ['output', 'loss'], color: o.acc > 95 ? COLORS.hit : COLORS.miss, tag: `${o.acc}% right`, delay: 0.5 })
  ctx.emit({ hops: ['loss', 'output', 'hidden', 'input'], color: COLORS.sync, tag: 'gradients back', delay: 0.9 })
  if (round % 2 === 0) ctx.log('loss', `${s.hidden} hidden units, ${s.steps.toLocaleString('en-GB')} steps: accuracy ${o.acc}%, loss ${o.loss}`, o.acc > 95 ? 'ok' : 'warn')
  return 2.6
}

export function nnStats(ctx: SimContext): Stat[] {
  const s = nnParams(ctx.params)
  const o = nnOutcome(s)
  return [
    { node: 'output', label: 'Accuracy', value: `${o.acc}%`, num: o.acc, tone: o.acc > 95 ? 'good' : 'bad' },
    { node: 'loss', label: 'Loss', value: String(o.loss), num: o.loss },
    { node: 'hidden', label: 'Weights', value: String(o.params), num: o.params },
    { node: 'input', label: 'Training steps', value: s.steps.toLocaleString('en-GB'), num: s.steps },
  ]
}

export function nnConfig(ctx: SimContext): ConfigFile[] {
  const s = nnParams(ctx.params)
  const o = nnOutcome(s)
  return [
    { node: 'hidden', path: 'network', text: `inputs: x, y\nhidden: ${s.hidden ? `${s.hidden} tanh units` : 'none (one neuron: a straight line)'}\noutput: 1 sigmoid unit\nweights: ${o.params}` },
    { node: 'loss', path: 'training', text: `data: ${s.data === 'xor' ? 'XOR, 200 points' : 'two rings, 200 points'}\ngradient descent, learning rate 0.5, ${s.steps.toLocaleString('en-GB')} steps\naccuracy ${o.acc}%, cross-entropy loss ${o.loss}` },
  ]
}
