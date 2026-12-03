import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Placing VMs: which host gets each new VM, and what that choice leaves behind ──
//
// 16 identical hosts of 64 cores and 256 GiB each (an assumed size). A fixed, repeatable stream of VM requests
// arrives, one at a time; each is placed on a host with enough free cores and memory (a validator rule, in
// Protean's terms), chosen by one preference: best fit (the host left fullest, Protean's BestFit score: the sum of
// the weighted free resources after placing) or spread (the host left emptiest, Borg's "worst fit"). Ties go to
// the lowest-numbered host. (On this stream first fit happens to place exactly as best fit does, so it is not
// offered.) A request no host can take is turned away. Packing density is Protean's metric:
// allocated cores over the cores of non-empty hosts. Stranded resources are Borg's: free on a host but unusable
// because the other resource is exhausted (here: not enough for the smallest VM shape in the mix). VMs never leave.

export const HOSTS = 16
export const HOST_CORES = 64
export const HOST_GIB = 256
export interface Shape { cores: number; gib: number }
export const MIXES: Record<string, { label: string; shapes: Shape[] }> = {
  general: { label: 'general purpose, 4 GiB a core', shapes: [{ cores: 4, gib: 16 }, { cores: 8, gib: 32 }, { cores: 16, gib: 64 }] },
  mixed: { label: 'mixed: 2, 4 and 8 GiB a core', shapes: [{ cores: 4, gib: 16 }, { cores: 8, gib: 32 }, { cores: 16, gib: 32 }, { cores: 8, gib: 64 }, { cores: 4, gib: 32 }] },
}
export const BIG: Shape = { cores: 64, gib: 256 }
export type Policy = 'best' | 'spread'
export interface PlaceSetup { policy: Policy; mix: string; requests: number }

export function placeParams(params: Params): PlaceSetup {
  return {
    policy: p(params, 'policy', 'best') as Policy,
    mix: String(p(params, 'mix', 'general')),
    requests: Number(p(params, 'requests', 60)),
  }
}

/** The same request stream every time: a small linear congruential generator picks each shape. */
export function requestStream(mix: string, n: number): Shape[] {
  const shapes = (MIXES[mix] ?? MIXES.general).shapes
  let x = 12345
  const out: Shape[] = []
  for (let i = 0; i < n; i++) {
    x = (x * 48271) % 2147483647 // MINSTD: exact in double precision
    out.push(shapes[Math.floor((x / 2147483647) * shapes.length)])
  }
  return out
}

function score(freeC: number, freeG: number, v: Shape) {
  return (freeC - v.cores) / HOST_CORES + (freeG - v.gib) / HOST_GIB
}

export function placeOutcome(s: PlaceSetup) {
  const shapes = (MIXES[s.mix] ?? MIXES.general).shapes
  const cores = Array(HOSTS).fill(HOST_CORES) as number[]
  const gib = Array(HOSTS).fill(HOST_GIB) as number[]
  const count = Array(HOSTS).fill(0) as number[]
  let placed = 0
  let rejected = 0
  let firstReject = -1
  const stream = requestStream(s.mix, s.requests)
  stream.forEach((v, i) => {
    let pick = -1
    for (let h = 0; h < HOSTS; h++) {
      if (cores[h] < v.cores || gib[h] < v.gib) continue
      if (pick < 0) { pick = h; continue }
      const a = score(cores[h], gib[h], v)
      const b = score(cores[pick], gib[pick], v)
      if ((s.policy === 'best' && a < b) || (s.policy === 'spread' && a > b)) pick = h
    }
    if (pick < 0) { rejected++; if (firstReject < 0) firstReject = i + 1; return }
    cores[pick] -= v.cores; gib[pick] -= v.gib; count[pick]++; placed++
  })
  const used = count.filter((c) => c > 0).length
  const empty = HOSTS - used
  const allocCores = HOSTS * HOST_CORES - cores.reduce((a, b) => a + b, 0)
  const allocGib = HOSTS * HOST_GIB - gib.reduce((a, b) => a + b, 0)
  let strandedCores = 0
  let strandedGib = 0
  for (let h = 0; h < HOSTS; h++) {
    const fitsAny = shapes.some((v) => cores[h] >= v.cores && gib[h] >= v.gib)
    if (!fitsAny) { strandedCores += cores[h]; strandedGib += gib[h] }
  }
  return {
    placed, rejected, firstReject, used, empty,
    allocCores, allocGib,
    utilPct: Math.round((allocCores / (HOSTS * HOST_CORES)) * 100),
    densityPct: used ? Math.round((allocCores / (used * HOST_CORES)) * 100) : 0,
    strandedCores, strandedGib,
    bigFits: cores.some((c, h) => c >= BIG.cores && gib[h] >= BIG.gib),
    mostOnHost: Math.max(...count),
    freeCores: cores, freeGib: gib, count,
  }
}

const POLICY = { best: 'best fit', spread: 'spread (worst fit)' }

/** Each request is checked against every host, then sent to the one the preference picks. */
export function placeCycle(round: number, ctx: SimContext) {
  const s = placeParams(ctx.params)
  const o = placeOutcome(s)
  ctx.emit({ hops: ['requests', 'placer'], color: COLORS.request, tag: `${s.requests} VM requests` })
  ctx.emit({ hops: ['placer', 'hostA'], color: COLORS.hit, tag: POLICY[s.policy], delay: 0.5 })
  if (s.policy === 'spread') ctx.emit({ hops: ['placer', 'hostB'], color: COLORS.hit, tag: 'spread over hosts', delay: 0.7 })
  if (o.rejected > 0) {
    ctx.emit({ hops: ['requests', 'placer'], color: COLORS.error, tag: `${o.rejected} turned away`, delay: 1, dropAt: 1, dropTag: 'no host fits' })
    ctx.log('placer', `${o.rejected} of ${s.requests} requests fit no host; first at request ${o.firstReject}`, 'err')
  }
  if (round % 2 === 1) {
    ctx.emit({ hops: ['requests', 'placer', 'empty'], color: o.bigFits ? COLORS.hit : COLORS.error, tag: `64-core VM: ${o.bigFits ? 'fits' : 'no room'}`, delay: 1.4 })
    ctx.log('empty', o.bigFits ? `${o.empty} hosts still empty: a whole-host VM fits` : 'no empty host left: a whole-host VM is turned away', o.bigFits ? 'ok' : 'warn')
  }
  ctx.log('hostA', `${o.used} hosts in use, packing density ${o.densityPct}%, stranded ${o.strandedCores} cores and ${o.strandedGib} GiB`, 'info')
  return 2.6
}

export function placeStats(ctx: SimContext): Stat[] {
  const s = placeParams(ctx.params)
  const o = placeOutcome(s)
  return [
    { node: 'requests', label: 'VMs placed', value: `${o.placed} of ${s.requests}`, num: o.placed },
    { node: 'placer', label: 'Turned away', value: String(o.rejected), num: o.rejected, tone: o.rejected > 0 ? 'bad' : 'good', ...(o.rejected > 0 ? { failure: `${o.rejected} VM requests fit no host` } : {}) },
    { node: 'placer', label: 'First turned away', value: o.firstReject > 0 ? `request ${o.firstReject}` : 'none', num: Math.max(0, o.firstReject) },
    { node: 'hostA', label: 'Hosts in use', value: `${o.used} of ${HOSTS}`, num: o.used },
    { node: 'hostA', label: 'Packing density', value: `${o.densityPct}%`, num: o.densityPct },
    { node: 'hostB', label: 'Stranded cores', value: String(o.strandedCores), num: o.strandedCores, tone: o.strandedCores > 0 ? 'bad' : 'good' },
    { node: 'hostB', label: 'Stranded memory', value: `${o.strandedGib} GiB`, num: o.strandedGib, tone: o.strandedGib > 0 ? 'bad' : 'good' },
    { node: 'empty', label: 'Empty hosts', value: String(o.empty), num: o.empty },
    { node: 'empty', label: 'Room for 64-core VM', value: o.bigFits ? 'yes' : 'no', num: o.bigFits ? 1 : 0, tone: o.bigFits ? 'good' : 'bad' },
    { node: 'hostB', label: 'Most VMs on one host', value: String(o.mostOnHost), num: o.mostOnHost },
  ]
}

export function placeConfig(ctx: SimContext): ConfigFile[] {
  const s = placeParams(ctx.params)
  const o = placeOutcome(s)
  const mix = MIXES[s.mix] ?? MIXES.general
  const rows = o.freeCores.map((c, h) => `host ${String(h + 1).padStart(2)}: ${String(o.count[h]).padStart(2)} VMs, free ${String(c).padStart(2)} cores ${String(o.freeGib[h]).padStart(3)} GiB`)
  return [
    { node: 'placer', path: 'placement', text: `${HOSTS} hosts x ${HOST_CORES} cores, ${HOST_GIB} GiB\nrequests: ${s.requests}, ${mix.label}\nshapes: ${mix.shapes.map((v) => `${v.cores}c/${v.gib}G`).join(', ')}\nrule: fits cores and memory; prefer ${POLICY[s.policy]}` },
    { node: 'hostA', path: 'hosts', text: rows.join('\n') },
    { node: 'hostB', path: 'result', text: `placed ${o.placed}, turned away ${o.rejected}\nutilisation: ${o.allocCores} / ${HOSTS * HOST_CORES} cores = ${o.utilPct}%\npacking density: ${o.allocCores} / (${o.used} x ${HOST_CORES}) = ${o.densityPct}%\nstranded: ${o.strandedCores} cores, ${o.strandedGib} GiB` },
  ]
}
