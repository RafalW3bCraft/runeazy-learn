import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A and B power to a rack: either circuit must carry the whole rack alone ──
//
// Equinix, Secure Cabinet with kVA-Based Power (docs.equinix.com, read 2026-12-07): a redundant power circuit pair is a
// matching pair of circuits (voltage and amperage) fed by diverse UPS systems; "You have the option to spread the
// power load across both circuits in the redundant power circuit pair, but the load must not exceed the capacity of a
// single circuit. This ensures that a single circuit can carry the full load in case of a circuit failure." The
// maximum allowable draw on one circuit, the Circuit-Usable kVA, is 80% of the circuit size for 120/208 V circuits in
// the Americas and 100% for 240/415 V circuits, in EMEA and in APAC. A draw cap in kVA limits the total draw; the
// installed capacity of all primary circuits should not exceed twice the draw cap; the Cabinet Rating also indicates
// the cooling resources the cabinet needs. Equinix, Power: usable power per circuit, 208 V 30 A single phase 4.99 kVA,
// 230 V 32 A single phase 7.36 kVA, 400 V 16 A three phase 11.09 kVA. Equinix, Customer Installation Guidelines: IT
// equipment is about 70% of the energy its data centres use, global annual PUE 1.42 as of December 2023.
// Data Center Knowledge, Design Tips for the Dual Powered Data Center (Brandon Perryman): each dual-corded server's
// load is shared by the A and B circuits; when B fails, A delivers twice the power; 16 servers at 2 A on a 20 A A-B
// pair put 32 A on the A circuit and the breaker trips and the servers go down.
//
// Simplifications, all this example's: every server draws 0.5 kVA, split exactly in half between its two power
// supplies; power factor 1, so kVA and kW are the same number; a circuit whose load is above its Circuit-Usable kVA
// trips at once (a real breaker's trip time depends on how far over its rating it is, and a draw between 80% and 100%
// of a 208 V breaker breaks Equinix's rule without tripping); the start-up surge, three-phase balancing and the draw
// cap contract are described, not modelled; cooling is the facility's yearly PUE applied to the power the servers draw.

export const CBPOWER_SERVER_KVA = 0.5
export const CBPOWER_PUE = 1.42
export const CBPOWER_CIRCUITS: Record<string, { label: string; volts: string; amps: number; phase: string; raw: number; share: number; usable: number }> = {
  c208: { label: '208 V 30 A, single phase', volts: '208 V', amps: 30, phase: 'single phase', raw: 6.24, share: 80, usable: 4.99 },
  c230: { label: '230 V 32 A, single phase', volts: '230 V', amps: 32, phase: 'single phase', raw: 7.36, share: 100, usable: 7.36 },
  c400: { label: '400 V 16 A, three phase', volts: '400 V', amps: 16, phase: 'three phase', raw: 11.09, share: 100, usable: 11.09 },
}
export interface CbpowerSetup { servers: number; circuit: string; bFails: boolean }

const r2 = (n: number) => Math.round(n * 100) / 100

export function cbpowerParams(params: Params): CbpowerSetup {
  const c = String(p(params, 'circuit', 'c208'))
  const f: unknown = p(params, 'bFails', false)
  return { servers: Number(p(params, 'servers', 8)), circuit: CBPOWER_CIRCUITS[c] ? c : 'c208', bFails: f === true || f === 'true' }
}

export function cbpowerOutcome(s: CbpowerSetup) {
  const c = CBPOWER_CIRCUITS[s.circuit]
  const draw = r2(s.servers * CBPOWER_SERVER_KVA)
  const survives = draw <= c.usable
  let loadA: number
  let loadB: number
  let tripped: 'none' | 'A' | 'both'
  if (!s.bFails) {
    const half = r2(draw / 2)
    tripped = half > c.usable ? 'both' : 'none'
    loadA = tripped === 'none' ? half : 0
    loadB = loadA
  } else {
    tripped = survives ? 'none' : 'A'
    loadA = survives ? draw : 0
    loadB = 0
  }
  const running = tripped === 'none' ? s.servers : 0
  const heat = r2(running * CBPOWER_SERVER_KVA)
  return {
    ...s,
    c,
    draw,
    survives,
    spare: r2(c.usable - draw),
    loadA,
    loadB,
    tripped,
    running,
    heat,
    overhead: r2(heat * (CBPOWER_PUE - 1)),
    /** The load circuit A would have to take if B failed now. */
    wouldTake: draw,
  }
}

/** Power flows from both UPS systems through the rack PDUs to the servers, and leaves as heat. */
export function cbpowerCycle(round: number, ctx: SimContext) {
  const s = cbpowerParams(ctx.params)
  const o = cbpowerOutcome(s)
  if (o.tripped === 'none') {
    ctx.emit({ hops: ['upsa', 'rack'], color: COLORS.request, tag: `A: ${o.loadA} kVA` })
    if (s.bFails) ctx.emit({ hops: ['upsb', 'rack'], color: COLORS.error, tag: 'B: no power', dropAt: 0.5, dropTag: 'circuit B down', delay: 0.2 })
    else ctx.emit({ hops: ['upsb', 'rack'], color: COLORS.sync, tag: `B: ${o.loadB} kVA`, delay: 0.2 })
    ctx.emit({ hops: ['rack', 'servers'], color: COLORS.hit, tag: `${o.draw} kVA to ${s.servers} servers`, delay: 0.7 })
    ctx.emit({ hops: ['servers', 'cooling'], color: COLORS.miss, tag: `${o.heat} kW of heat`, delay: 1.2 })
    if (round % 2 === 0) {
      ctx.log('rack', s.bFails
        ? `circuit B failed: circuit A carries all ${o.draw} kVA of ${o.c.usable} usable`
        : `each circuit carries ${o.loadA} kVA; alone, one would carry ${o.draw} of ${o.c.usable} kVA: ${o.survives ? 'survives' : 'would trip'}`, o.survives ? 'ok' : 'warn')
    }
  } else {
    ctx.emit({ hops: ['upsa', 'rack'], color: COLORS.error, tag: `A: ${o.wouldTake} kVA`, dropAt: 0.6, dropTag: 'breaker trips' })
    if (o.tripped === 'both') ctx.emit({ hops: ['upsb', 'rack'], color: COLORS.error, tag: `B: ${r2(o.draw / 2)} kVA`, dropAt: 0.6, dropTag: 'breaker trips', delay: 0.2 })
    else ctx.emit({ hops: ['upsb', 'rack'], color: COLORS.error, tag: 'B: no power', dropAt: 0.5, dropTag: 'circuit B down', delay: 0.2 })
    if (round % 2 === 0) {
      ctx.log('upsa', `circuit A asked for ${o.tripped === 'both' ? r2(o.draw / 2) : o.draw} kVA, usable ${o.c.usable}: breaker trips`, 'err')
      ctx.log('servers', `all ${s.servers} servers lose power`, 'err')
    }
  }
  return 2.4
}

export function cbpowerStats(ctx: SimContext): Stat[] {
  const s = cbpowerParams(ctx.params)
  const o = cbpowerOutcome(s)
  const down = o.tripped !== 'none'
  return [
    { node: 'upsa', label: 'Load on circuit A', value: `${o.loadA} kVA`, num: o.loadA, tone: down ? 'bad' : 'neutral' },
    { node: 'upsa', label: 'Circuit A breaker', value: down ? 'tripped' : 'closed', num: Number(!down), tone: down ? 'bad' : 'good', failure: down ? 'Circuit A breaker tripped: the rack is dark' : undefined },
    { node: 'upsb', label: 'Load on circuit B', value: `${o.loadB} kVA`, num: o.loadB },
    { node: 'upsb', label: 'Circuit B', value: s.bFails ? 'failed' : o.tripped === 'both' ? 'tripped' : 'up', tone: s.bFails || o.tripped === 'both' ? 'bad' : 'good' },
    { node: 'rack', label: 'Usable per circuit', value: `${o.c.usable} kVA`, num: o.c.usable },
    { node: 'rack', label: 'Survives losing a circuit', value: o.survives ? 'Yes' : 'No', num: Number(o.survives), tone: o.survives ? 'good' : 'bad' },
    { node: 'rack', label: 'Spare on one circuit', value: `${o.spare} kVA`, num: o.spare, tone: o.spare >= 0 ? 'good' : 'bad' },
    { node: 'servers', label: 'Rack draw', value: `${o.draw} kVA`, num: o.draw },
    { node: 'servers', label: 'Servers running', value: String(o.running), num: o.running, tone: o.running === s.servers ? 'good' : 'bad' },
    { node: 'cooling', label: 'Heat to remove', value: `${o.heat} kW`, num: o.heat },
    { node: 'cooling', label: 'Cooling and losses', value: `${o.overhead} kW`, num: o.overhead },
  ]
}

export function cbpowerConfig(ctx: SimContext): ConfigFile[] {
  const s = cbpowerParams(ctx.params)
  const o = cbpowerOutcome(s)
  return [{
    node: 'rack',
    path: 'circuit pair',
    text: [
      `A and B: ${o.c.label}, fed by diverse UPS systems`,
      `size: ${o.c.raw} kVA; usable: ${o.c.share}% = ${o.c.usable} kVA each`,
      `rule: total load <= one circuit's ${o.c.usable} kVA`,
      `rack: ${s.servers} x ${CBPOWER_SERVER_KVA} kVA = ${o.draw} kVA: ${o.survives ? 'within the rule' : `${r2(-o.spare)} kVA over`}`,
    ].join('\n'),
  }, {
    node: 'cooling',
    path: 'this example',
    text: [
      `servers running: ${o.running} of ${s.servers}`,
      `heat: ${o.heat} kW (power factor taken as 1)`,
      `cooling and losses at PUE ${CBPOWER_PUE}: ${o.overhead} kW`,
    ].join('\n'),
  }]
}
