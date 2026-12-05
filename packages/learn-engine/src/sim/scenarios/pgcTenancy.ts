import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Multi-tenancy: one shared table with row-level security, and who bypasses it ──
//
// PostgreSQL 19 docs, 5.10 Row Security Policies, CREATE POLICY, ALTER TABLE, CREATE ROLE, 19.3 Connections and
// Authentication, and 22.1 Overview of databases; REL_19_STABLE src/backend/utils/misc/rls.c (check_enable_rls),
// src/backend/executor/execMain.c and src/backend/utils/init/postinit.c.
// A SaaS invoicing app keeps 50 tenants' invoices in one table, invoices, with a tenant_id column. Each API request
// runs in a transaction that first calls set_config('app.tenant_id', <tenant>, true), and the table has
//   ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
//   CREATE POLICY tenant_isolation ON invoices USING (tenant_id = current_setting('app.tenant_id', true));
// The policy is permissive and for ALL commands with no WITH CHECK, so its USING expression also checks new rows:
// an INSERT stamped with another tenant's id fails with `new row violates row-level security policy for table
// "invoices"`, while rows the expression rejects in a SELECT are silently left out.
// check_enable_rls decides per query: RLS not enabled on the table → no policy; a superuser or a role with BYPASSRLS →
// no policy, always; the table owner → no policy unless FORCE ROW LEVEL SECURITY is set; everyone else → policy.
// The learner picks the isolation (shared table with RLS on, shared table with RLS off, or a database per tenant),
// the role the API's queries run as (app_user, the table owner app_owner, or service_role with BYPASSRLS, as
// Supabase's secret key uses) and FORCE ROW LEVEL SECURITY.
// A connection reaches exactly one database, so a database per tenant needs a connection pool per tenant. With
// max_connections at its default 100 and superuser_reserved_connections at its default 3, ordinary roles get 97
// slots; the next connection fails with `remaining connection slots are reserved for roles with the SUPERUSER
// attribute`.
// Simplified: every tenant holds the same number of rows; one forged INSERT per request cycle stands for every
// cross-tenant write; the per-tenant pools are all held open at once (no idle timeout, no PgBouncer in front); the
// separate-database case ignores that by default every role may CONNECT to every database, which pg_hba.conf or
// REVOKE CONNECT must close. This example's numbers, not PostgreSQL's: 50 tenants, 200 invoices each, one shared
// pool of 20 connections, and 5 connections per tenant database.

export type TenancyIso = 'rls' | 'off' | 'db'
export type TenancyRole = 'app' | 'owner' | 'bypass'
export interface TenancySetup { iso: TenancyIso; role: TenancyRole; force: boolean }

export const TENANCY_TENANTS = 50
export const TENANCY_ROWS_EACH = 200
export const TENANCY_SHARED_POOL = 20
export const TENANCY_POOL_PER_DB = 5
export const TENANCY_MAX_CONNECTIONS = 100
export const TENANCY_SU_RESERVED = 3

const ROLE_NAME: Record<TenancyRole, string> = { app: 'app_user', owner: 'app_owner', bypass: 'service_role' }

export function pgtenantParams(params: Params): TenancySetup {
  return {
    iso: p(params, 'iso', 'rls') as TenancyIso,
    role: p(params, 'role', 'app') as TenancyRole,
    force: Boolean(p(params, 'force', false)),
  }
}

const fmt = (n: number) => n.toLocaleString('en-GB')

export function pgtenantOutcome(s: TenancySetup) {
  const total = TENANCY_TENANTS * TENANCY_ROWS_EACH
  const own = TENANCY_ROWS_EACH
  const roleName = ROLE_NAME[s.role]
  if (s.iso === 'db') {
    const needed = TENANCY_TENANTS * TENANCY_POOL_PER_DB
    const slots = TENANCY_MAX_CONNECTIONS - TENANCY_SU_RESERVED
    return { seen: own, other: 0, forged: 0, policy: 'Own database each', applied: false, bypass: '', pools: TENANCY_TENANTS, databases: TENANCY_TENANTS, needed, refused: Math.max(0, needed - slots), roleName, total }
  }
  const shared = { pools: 1, databases: 1, needed: TENANCY_SHARED_POOL, refused: 0, roleName, total }
  if (s.iso === 'off') return { ...shared, seen: total, other: total - own, forged: 1, policy: 'RLS not enabled', applied: false, bypass: 'disabled' }
  // check_enable_rls: BYPASSRLS (and superusers) first, then the owner unless FORCE
  const bypass = s.role === 'bypass' ? 'BYPASSRLS' : s.role === 'owner' && !s.force ? 'owner' : ''
  if (bypass) return { ...shared, seen: total, other: total - own, forged: 1, policy: `Bypassed: ${bypass}`, applied: false, bypass }
  return { ...shared, seen: own, other: 0, forged: 0, policy: s.role === 'owner' ? 'Applied (FORCE)' : 'Applied', applied: true, bypass: '' }
}

type Step = (ctx: SimContext) => void

function pgtenantSteps(s: TenancySetup): Step[] {
  const o = pgtenantOutcome(s)
  const leak = o.other > 0
  const db = s.iso === 'db'
  const where = db ? 'tenant_alder' : 'saas'
  const read: Step = (ctx) => {
    ctx.emit({ hops: ['alder', 'api', 'pg'], color: COLORS.request, tag: 'GET /invoices', back: true, backColor: leak ? COLORS.error : COLORS.hit, backTag: `${fmt(o.seen)} rows` })
    if (db) ctx.log('api', `connect dbname=tenant_alder user=${o.roleName}`, 'info')
    else ctx.log('api', `BEGIN; SELECT set_config('app.tenant_id', 'alder', true);   -- as ${o.roleName}`, 'info')
    ctx.log('pg', `${where}=> SELECT * FROM invoices;   -- ${fmt(o.seen)} rows`, leak ? 'err' : 'ok')
    if (leak) ctx.log('alder', `Alder's page lists ${fmt(o.other)} invoices of 49 other tenants`, 'err')
  }
  const forge: Step = (ctx) => {
    const ok = o.forged > 0
    ctx.emit({ hops: ['alder', 'api', 'pg'], color: COLORS.request, tag: "INSERT tenant 'birch'", back: true, backColor: ok ? COLORS.error : COLORS.hit, backTag: ok ? 'INSERT 0 1' : 'rejected' })
    if (db) {
      ctx.log('pg', "tenant_alder=> INSERT ... tenant_id = 'birch';   -- lands in Alder's own database", 'info')
      ctx.log('birch', "Birch's database is untouched", 'ok')
    } else if (ok) {
      ctx.log('pg', "saas=> INSERT INTO invoices (tenant_id, ...) VALUES ('birch', ...);  INSERT 0 1", 'err')
      ctx.emit({ hops: ['pg', 'api', 'birch'], color: COLORS.error, tag: 'forged invoice', delay: 1 })
      ctx.log('birch', 'a forged invoice appears in Birch\'s account', 'err')
    } else {
      ctx.log('pg', 'ERROR:  new row violates row-level security policy for table "invoices"', 'ok')
    }
  }
  const other: Step = (ctx) => {
    ctx.emit({ hops: ['birch', 'api', 'pg'], color: COLORS.request, tag: 'GET /invoices', back: true, backColor: leak ? COLORS.error : COLORS.hit, backTag: `${fmt(o.seen)} rows` })
    ctx.log('birch', `Birch sees ${fmt(o.seen)} invoices`, leak ? 'err' : 'ok')
  }
  const tail: Step = (ctx) => {
    if (db) {
      ctx.emit({ hops: ['api', 'pg'], color: COLORS.error, tag: `connection ${TENANCY_MAX_CONNECTIONS - TENANCY_SU_RESERVED + 1}`, dropAt: 1, dropTag: 'refused' })
      ctx.log('api', `${o.databases} pools x ${TENANCY_POOL_PER_DB} = ${o.needed} connections wanted`, 'warn')
      ctx.log('pg', 'FATAL:  remaining connection slots are reserved for roles with the SUPERUSER attribute', 'err')
      ctx.log('pg', `${o.refused} connections refused (max_connections 100, 3 reserved)`, 'err')
    } else if (o.applied) {
      ctx.log('pg', `policy tenant_isolation applied to ${o.roleName}: ${fmt(o.total - o.seen)} rows filtered out`, 'ok')
    } else if (o.bypass === 'disabled') {
      ctx.log('pg', 'invoices has no row security enabled: grants alone decide, and they allow every row', 'err')
    } else {
      ctx.log('pg', o.bypass === 'owner' ? 'app_owner owns invoices: owners skip row security unless FORCE is set' : 'service_role has BYPASSRLS: no policy applies, FORCE or not', 'err')
    }
  }
  return [read, forge, other, tail, () => {}]
}

/** One step of the request cycle per tick, then a pause before it repeats. */
export function pgtenantCycle(round: number, ctx: SimContext) {
  const steps = pgtenantSteps(pgtenantParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgtenantStats(ctx: SimContext): Stat[] {
  const s = pgtenantParams(ctx.params)
  const o = pgtenantOutcome(s)
  return [
    { node: 'alder', label: 'Rows from other tenants', value: String(o.other), num: o.other, tone: o.other ? 'bad' : 'good' },
    { node: 'alder', label: 'Rows Alder sees', value: String(o.seen), num: o.seen },
    { node: 'birch', label: 'Forged rows for Birch', value: String(o.forged), num: o.forged, tone: o.forged ? 'bad' : 'good' },
    { node: 'api', label: 'Query runs as', value: o.roleName },
    { node: 'api', label: 'Connection pools', value: String(o.pools), num: o.pools },
    { node: 'pg', label: 'Row policy', value: o.policy, tone: o.applied || s.iso === 'db' ? 'good' : 'bad' },
    { node: 'pg', label: 'Connections needed', value: String(o.needed), num: o.needed },
    { node: 'pg', label: 'Connections refused', value: String(o.refused), num: o.refused, tone: o.refused ? 'bad' : 'good', failure: o.refused ? 'Out of connection slots' : undefined },
  ]
}

export function pgtenantConfig(ctx: SimContext): ConfigFile[] {
  const s = pgtenantParams(ctx.params)
  const o = pgtenantOutcome(s)
  const files: ConfigFile[] = []
  if (s.iso === 'db') {
    files.push({
      node: 'pg',
      path: 'one database per tenant',
      text: [
        'CREATE DATABASE tenant_alder;',
        'CREATE DATABASE tenant_birch;',
        `-- ... ${o.databases} databases in all`,
        '# postgresql.conf',
        'max_connections = 100                 # the default',
        'superuser_reserved_connections = 3    # the default',
      ].join('\n'),
    })
  } else {
    files.push({
      node: 'pg',
      path: 'schema.sql (run as app_owner)',
      text: [
        'CREATE TABLE invoices (id bigint, tenant_id text, total numeric);',
        s.iso === 'rls' ? 'ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;' : '-- row level security never enabled',
        s.iso === 'rls' && s.force ? 'ALTER TABLE invoices FORCE ROW LEVEL SECURITY;' : '-- no FORCE: the owner skips policies',
        'CREATE POLICY tenant_isolation ON invoices',
        "  USING (tenant_id = current_setting('app.tenant_id', true));",
        'GRANT SELECT, INSERT ON invoices TO app_user, service_role;',
      ].join('\n'),
    })
  }
  files.push({
    node: 'api',
    path: 'each request (API server)',
    text: s.iso === 'db'
      ? [`connect: dbname=tenant_<tenant> user=${o.roleName}`, `pool: ${TENANCY_POOL_PER_DB} connections per tenant database`, `${o.databases} pools, ${o.needed} connections`].join('\n')
      : [`connect: dbname=saas user=${o.roleName}`, `pool: ${TENANCY_SHARED_POOL} connections, shared by all tenants`, 'BEGIN;', "SELECT set_config('app.tenant_id', $1, true);", '-- ... the request\'s queries ...', 'COMMIT;'].join('\n'),
  })
  files.push({
    node: 'pg',
    path: 'roles',
    text: [
      'CREATE ROLE app_owner LOGIN;         -- owns invoices',
      'CREATE ROLE app_user LOGIN;          -- NOBYPASSRLS, the default',
      'CREATE ROLE service_role LOGIN BYPASSRLS; -- skips policies',
    ].join('\n'),
  })
  return files
}
