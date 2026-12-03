import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── AI power and cooling: from servers to racks to the whole facility ──
//
// Each server is an NVIDIA DGX H100: 8 GPUs and 10.2 kW maximum (its power specification); each H100 is 700 W of
// that (Llama 3 ran them at 700 W TDP). Servers go into racks with a power budget: 30 kW, what Meta's 2022 Open Rack
// v3 power shelves support, or 140 kW, Meta's liquid-cooled ORv3 high-power rack for Catalina (2024). Facility power
// is IT power times PUE, total facility energy over IT energy: 1.09 is Google's 2025 fleet average and 1.54 the
// global average of the Uptime Institute's 2025 survey, as Google quotes it. Every watt the servers draw becomes heat
// that the cooling must remove. Servers are assumed to run at their maximum the whole time; network switches,
// storage and power-delivery losses inside the rack are not counted separately.

export const SERVER_KW = 10.2
export const GPU_W = 700
export const GPUS_PER_SERVER = 8
export interface Rack { label: string; kw: number; cooling: string }
export const RACKS: Record<string, Rack> = {
  r30: { label: '30 kW rack (ORv3, 2022)', kw: 30, cooling: '' },
  r140: { label: '140 kW rack (ORv3 HPR, 2024)', kw: 140, cooling: 'liquid' },
}
export interface PowerSetup { gpus: number; rack: string; perRack: number; pue: number }

export function powerParams(params: Params): PowerSetup {
  return {
    gpus: Number(p(params, 'gpus', 16384)),
    rack: String(p(params, 'rack', 'r30')),
    perRack: Number(p(params, 'perRack', 2)),
    pue: Number(p(params, 'pue', 1.09)),
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function powerOutcome(s: PowerSetup) {
  const rack = RACKS[s.rack] ?? RACKS.r30
  const servers = Math.ceil(s.gpus / GPUS_PER_SERVER)
  const rackKw = r1(s.perRack * SERVER_KW)
  const fits = rackKw <= rack.kw
  const maxPerRack = Math.floor(rack.kw / SERVER_KW)
  const racks = Math.ceil(servers / s.perRack)
  const itMw = (servers * SERVER_KW) / 1000
  const facilityMw = itMw * s.pue
  return {
    rack, servers, rackKw, fits, maxPerRack, racks,
    racksIfFit: Math.ceil(servers / Math.max(1, maxPerRack)),
    itMw: r1(itMw),
    facilityMw: r1(facilityMw),
    overheadMw: r1(facilityMw - itMw),
    mwhPerDay: Math.round(facilityMw * 24),
    gpuSwingMw: r1((s.gpus * GPU_W) / 1e6),
    gpuSharePct: Math.round(((GPUS_PER_SERVER * GPU_W) / 1000 / SERVER_KW) * 100),
  }
}

/** Power flows in from the grid through the facility to the racks; heat flows back out through the cooling. */
export function powerCycle(_round: number, ctx: SimContext) {
  const s = powerParams(ctx.params)
  const o = powerOutcome(s)
  ctx.emit({ hops: ['grid', 'facility', 'rack'], color: COLORS.request, tag: `${o.facilityMw} MW in` })
  if (!o.fits) {
    ctx.emit({ hops: ['rack', 'servers'], color: COLORS.error, tag: `${o.rackKw} kW asked`, dropAt: 1, dropTag: `over ${o.rack.kw} kW` })
    ctx.log('rack', `${s.perRack} servers need ${o.rackKw} kW; the rack is built for ${o.rack.kw} kW, room for ${o.maxPerRack}`, 'err')
    return 2.6
  }
  ctx.emit({ hops: ['rack', 'servers'], color: COLORS.sync, tag: `${o.rackKw} kW per rack`, delay: 0.5 })
  ctx.emit({ hops: ['servers', 'cooling'], color: COLORS.miss, tag: `${o.rackKw} kW of heat`, delay: 1.3 })
  ctx.log('facility', `${o.itMw} MW of IT at PUE ${s.pue}: ${o.overheadMw} MW more for cooling and power delivery`, s.pue > 1.3 ? 'warn' : 'ok')
  ctx.log('cooling', `${o.racks.toLocaleString('en-GB')} racks of ${o.rackKw} kW${o.rack.cooling ? `, ${o.rack.cooling}-cooled` : ''}`, 'info')
  return 2.6
}

export function powerStats(ctx: SimContext): Stat[] {
  const s = powerParams(ctx.params)
  const o = powerOutcome(s)
  return [
    { node: 'rack', label: 'Rack power', value: `${o.rackKw} kW`, num: o.rackKw, tone: o.fits ? 'good' : 'bad', ...(o.fits ? {} : { failure: `${o.rackKw} kW is over the ${o.rack.kw} kW rack budget` }) },
    { node: 'rack', label: 'Fits the rack', value: o.fits ? 'yes' : 'no', num: o.fits ? 1 : 0, tone: o.fits ? 'good' : 'bad' },
    { node: 'rack', label: 'Racks needed', value: o.racks.toLocaleString('en-GB'), num: o.racks },
    { node: 'servers', label: 'IT power', value: `${o.itMw} MW`, num: o.itMw },
    { node: 'facility', label: 'Facility power', value: `${o.facilityMw} MW`, num: o.facilityMw },
    { node: 'cooling', label: 'Cooling and losses', value: `${o.overheadMw} MW`, num: o.overheadMw, tone: s.pue > 1.3 ? 'bad' : 'good' },
    { node: 'grid', label: 'Energy per day', value: `${o.mwhPerDay.toLocaleString('en-GB')} MWh`, num: o.mwhPerDay },
    { node: 'grid', label: 'GPU power', value: `${o.gpuSwingMw} MW`, num: o.gpuSwingMw },
  ]
}

export function powerConfig(ctx: SimContext): ConfigFile[] {
  const s = powerParams(ctx.params)
  const o = powerOutcome(s)
  return [
    { node: 'servers', path: 'servers', text: `${s.gpus.toLocaleString('en-GB')} GPUs = ${o.servers.toLocaleString('en-GB')} DGX H100 servers\neach: ${SERVER_KW} kW max, of which 8 x ${GPU_W} W = ${(GPUS_PER_SERVER * GPU_W) / 1000} kW is GPUs (${o.gpuSharePct}%)\nIT power: ${o.itMw} MW` },
    { node: 'rack', path: 'rack', text: `${o.rack.label}${o.rack.cooling ? `, ${o.rack.cooling}-cooled` : ''}\n${s.perRack} servers x ${SERVER_KW} kW = ${o.rackKw} kW (${o.fits ? 'fits' : 'over budget'}; room for ${o.maxPerRack})\nracks: ${o.racks.toLocaleString('en-GB')}` },
    { node: 'facility', path: 'facility', text: `PUE = facility energy / IT energy = ${s.pue}\nfacility: ${o.itMw} x ${s.pue} = ${o.facilityMw} MW\nper day: ${o.mwhPerDay.toLocaleString('en-GB')} MWh` },
  ]
}
