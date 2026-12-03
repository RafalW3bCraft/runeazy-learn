import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Inside a data centre: the power path from the grid to the servers ──
//
// Facebook's Prineville data center (2011, Open Compute Project). Losses in a traditional power path, from Facebook's
// engineering post: medium-voltage transformer 2%, centralised UPS (AC to DC to AC) 6% to 12%, PDU 480V to 208V 3%,
// server power supply 10% (90% efficient): 21% to 27% in total. Prineville removed the central UPS and PDUs, fed
// servers 277VAC, and used 94.5% efficient power supplies: 7.5% in total. Backup: 48VDC standby battery cabinets give
// 45 seconds at full load; diesel generators, one per main switchboard (block redundant), take over for longer
// outages. PUE: 1.07 at full load for Prineville against 1.5 for a typical data center (same post).

export const DESIGNS: Record<string, { label: string; loss: number; pue: number; steps: string }> = {
  trad_best: { label: 'Traditional, efficient UPS', loss: 21, pue: 1.5, steps: 'transformer 2% + UPS 6% + PDU 3% + power supply 10%' },
  trad_typical: { label: 'Traditional, lossy UPS', loss: 27, pue: 1.5, steps: 'transformer 2% + UPS 12% + PDU 3% + power supply 10%' },
  ocp: { label: 'Open Compute (Prineville)', loss: 7.5, pue: 1.07, steps: 'transformer 2% + 277V power supply 5.5%' },
}
export const BATTERY_SECONDS = 45
export interface DcpSetup { design: string; it: number; grid: string }

export function dcpParams(params: Params): DcpSetup {
  return { design: String(p(params, 'design', 'trad_typical')), it: Number(p(params, 'it', 1000)), grid: String(p(params, 'grid', 'on')) }
}

export function dcpOutcome(s: DcpSetup) {
  const d = DESIGNS[s.design] ?? DESIGNS.trad_typical
  const drawn = s.it / (1 - d.loss / 100)
  const facility = s.it * d.pue
  const powered = s.grid !== 'genfail'
  return {
    d, drawn: Math.round(drawn), lost: Math.round(drawn - s.it), facility: Math.round(facility),
    overhead: Math.round(facility - s.it), powered,
    source: s.grid === 'on' ? 'grid' : s.grid === 'gens' ? 'generators' : 'batteries, then nothing',
  }
}

/** Power flows grid → switchboard → (UPS) → racks; in an outage, batteries bridge to the generators. */
export function dcpCycle(round: number, ctx: SimContext) {
  const s = dcpParams(ctx.params)
  const o = dcpOutcome(s)
  const out = s.grid !== 'on'
  ctx.emit({ hops: [out ? 'generators' : 'grid', 'switchboard'], color: out ? (o.powered ? COLORS.miss : COLORS.error) : COLORS.request, tag: out ? (o.powered ? 'generator power' : 'generator failed') : `${o.drawn.toLocaleString('en-GB')} kW` })
  ctx.emit({ hops: ['switchboard', 'racks'], color: o.powered ? COLORS.hit : COLORS.error, tag: o.powered ? `${s.it.toLocaleString('en-GB')} kW to servers` : `45 s on battery, then off`, delay: 0.5, ...(o.powered ? {} : { dropAt: 1, dropTag: 'servers down' }) })
  ctx.emit({ hops: ['racks', 'cooling'], color: COLORS.sync, tag: 'heat out', delay: 0.9 })
  if (round % 2 === 0) ctx.log('switchboard', out ? (o.powered ? `grid lost: batteries carry the racks for up to ${BATTERY_SECONDS} s until the generators take over` : `grid lost and this switchboard's generator failed: batteries last ${BATTERY_SECONDS} s, then its servers go down`) : `${o.d.label}: ${o.lost} kW of ${o.drawn} kW lost in conversion`, out ? (o.powered ? 'warn' : 'err') : 'info')
  return 2.4
}

export function dcpStats(ctx: SimContext): Stat[] {
  const s = dcpParams(ctx.params)
  const o = dcpOutcome(s)
  return [
    { node: 'switchboard', label: 'Lost in conversion (kW)', value: String(o.lost), num: o.lost, tone: o.d.loss > 10 ? 'bad' : 'good' },
    { node: 'grid', label: 'Drawn for the servers (kW)', value: String(o.drawn), num: o.drawn },
    { node: 'cooling', label: 'PUE', value: o.d.pue.toFixed(2), num: o.d.pue },
    { node: 'racks', label: 'Server load (kW)', value: String(s.it), num: s.it },
    { node: 'racks', label: 'Servers powered', value: o.powered ? 'yes' : 'no', num: o.powered ? 1 : 0, tone: o.powered ? 'good' : 'bad', ...(o.powered ? {} : { failure: 'the generator for this switchboard did not take over' }) },
  ]
}

export function dcpConfig(ctx: SimContext): ConfigFile[] {
  const s = dcpParams(ctx.params)
  const o = dcpOutcome(s)
  return [
    { node: 'switchboard', path: 'power path', text: `${o.d.label}\nlosses: ${o.d.steps} = ${o.d.loss}%\n${s.it} kW for servers / (1 - ${o.d.loss / 100}) = ${o.drawn} kW drawn` },
    { node: 'generators', path: 'backup', text: `48V battery cabinets: ${BATTERY_SECONDS} s at full load (Open Compute spec)\ndiesel generators: one per main switchboard\nnow running on: ${o.source}` },
  ]
}
