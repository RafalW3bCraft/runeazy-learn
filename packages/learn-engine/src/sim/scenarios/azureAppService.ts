import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── App Service deployment slots: warm-up and slot-specific settings in a swap ──
//
// Microsoft Learn (Set up staging environments in Azure App Service; Deployment best practices; Environment variables
// and app settings reference; App Service limits): deployment slots are live apps with their own host names, in the
// Standard (5 slots), Premium or Isolated (20) tiers, and all slots of an app run on the plan's VM instances. A swap
// first applies the target slot's slot-specific app settings and connection strings to every instance of the source
// slot, which restarts them; then it warms each instance with an HTTP request to the application root, or to
// WEBSITE_SWAP_WARMUP_PING_PATH, and any HTTP response counts as warmed unless WEBSITE_SWAP_WARMUP_PING_STATUSES
// lists the valid codes; each request waits up to 90 seconds and is retried up to five times. Only when every
// instance is warm does App Service switch the routing rules, so the target slot stays online throughout. App
// settings and connection strings move with the content unless marked as deployment slot settings. Microsoft's best
// practice is to swap into production instead of deploying to it, which prevents downtime.
//
// Here (this example's numbers) a shop's web app runs on 3 instances, 100 requests a second each. Its new build
// answers / at once but loads its product catalog on the first request to /api/products, which takes the load time
// you set; a process restart takes 10 seconds. Simplifications: a deploy straight to production is modelled as every
// production instance restarting at once on the new build with no warm-up (the docs say only that it risks downtime);
// every request that reaches an instance before its startup work is done counts as one cold request; the swap of
// settings back onto the old build, swap with preview, auto swap and local cache are left out.

export type AzappRelease = 'custom' | 'root' | 'direct'
export interface AzappSetup { release: AzappRelease; sticky: boolean; load: number }

export const AZAPP_INSTANCES = 3
export const AZAPP_PER_INSTANCE = 100
export const AZAPP_START_SECONDS = 10
export const AZAPP_PING_TIMEOUT = 90
export const AZAPP_PROD_DB = 'orders-prod'
export const AZAPP_STAGE_DB = 'orders-staging'

export function azappParams(params: Params): AzappSetup {
  const r = String(p(params, 'release', 'custom'))
  return {
    release: r === 'root' || r === 'direct' ? r : 'custom',
    sticky: Boolean(p(params, 'sticky', true)),
    load: Number(p(params, 'load', 20)),
  }
}

export function azappOutcome(s: AzappSetup) {
  const rate = AZAPP_INSTANCES * AZAPP_PER_INSTANCE
  const swap = s.release !== 'direct'
  // seconds each instance serves live traffic before its startup work is done
  const window = s.release === 'direct' ? AZAPP_START_SECONDS + s.load : s.release === 'root' ? s.load : 0
  const moved = swap && !s.sticky
  return {
    rate, swap, window,
    cold: rate * window,
    warmed: swap ? AZAPP_INSTANCES : 0,
    ping: s.release === 'custom' ? '/api/products' : s.release === 'root' ? '/' : 'none',
    applied: swap && s.sticky ? 1 : 0,
    prodDb: moved ? AZAPP_STAGE_DB : AZAPP_PROD_DB,
    stagingDb: moved ? AZAPP_PROD_DB : AZAPP_STAGE_DB,
    wrongDb: moved ? rate : 0,
  }
}

/** Each cycle: traffic on the old build, the platform's preparation, then traffic on the new build, then a pause. */
export function azappCycle(round: number, ctx: SimContext) {
  const s = azappParams(ctx.params)
  const o = azappOutcome(s)
  const turn = round % 5
  if (turn === 4) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['users', 'prod'], color: COLORS.request, tag: `${o.rate} req/s, v1`, back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['prod', 'db'], color: COLORS.request, tag: AZAPP_PROD_DB, delay: 0.4 })
    ctx.log('prod', `production slot serves build v1 on ${AZAPP_INSTANCES} instances with connection string Orders=${AZAPP_PROD_DB}`, 'info')
  } else if (turn === 1) {
    if (!o.swap) {
      ctx.emit({ hops: ['platform', 'prod'], color: COLORS.miss, tag: `deploy v2, restart ${AZAPP_INSTANCES}` })
      ctx.log('platform', `build v2 deployed straight to the production slot: ${AZAPP_INSTANCES} instances restart while serving`, 'warn')
    } else if (s.sticky) {
      ctx.emit({ hops: ['platform', 'staging'], color: COLORS.sync, tag: `apply Orders=${AZAPP_PROD_DB}` })
      ctx.log('platform', `swap step 1: production's slot setting Orders=${AZAPP_PROD_DB} applied to ${AZAPP_INSTANCES} staging instances; they restart`, 'info')
    } else {
      ctx.emit({ hops: ['platform', 'staging'], color: COLORS.sync, tag: 'no slot settings' })
      ctx.log('platform', `swap step 1: Orders is not a deployment slot setting, so staging keeps Orders=${AZAPP_STAGE_DB}`, 'warn')
    }
  } else if (turn === 2) {
    if (o.swap) {
      ctx.emit({ hops: ['platform', 'staging'], color: COLORS.sync, tag: `GET ${o.ping} x ${AZAPP_INSTANCES}`, back: true, backColor: COLORS.hit })
      ctx.log('staging', s.release === 'custom'
        ? `warm-up: GET /api/products on each instance waits ${s.load} s while the catalog loads, then answers; ${AZAPP_INSTANCES} of ${AZAPP_INSTANCES} warm`
        : `warm-up: GET / answers at once; any HTTP response counts as warm, but the catalog is not loaded yet`, s.release === 'custom' ? 'ok' : 'warn')
    } else {
      ctx.emit({ hops: ['users', 'prod'], color: COLORS.miss, tag: `${o.rate} req/s waiting`, back: true, backColor: COLORS.miss })
      ctx.log('prod', `no warm-up: requests wait ${AZAPP_START_SECONDS} s for the restart and ${s.load} s for the catalog`, 'err')
    }
  } else {
    const slow = o.cold > 0
    ctx.emit({ hops: ['users', 'prod'], color: slow ? COLORS.miss : COLORS.request, tag: slow ? `${o.cold} cold requests` : `${o.rate} req/s, v2`, back: true, backColor: slow ? COLORS.miss : COLORS.hit })
    ctx.emit({ hops: ['prod', 'db'], color: o.wrongDb ? COLORS.error : COLORS.request, tag: o.prodDb, delay: 0.4 })
    if (o.swap) ctx.emit({ hops: ['platform', 'prod'], color: COLORS.sync, tag: 'switch routing', delay: 0.1 })
    if (o.swap) ctx.log('platform', `routing rules switched: production now serves v2; ${o.cold ? `${o.cold} requests met a cold catalog over ${o.window} s` : 'no cold requests'}`, o.cold ? 'warn' : 'ok')
    else ctx.log('prod', `v2 serving after ${o.window} s: ${o.cold} cold requests`, o.cold ? 'err' : 'ok')
    if (o.wrongDb) ctx.log('db', `production's connection string moved with the code: ${o.rate} req/s now use ${AZAPP_STAGE_DB}`, 'err')
  }
  return 1.3
}

export function azappStats(ctx: SimContext): Stat[] {
  const s = azappParams(ctx.params)
  const o = azappOutcome(s)
  return [
    { node: 'prod', label: 'Cold requests', value: String(o.cold), num: o.cold, tone: o.cold ? 'bad' : 'good' },
    { node: 'prod', label: 'Cold window', value: `${o.window} s`, num: o.window, tone: o.window ? 'bad' : 'good' },
    { node: 'staging', label: 'Instances warmed', value: `${o.warmed} of ${AZAPP_INSTANCES}`, num: o.warmed, tone: o.warmed ? 'good' : 'bad' },
    { node: 'staging', label: 'Warm-up ping', value: o.ping },
    { node: 'platform', label: 'Release', value: o.swap ? 'swap' : 'deploy in place' },
    { node: 'platform', label: 'Slot settings applied', value: String(o.applied), num: o.applied },
    { node: 'db', label: 'Production database', value: o.prodDb, tone: o.wrongDb ? 'bad' : 'good' },
    { node: 'db', label: 'Live traffic on staging DB', value: `${o.wrongDb}/s`, num: o.wrongDb, tone: o.wrongDb ? 'bad' : 'good' },
    { node: 'users', label: 'Requests', value: `${o.rate}/s`, num: o.rate },
  ]
}

export function azappConfig(ctx: SimContext): ConfigFile[] {
  const s = azappParams(ctx.params)
  const o = azappOutcome(s)
  return [
    { node: 'staging', path: 'staging slot settings', text: `ConnectionStrings: Orders=${AZAPP_STAGE_DB}${s.sticky ? '  (deployment slot setting)' : ''}\n${s.release === 'custom' ? 'WEBSITE_SWAP_WARMUP_PING_PATH=/api/products\nWEBSITE_SWAP_WARMUP_PING_STATUSES=200' : '(no warm-up settings: the swap pings /)'}` },
    { node: 'platform', path: 'this example', text: `${AZAPP_INSTANCES} instances x ${AZAPP_PER_INSTANCE} req/s = ${o.rate} req/s\nrestart ${AZAPP_START_SECONDS} s, catalog load ${s.load} s\n${o.swap ? `swap, warm-up ping ${o.ping}` : 'deploy straight to production'}\ncold window ${o.window} s -> ${o.cold} cold requests\nproduction database after release: ${o.prodDb}` },
  ]
}
