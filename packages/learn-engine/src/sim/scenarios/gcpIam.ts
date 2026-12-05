import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── How Google Cloud IAM decides one request ──
//
// IAM documentation, "IAM policy types" (Policy evaluation), "Understanding allow policies", "Deny policies" and
// "Overview of IAM Conditions": an allow policy is a list of role bindings (principals, one role, an optional
// condition) attached to one resource and inherited by its descendants; the effective allow policy is the union of
// the policy on the resource and those on all its ancestors, so a binding higher up can only add access. A role is
// a bundle of permissions. Deny policies are separate: attached to an organization, folder or project, inherited
// downwards, and checked before allow policies, so a denied permission cannot be used whatever roles are granted.
// A conditional binding grants its role only when the CEL expression is true for the request. IAM says it
// evaluates all policy types at once, but describes the result as stages: Principal Access Boundary policies
// (none here), then deny policies, then allow policies.
//
// This example's hierarchy: folder data holds projects reports-prod (buckets reports-exports and reports-raw) and
// hr-prod (bucket hr-salaries). One binding grants the group analysts@example.com a Cloud Storage role at the level
// you choose. An analyst then sends five requests. Role contents are the three permissions these requests need, out
// of each role's list in "IAM roles for Cloud Storage" (8, 28 and 113 permissions as listed on 2026-12-05).
// Simplifications: one binding and at most one deny rule; the buckets use uniform bucket-level access, so ACLs play
// no part; Principal Access Boundary and Unified Access Policies are not modelled; propagation delay is ignored.

export type GiamRole = 'viewer' | 'user' | 'admin'
export type GiamLevel = 'bucket' | 'project' | 'folder'
export type GiamGuard = 'none' | 'deny' | 'condition'
export interface GiamSetup { role: GiamRole; level: GiamLevel; guard: GiamGuard }
export type GiamDecision = 'allow' | 'deny-policy' | 'out-of-scope' | 'not-in-role' | 'condition-false'

export const GIAM_GROUP = 'analysts@example.com'
export const GIAM_PREFIX = 'projects/_/buckets/reports-exports/objects/2026/'

export const GIAM_REQUESTS = [
  { id: 'read', permission: 'storage.objects.get', project: 'reports-prod', bucket: 'reports-exports', object: '2026/q3.csv', node: 'exports', verb: 'read' },
  { id: 'delete', permission: 'storage.objects.delete', project: 'reports-prod', bucket: 'reports-exports', object: '2025/q3.csv', node: 'exports', verb: 'delete' },
  { id: 'raw', permission: 'storage.objects.get', project: 'reports-prod', bucket: 'reports-raw', object: 'events/0412.json', node: 'raw', verb: 'read' },
  { id: 'salaries', permission: 'storage.objects.get', project: 'hr-prod', bucket: 'hr-salaries', object: '2026-11.csv', node: 'hr', verb: 'read' },
  { id: 'policy', permission: 'storage.buckets.setIamPolicy', project: 'reports-prod', bucket: 'reports-raw', object: '', node: 'raw', verb: 'set policy' },
] as const
export type GiamRequest = (typeof GIAM_REQUESTS)[number]

export const GIAM_ROLES: Record<GiamRole, { name: string; title: string; listed: number; permissions: readonly string[] }> = {
  viewer: { name: 'roles/storage.objectViewer', title: 'Storage Object Viewer', listed: 8, permissions: ['storage.objects.get'] },
  user: { name: 'roles/storage.objectUser', title: 'Storage Object User', listed: 28, permissions: ['storage.objects.get', 'storage.objects.delete'] },
  admin: { name: 'roles/storage.admin', title: 'Storage Admin', listed: 113, permissions: ['storage.objects.get', 'storage.objects.delete', 'storage.buckets.setIamPolicy'] },
}

const LEVEL_NAME: Record<GiamLevel, string> = { bucket: 'bucket reports-exports', project: 'project reports-prod', folder: 'folder data' }

export function giamParams(params: Params): GiamSetup {
  return { role: String(p(params, 'role', 'viewer')) as GiamRole, level: String(p(params, 'level', 'bucket')) as GiamLevel, guard: String(p(params, 'guard', 'none')) as GiamGuard }
}

/** The resource name IAM Conditions see: projects/_/buckets/BUCKET, plus /objects/OBJECT for an object. */
export function giamResourceName(r: GiamRequest) {
  return `projects/_/buckets/${r.bucket}${r.object ? `/objects/${r.object}` : ''}`
}

/** Is the binding attached to the request's resource or to one of its ancestors? */
function inherited(level: GiamLevel, r: GiamRequest) {
  if (level === 'folder') return true
  if (level === 'project') return r.project === 'reports-prod'
  return r.bucket === 'reports-exports'
}

/** The documented stages: deny policies first, then the union of allow policies down the hierarchy. */
export function giamDecide(s: GiamSetup, r: GiamRequest): GiamDecision {
  if (s.guard === 'deny' && r.project === 'hr-prod' && r.permission.startsWith('storage.objects.')) return 'deny-policy'
  if (!inherited(s.level, r)) return 'out-of-scope'
  if (!GIAM_ROLES[s.role].permissions.includes(r.permission)) return 'not-in-role'
  if (s.guard === 'condition' && !(r.object && giamResourceName(r).startsWith(GIAM_PREFIX))) return 'condition-false'
  return 'allow'
}

export function giamOutcome(s: GiamSetup) {
  const decisions = GIAM_REQUESTS.map((r) => ({ r, d: giamDecide(s, r) }))
  const count = (f: (d: GiamDecision) => boolean) => decisions.filter((x) => f(x.d)).length
  const ok = (id: GiamRequest['id']) => decisions.find((x) => x.r.id === id)!.d === 'allow'
  return {
    decisions,
    allowed: count((d) => d === 'allow'),
    denied: count((d) => d === 'deny-policy'),
    notGranted: count((d) => d !== 'allow' && d !== 'deny-policy'),
    listed: GIAM_ROLES[s.role].listed,
    salaries: ok('salaries'),
    deletes: ok('delete'),
    policy: ok('policy'),
  }
}

export function giamWhy(s: GiamSetup, d: GiamDecision) {
  const role = GIAM_ROLES[s.role].name
  if (d === 'allow') return `allowed by ${role} on ${LEVEL_NAME[s.level]}`
  if (d === 'deny-policy') return 'denied by the deny policy on project hr-prod, checked before any allow policy'
  if (d === 'out-of-scope') return `not granted: no binding on this resource or its ancestors (the role is on ${LEVEL_NAME[s.level]})`
  if (d === 'not-in-role') return `not granted: ${role} does not contain this permission`
  return 'not granted: the binding\'s condition is false for this resource name'
}

/** The five requests in turn, each checked against the policies, then a pause. */
export function giamCycle(round: number, ctx: SimContext) {
  const s = giamParams(ctx.params)
  const o = giamOutcome(s)
  const i = round % (GIAM_REQUESTS.length + 1)
  if (i === GIAM_REQUESTS.length) return 1.6
  const { r, d } = o.decisions[i]
  const tag = r.object ? `${r.verb} ${r.object}` : r.verb
  if (d === 'allow') ctx.emit({ hops: ['analyst', 'iam', r.node], color: COLORS.request, tag, back: true, backColor: COLORS.hit, backTag: '200 OK' })
  else ctx.emit({ hops: ['analyst', 'iam', r.node], color: COLORS.request, tag, dropAt: 1, dropTag: d === 'deny-policy' ? '403 deny policy' : '403 not granted' })
  ctx.log('iam', `${r.permission} on ${giamResourceName(r)} -> ${giamWhy(s, d)}`, d === 'allow' ? 'ok' : d === 'deny-policy' ? 'err' : 'warn')
  if (d !== 'allow') ctx.log('analyst', `HTTP 403 Forbidden: ${r.permission} refused on gs://${r.bucket}${r.object ? `/${r.object}` : ''}`, 'err')
  return 1.4
}

export function giamStats(ctx: SimContext): Stat[] {
  const s = giamParams(ctx.params)
  const o = giamOutcome(s)
  return [
    { node: 'iam', label: 'Requests allowed', value: String(o.allowed), num: o.allowed },
    { node: 'iam', label: 'Stopped by deny policy', value: String(o.denied), num: o.denied },
    { node: 'iam', label: 'Not granted', value: String(o.notGranted), num: o.notGranted },
    { node: 'analyst', label: 'Permissions in role', value: String(o.listed), num: o.listed },
    { node: 'exports', label: 'Old export delete', value: o.deletes ? 'allowed' : 'refused', tone: o.deletes ? 'bad' : 'good' },
    { node: 'raw', label: 'Bucket policy change', value: o.policy ? 'allowed' : 'refused', tone: o.policy ? 'bad' : 'good' },
    { node: 'hr', label: 'Salaries file read', value: o.salaries ? 'yes' : 'no', tone: o.salaries ? 'bad' : 'good' },
  ]
}

const ATTACHED: Record<GiamLevel, string> = {
  bucket: 'allow policy on bucket reports-exports',
  project: 'allow policy on project reports-prod',
  folder: 'allow policy on folder data',
}

export function giamConfig(ctx: SimContext): ConfigFile[] {
  const s = giamParams(ctx.params)
  const o = giamOutcome(s)
  const condition = s.guard === 'condition'
    ? `\n  condition:\n    title: exports-2026-only\n    expression: >-\n      resource.type == "storage.googleapis.com/Object" &&\n      resource.name.startsWith(\n        "${GIAM_PREFIX}")`
    : ''
  return [
    { node: 'iam', path: ATTACHED[s.level], text: `bindings:\n- members:\n  - group:${GIAM_GROUP}\n  role: ${GIAM_ROLES[s.role].name}${condition}` },
    {
      node: 'hr',
      path: 'deny policies on project hr-prod',
      text: s.guard === 'deny'
        ? `rules:\n- denyRule:\n    deniedPrincipals:\n    - principalSet://goog/group/${GIAM_GROUP}\n    deniedPermissions:\n    - storage.googleapis.com/objects.*`
        : '(none attached)',
    },
    {
      node: 'analyst',
      path: 'this example',
      text: `folder data\n  project reports-prod: reports-exports, reports-raw\n  project hr-prod: hr-salaries\n${GIAM_ROLES[s.role].title}: ${o.listed} permissions listed\nallowed ${o.allowed}, deny policy ${o.denied}, not granted ${o.notGranted}`,
    },
  ]
}
