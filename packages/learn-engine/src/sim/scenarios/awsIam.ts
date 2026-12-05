import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── IAM policy evaluation for requests within one account ──
//
// AWS IAM User Guide, "Policy evaluation logic" and "Policy evaluation for requests within a single account": every
// request starts as an implicit deny; an explicit Deny in any applicable policy (SCPs, RCPs, resource-based,
// identity-based, permissions boundary, session) is final; SCPs must allow the action (FullAWSAccess does); then an
// Allow is needed, here from the role's identity-based policy; a permissions boundary limits it: the effective
// permissions are the intersection of the identity-based policy and the boundary, and a boundary grants nothing on its
// own. A role session (the orders app on EC2) sends four S3 requests; the bucket names and keys are this example's.

export type IamIdentity = 'readwrite' | 'broad' | 'read'
export interface IamSetup { identity: IamIdentity; boundary: boolean; deny: boolean }
export type IamDecision = 'allow' | 'explicit' | 'implicit-identity' | 'implicit-boundary'

export const IAM_REQUESTS = [
  { id: 'get', action: 's3:GetObject', bucket: 'orders-bucket', key: 'invoices/1001.pdf' },
  { id: 'put', action: 's3:PutObject', bucket: 'orders-bucket', key: 'invoices/1002.pdf' },
  { id: 'del', action: 's3:DeleteObject', bucket: 'orders-bucket', key: 'invoices/1001.pdf' },
  { id: 'pay', action: 's3:GetObject', bucket: 'payroll-bucket', key: '2026-11.csv' },
] as const
export type IamRequest = (typeof IAM_REQUESTS)[number]

export function iamParams(params: Params): IamSetup {
  return { identity: p(params, 'identity', 'readwrite') as IamIdentity, boundary: Boolean(p(params, 'boundary', false)), deny: Boolean(p(params, 'deny', true)) }
}

function identityAllows(identity: IamIdentity, r: IamRequest) {
  if (identity === 'broad') return true
  if (r.bucket !== 'orders-bucket') return false
  return identity === 'readwrite' ? r.action === 's3:GetObject' || r.action === 's3:PutObject' : r.action === 's3:GetObject'
}

/** The documented order: explicit deny, SCP (FullAWSAccess here), identity-based Allow, permissions boundary. */
export function iamDecide(s: IamSetup, r: IamRequest): IamDecision {
  if (s.deny && r.bucket === 'orders-bucket' && r.action === 's3:DeleteObject') return 'explicit'
  if (!identityAllows(s.identity, r)) return 'implicit-identity'
  if (s.boundary && r.bucket !== 'orders-bucket') return 'implicit-boundary'
  return 'allow'
}

export function iamOutcome(s: IamSetup) {
  const decisions = IAM_REQUESTS.map((r) => ({ r, d: iamDecide(s, r) }))
  const count = (f: (d: IamDecision) => boolean) => decisions.filter((x) => f(x.d)).length
  return {
    decisions,
    allowed: count((d) => d === 'allow'),
    explicit: count((d) => d === 'explicit'),
    implicit: count((d) => d.startsWith('implicit')),
    payroll: decisions[3].d === 'allow',
  }
}

const WHY: Record<IamDecision, string> = {
  allow: 'Allow',
  explicit: 'explicit Deny in the bucket policy',
  'implicit-identity': 'implicit deny: no Allow in the identity policy',
  'implicit-boundary': 'implicit deny: outside the permissions boundary',
}
export const iamWhy = (d: IamDecision) => WHY[d]

/** The four requests in turn, each authorised against the policies, then a pause. */
export function iamCycle(round: number, ctx: SimContext) {
  const s = iamParams(ctx.params)
  const o = iamOutcome(s)
  const i = round % (IAM_REQUESTS.length + 1)
  if (i === IAM_REQUESTS.length) return 1.6
  const { r, d } = o.decisions[i]
  const target = r.bucket === 'orders-bucket' ? 'orders' : 'payroll'
  const short = r.action.replace('s3:', '')
  if (d === 'allow') ctx.emit({ hops: ['app', 's3', target], color: COLORS.request, tag: short, back: true, backColor: COLORS.hit, backTag: '200 OK' })
  else ctx.emit({ hops: ['app', 's3', target], color: COLORS.request, tag: short, dropAt: 1, dropTag: '403 AccessDenied' })
  ctx.log('s3', `${r.action} arn:aws:s3:::${r.bucket}/${r.key} -> ${iamWhy(d)}`, d === 'allow' ? 'ok' : d === 'explicit' ? 'err' : 'warn')
  if (d !== 'allow') ctx.log('app', `An error occurred (AccessDenied) when calling the ${short} operation: Access Denied`, 'err')
  return 1.4
}

export function iamStats(ctx: SimContext): Stat[] {
  const o = iamOutcome(iamParams(ctx.params))
  return [
    { node: 's3', label: 'Requests allowed', value: String(o.allowed), num: o.allowed },
    { node: 's3', label: 'Explicit denies', value: String(o.explicit), num: o.explicit },
    { node: 's3', label: 'Implicit denies', value: String(o.implicit), num: o.implicit },
    { node: 'payroll', label: 'Payroll file read', value: o.payroll ? 'yes' : 'no', tone: o.payroll ? 'bad' : 'good' },
    { node: 'app', label: 'Signs as role', value: 'orders-app' },
    { node: 'orders', label: 'Deletes', value: o.decisions[2].d === 'allow' ? 'allowed' : 'denied', tone: o.decisions[2].d === 'allow' ? 'bad' : 'good' },
  ]
}

const IDENTITY_JSON: Record<IamIdentity, string> = {
  readwrite: '"Action": ["s3:GetObject", "s3:PutObject"],\n"Resource": "arn:aws:s3:::orders-bucket/*"',
  broad: '"Action": "s3:*",\n"Resource": "*"',
  read: '"Action": "s3:GetObject",\n"Resource": "arn:aws:s3:::orders-bucket/*"',
}

export function iamConfig(ctx: SimContext): ConfigFile[] {
  const s = iamParams(ctx.params)
  const files: ConfigFile[] = [
    { node: 'app', path: 'identity policy on role orders-app', text: `"Effect": "Allow",\n${IDENTITY_JSON[s.identity]}` },
    { node: 's3', path: 'permissions boundary', text: s.boundary ? '"Effect": "Allow",\n"Action": "s3:*",\n"Resource": "arn:aws:s3:::orders-bucket/*"' : '(none set)' },
    { node: 'orders', path: 'bucket policy on orders-bucket', text: s.deny ? '"Effect": "Deny",\n"Principal": "*",\n"Action": "s3:DeleteObject",\n"Resource": "arn:aws:s3:::orders-bucket/*"' : '(no statements)' },
  ]
  return files
}
