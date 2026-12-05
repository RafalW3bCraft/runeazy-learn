import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Noisy neighbours: connection slots on a shared PostgreSQL server ──
//
// PostgreSQL 19 docs, 19.3 Connections and Authentication: max_connections defaults to typically 100;
// superuser_reserved_connections defaults to 3, and once the active connections reach max_connections minus that,
// only superusers may connect; reserved_connections (default 0) can hold more slots for roles with
// pg_use_reserved_connections. CREATE ROLE: CONNECTION LIMIT sets how many concurrent connections a role can make,
// -1 (the default) means no limit, it is enforced only approximately and never for superusers. ALTER ROLE ... SET
// makes a setting the session default at login. 19.11 Client Connection Defaults: idle_session_timeout terminates a
// session idle, outside a transaction, for longer than the value (0, the default, disables it), with a warning about
// poolers. Messages from REL_19 source: miscinit.c "too many connections for role", postinit.c "remaining connection
// slots are reserved for roles with the SUPERUSER attribute", postgres.c "terminating connection due to idle-session
// timeout".
// Heroku Dev Center: the Essential tier is the only Heroku Postgres tier that is not single-tenant, and its plans have
// connection limits of 20 (essential-0, essential-1) and 40 (essential-2); "too many connections for role" is the
// error an Essential database returns at that per-user limit.
//
// This example: three tenants with their own login roles share one server with max_connections = 100 and the
// default 3 superuser slots, so 97 slots are open to tenants. From 08:00 tenant A's app leaks `leak` connections a
// minute: it checks them out, runs a query and never closes them. A's pool holds 10 more. At 09:00 tenants B and C
// each open the 20 connections their pools need. The same CONNECTION LIMIT is set on every tenant role (as a plan
// limit would be), and idle_session_timeout = 60s is set on every tenant role when `timeout` is on.
// Simplifications: the leak is counted over exactly one hour and nothing else closes A's leaked sessions; with the
// timeout on, about one minute of leaks is open at any moment; the 10 pooled connections and B's and C's
// connections are never idle for 60 s, so the timeout does not touch them; when B and C cannot both get 20,
// they split what is left and C takes the odd slot; the approximate enforcement of CONNECTION LIMIT is ignored.
// Connection counts, pool sizes and the leak rate are this example's, not Heroku's.

export const NOISY_MAX = 100
export const NOISY_SU = 3
export const NOISY_SLOTS = NOISY_MAX - NOISY_SU
export const NOISY_POOL_A = 10
export const NOISY_NEED = 20
export const NOISY_MINUTES = 60

export interface NoisySetup { leak: number; limit: number; timeout: boolean }
export type NoisyCause = 'role' | 'reserved' | null

export function pgnoisyParams(params: Params): NoisySetup {
  const raw = String(p(params, 'limit', 'none'))
  return {
    leak: Number(p(params, 'leak', 1)),
    limit: raw === 'none' ? -1 : Number(raw),
    timeout: Boolean(p(params, 'timeout', false)),
  }
}

export function pgnoisyOutcome(s: NoisySetup) {
  const cap = s.limit < 0 ? Infinity : s.limit
  const leaked = Math.round(s.leak * (s.timeout ? 1 : NOISY_MINUTES))
  const wantA = NOISY_POOL_A + leaked
  const heldA = Math.min(wantA, cap, NOISY_SLOTS)
  const refusedA = wantA - heldA
  const causeA: NoisyCause = refusedA === 0 ? null : cap <= NOISY_SLOTS && heldA === cap ? 'role' : 'reserved'
  const free = NOISY_SLOTS - heldA
  const each = Math.min(NOISY_NEED, cap)
  const heldB = 2 * each <= free ? each : Math.floor(free / 2)
  const heldC = Math.min(each, free - heldB)
  const refusedB = NOISY_NEED - heldB
  const causeB: NoisyCause = refusedB === 0 ? null : heldB === cap ? 'role' : 'reserved'
  const causeC: NoisyCause = heldC === NOISY_NEED ? null : heldC === cap ? 'role' : 'reserved'
  const used = heldA + heldB + heldC
  const leakedOpen = Math.max(0, heldA - NOISY_POOL_A)
  return { cap, leaked, wantA, heldA, refusedA, causeA, free, heldB, heldC, refusedB, causeB, causeC, used, leakedOpen, suFree: NOISY_SU }
}

const ROLE_MSG = (r: string) => `FATAL:  too many connections for role "${r}"`
const RES_MSG = 'FATAL:  remaining connection slots are reserved for roles with the SUPERUSER attribute'
const msg = (c: NoisyCause, r: string) => (c === 'role' ? ROLE_MSG(r) : RES_MSG)

type Step = (ctx: SimContext) => void

function noisySteps(s: NoisySetup): Step[] {
  const o = pgnoisyOutcome(s)
  return [
    (ctx) => {
      ctx.emit({ hops: ['tenantB', 'pg'], color: COLORS.request, tag: 'SELECT', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['tenantC', 'pg'], color: COLORS.request, tag: 'SELECT', back: true, backColor: COLORS.hit, delay: 0.3 })
      ctx.emit({ hops: ['tenantA', 'pg'], color: COLORS.request, tag: 'SELECT', back: true, backColor: COLORS.hit, delay: 0.6 })
      ctx.log('pg', `max_connections = ${NOISY_MAX}, superuser_reserved_connections = ${NOISY_SU}: ${NOISY_SLOTS} slots for tenants`, 'info')
    },
    (ctx) => {
      for (let i = 0; i < 3; i++) ctx.emit({ hops: ['tenantA', 'pg'], color: COLORS.miss, tag: i === 0 ? 'checked out, never closed' : undefined, delay: i * 0.3 })
      if (s.leak === 0) ctx.log('tenantA', 'no leak: every connection goes back to the pool', 'ok')
      else ctx.log('tenantA', `08:00-09:00 leaks ${s.leak} connection${s.leak === 1 ? '' : 's'} a minute: ${o.leaked}${s.timeout ? ' open at a time' : ' by 09:00'}`, 'warn')
      if (o.refusedA) {
        ctx.emit({ hops: ['tenantA', 'pg'], color: COLORS.error, tag: o.causeA === 'role' ? 'over CONNECTION LIMIT' : 'slots full', back: true, backColor: COLORS.error, delay: 1 })
        ctx.log('tenantA', `${msg(o.causeA, 'tenant_a')}   (${o.refusedA} attempts)`, 'err')
      }
      if (s.timeout && s.leak > 0) {
        ctx.emit({ hops: ['pg', 'tenantA'], color: COLORS.error, tag: 'idle-session timeout', delay: 1.4 })
        ctx.log('pg', 'FATAL:  terminating connection due to idle-session timeout   (a leaked session, idle 60 s)', 'warn')
      }
    },
    (ctx) => {
      ctx.log('pg', `09:00 tenant slots in use: ${o.heldA} by tenant_a, ${o.free} free`, o.free < 2 * NOISY_NEED ? 'warn' : 'info')
      for (const [t, held, r] of [['tenantB', o.heldB, 'tenant_b'], ['tenantC', o.heldC, 'tenant_c']] as const) {
        ctx.emit({ hops: [t, 'pg'], color: COLORS.request, tag: `open ${NOISY_NEED} connections`, back: true, backColor: held === NOISY_NEED ? COLORS.hit : COLORS.error, backTag: held === NOISY_NEED ? undefined : `${held} of ${NOISY_NEED} opened`, delay: t === 'tenantC' ? 0.4 : 0 })
        if (held < NOISY_NEED) ctx.log(t, `${NOISY_NEED - held} of ${NOISY_NEED}: ${msg(t === 'tenantB' ? o.causeB : o.causeC, r)}`, 'err')
        else ctx.log(t, `pool full: ${NOISY_NEED} connections open`, 'ok')
      }
    },
    (ctx) => {
      ctx.emit({ hops: ['ops', 'pg'], color: COLORS.request, tag: 'superuser login', back: true, backColor: COLORS.hit, backTag: 'reserved slot' })
      ctx.log('ops', "SELECT usename, state, count(*) FROM pg_stat_activity GROUP BY 1, 2;", 'info')
      ctx.log('ops', `tenant_a  idle  ${o.leakedOpen}   tenant_a  active  ${Math.min(o.heldA, NOISY_POOL_A)}   tenant_b  ${o.heldB}   tenant_c  ${o.heldC}`, o.leakedOpen > 20 ? 'warn' : 'info')
    },
    () => {},
  ]
}

/** One step per cycle: normal traffic, A's leak, B and C at 09:00, the provider looking in, then a pause. */
export function pgnoisyCycle(round: number, ctx: SimContext) {
  const steps = noisySteps(pgnoisyParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgnoisyStats(ctx: SimContext): Stat[] {
  const o = pgnoisyOutcome(pgnoisyParams(ctx.params))
  return [
    { node: 'tenantB', label: 'Tenant B refused', value: String(o.refusedB), num: o.refusedB, tone: o.refusedB ? 'bad' : 'good', failure: o.refusedB ? "Tenant B can't open its connections" : undefined },
    { node: 'tenantB', label: 'Tenant B connections', value: `${o.heldB} of ${NOISY_NEED}`, num: o.heldB },
    { node: 'tenantA', label: 'Tenant A connections', value: String(o.heldA), num: o.heldA, tone: o.leakedOpen > NOISY_NEED ? 'bad' : 'neutral' },
    { node: 'tenantA', label: 'Tenant A refused', value: String(o.refusedA), num: o.refusedA },
    { node: 'tenantC', label: 'Tenant C connections', value: `${o.heldC} of ${NOISY_NEED}`, num: o.heldC, tone: o.heldC < NOISY_NEED ? 'bad' : 'good' },
    { node: 'pg', label: 'Tenant slots in use', value: `${o.used} of ${NOISY_SLOTS}`, num: o.used, tone: o.used >= NOISY_SLOTS ? 'bad' : 'neutral' },
    { node: 'pg', label: 'Leaked sessions open', value: String(o.leakedOpen), num: o.leakedOpen },
    { node: 'ops', label: 'Superuser slots free', value: `${o.suFree} of ${NOISY_SU}`, num: o.suFree, tone: 'good' },
  ]
}

export function pgnoisyConfig(ctx: SimContext): ConfigFile[] {
  const s = pgnoisyParams(ctx.params)
  const roles = ['tenant_a', 'tenant_b', 'tenant_c']
  return [
    {
      node: 'pg',
      path: 'postgresql.conf',
      text: [
        `max_connections = ${NOISY_MAX}                 # typically 100, the default`,
        `superuser_reserved_connections = ${NOISY_SU}   # the default`,
        'reserved_connections = 0                # the default',
      ].join('\n'),
    },
    {
      node: 'ops',
      path: 'per-role settings (run as superuser)',
      text: roles.flatMap((r) => [
        `ALTER ROLE ${r} CONNECTION LIMIT ${s.limit};${s.limit < 0 ? '   -- no limit' : ''}`,
        s.timeout ? `ALTER ROLE ${r} SET idle_session_timeout = '60s';` : `-- ${r}: idle_session_timeout = 0 (off)`,
      ]).join('\n'),
    },
    {
      node: 'tenantA',
      path: "tenant A's app",
      text: `pool: ${NOISY_POOL_A} connections, always busy\nleak: ${s.leak} a minute since 08:00, checked out and never closed`,
    },
  ]
}
