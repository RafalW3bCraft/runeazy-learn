import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── How Azure RBAC decides one request: control plane, data plane and the account key ──
//
// Microsoft Learn, "What is Azure RBAC?" and "Understand Azure role definitions": a role assignment is a security
// principal (a user, group, service principal or managed identity in Microsoft Entra ID), a role definition and a
// scope (management group, subscription, resource group or resource). Lower scopes inherit role permissions from
// higher ones, and RBAC is additive: effective permissions are the sum of the role assignments. Azure Resource
// Manager first checks deny assignments, then whether the action is in the user's roles at that scope:
// Actions - NotActions for management (control plane) actions and DataActions - NotDataActions for data actions.
// Control plane access is not inherited to the data plane, so Owner (Actions "*") cannot read blobs with a
// Microsoft Entra token by default; Storage Blob Data Reader carries the data action
// Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read. The documented caveat: a role with
// Microsoft.Storage/storageAccounts/listkeys/action (Contributor, Owner) can fetch the account key and read data
// with Shared Key; the Azure portal tries the key first when the user holds that action, otherwise the Microsoft
// Entra account ("Choose how to authorize access to blob data in the Azure portal"). Setting AllowSharedKeyAccess to
// false makes Azure Storage reject every Shared Key request with 403; null or true permits it.
//
// This example: the Microsoft Entra security group report-analysts gets one role assignment, at subscription
// sub-analytics, resource group rg-reports or storage account streports. Five requests: view streports (control
// plane read), read a blob in streports (data), delete streports (control plane delete), read a payroll blob in
// storage account sthr in resource group rg-hr (data), and create a role assignment on rg-reports. Each role is
// modelled by the documented actions these five requests need (Reader */read; Contributor * with
// Microsoft.Authorization/*/Write among its NotActions; Owner *; Storage Blob Data Reader as listed).
// Simplifications: one role assignment; no deny assignment applies (customer-created deny assignments are in private
// preview; Azure creates them, for example for deployment stacks), so the deny step is shown but never fires; data
// requests follow the portal's documented order (account key if the role holds listKeys and Shared Key is allowed,
// otherwise Microsoft Entra ID), and portal navigation, which also needs a control plane role such as Reader, is left
// out; Shared Key access is one setting for both accounts; conditions (ABAC), SAS tokens and propagation delay (up
// to 10 minutes) are not modelled. Names are illustrative.

export type AzrbacRole = 'reader' | 'contributor' | 'owner' | 'blobreader'
export type AzrbacScope = 'subscription' | 'group' | 'account'
export interface AzrbacSetup { role: AzrbacRole; scope: AzrbacScope; sharedKey: boolean }
export type AzrbacDecision = 'allow' | 'allow-key' | 'allow-entra' | 'out-of-scope' | 'not-in-role' | 'not-actions' | 'no-data-action'

export const AZRBAC_GROUP = 'report-analysts'
export const AZRBAC_LISTKEYS = 'Microsoft.Storage/storageAccounts/listkeys/action'
export const AZRBAC_BLOB_READ = 'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read'

export const AZRBAC_REQUESTS = [
  { id: 'view', plane: 'control', action: 'Microsoft.Storage/storageAccounts/read', group: 'rg-reports', target: 'streports', node: 'reports', label: 'view streports' },
  { id: 'read', plane: 'data', action: AZRBAC_BLOB_READ, group: 'rg-reports', target: 'streports', node: 'reports', label: 'read exports/2026-q3.csv' },
  { id: 'delete', plane: 'control', action: 'Microsoft.Storage/storageAccounts/delete', group: 'rg-reports', target: 'streports', node: 'reports', label: 'delete streports' },
  { id: 'payroll', plane: 'data', action: AZRBAC_BLOB_READ, group: 'rg-hr', target: 'sthr', node: 'hr', label: 'read payroll/2026-11.csv' },
  { id: 'assign', plane: 'control', action: 'Microsoft.Authorization/roleAssignments/write', group: 'rg-reports', target: '', node: 'arm', label: 'assign a role on rg-reports' },
] as const
export type AzrbacRequest = (typeof AZRBAC_REQUESTS)[number]

/** The parts of each built-in role definition that matter for the five requests. */
export const AZRBAC_ROLES: Record<AzrbacRole, { name: string; actions: readonly string[]; notActions: readonly string[]; dataActions: readonly string[] }> = {
  reader: { name: 'Reader', actions: ['*/read'], notActions: [], dataActions: [] },
  contributor: { name: 'Contributor', actions: ['*'], notActions: ['Microsoft.Authorization/*/Delete', 'Microsoft.Authorization/*/Write', 'Microsoft.Authorization/elevateAccess/Action'], dataActions: [] },
  owner: { name: 'Owner', actions: ['*'], notActions: [], dataActions: [] },
  blobreader: {
    name: 'Storage Blob Data Reader',
    actions: ['Microsoft.Storage/storageAccounts/blobServices/containers/read', 'Microsoft.Storage/storageAccounts/blobServices/generateUserDelegationKey/action'],
    notActions: [],
    dataActions: [AZRBAC_BLOB_READ],
  },
}

export const AZRBAC_SCOPE_NAME: Record<AzrbacScope, string> = { subscription: 'subscription sub-analytics', group: 'resource group rg-reports', account: 'storage account streports' }
export const AZRBAC_SCOPE_ID: Record<AzrbacScope, string> = {
  subscription: '/subscriptions/SUB_ID',
  group: '/subscriptions/SUB_ID/resourceGroups/rg-reports',
  account: '/subscriptions/SUB_ID/resourceGroups/rg-reports/providers/Microsoft.Storage/storageAccounts/streports',
}

export function azrbacParams(params: Params): AzrbacSetup {
  return { role: String(p(params, 'role', 'contributor')) as AzrbacRole, scope: String(p(params, 'scope', 'subscription')) as AzrbacScope, sharedKey: Boolean(p(params, 'sharedKey', true)) }
}

/** Does an action string (with * wildcards, case-insensitive like Azure) match a concrete action? */
export function azrbacMatches(pattern: string, action: string) {
  const re = new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i')
  return re.test(action)
}

/** Actions - NotActions = effective management permissions. */
export function azrbacHasAction(role: AzrbacRole, action: string) {
  const r = AZRBAC_ROLES[role]
  return r.actions.some((a) => azrbacMatches(a, action)) && !r.notActions.some((a) => azrbacMatches(a, action))
}

/** DataActions - NotDataActions = effective data permissions (no role here has NotDataActions). */
export function azrbacHasDataAction(role: AzrbacRole, action: string) {
  return AZRBAC_ROLES[role].dataActions.some((a) => azrbacMatches(a, action))
}

/** Is the request's resource at or below the assignment's scope? */
function covers(scope: AzrbacScope, r: AzrbacRequest) {
  if (scope === 'subscription') return true
  if (scope === 'group') return r.group === 'rg-reports'
  return r.target === 'streports'
}

/** The documented steps: deny assignments (none apply here), then the role's actions at that scope. */
export function azrbacDecide(s: AzrbacSetup, r: AzrbacRequest): AzrbacDecision {
  if (!covers(s.scope, r)) return 'out-of-scope'
  if (r.plane === 'control') {
    if (azrbacHasAction(s.role, r.action)) return 'allow'
    return AZRBAC_ROLES[s.role].actions.some((a) => azrbacMatches(a, r.action)) ? 'not-actions' : 'not-in-role'
  }
  if (s.sharedKey && azrbacHasAction(s.role, AZRBAC_LISTKEYS)) return 'allow-key'
  return azrbacHasDataAction(s.role, r.action) ? 'allow-entra' : 'no-data-action'
}

export const azrbacAllowed = (d: AzrbacDecision) => d === 'allow' || d === 'allow-key' || d === 'allow-entra'

export function azrbacOutcome(s: AzrbacSetup) {
  const decisions = AZRBAC_REQUESTS.map((r) => ({ r, d: azrbacDecide(s, r) }))
  const count = (f: (x: (typeof decisions)[number]) => boolean) => decisions.filter(f).length
  const read = decisions[1].d
  return {
    decisions,
    allowed: count((x) => azrbacAllowed(x.d)),
    denied: count((x) => !azrbacAllowed(x.d)),
    control: count((x) => x.r.plane === 'control' && azrbacAllowed(x.d)),
    viaKey: count((x) => x.d === 'allow-key'),
    viaEntra: count((x) => x.d === 'allow-entra'),
    report: read === 'allow-key' ? 'via account key' : read === 'allow-entra' ? 'via Entra ID' : 'denied',
    payroll: azrbacAllowed(decisions[3].d),
    deletes: azrbacAllowed(decisions[2].d),
    assigns: azrbacAllowed(decisions[4].d),
  }
}

export function azrbacWhy(s: AzrbacSetup, d: AzrbacDecision) {
  const role = AZRBAC_ROLES[s.role].name
  if (d === 'allow') return `allowed: ${role} on ${AZRBAC_SCOPE_NAME[s.scope]} includes the action`
  if (d === 'allow-key') return `allowed with the account key: ${role} includes listKeys and Shared Key is allowed`
  if (d === 'allow-entra') return `allowed with a Microsoft Entra token: ${role} has the data action`
  if (d === 'out-of-scope') return `denied: no role assignment at this scope or above (${role} is on ${AZRBAC_SCOPE_NAME[s.scope]})`
  if (d === 'not-actions') return `denied: Microsoft.Authorization/*/Write is in ${role}'s NotActions`
  if (d === 'not-in-role') return `denied: ${role} does not include this action`
  return s.sharedKey || !azrbacHasAction(s.role, AZRBAC_LISTKEYS)
    ? `denied: ${role} has no DataActions, and control plane access does not reach data`
    : `denied: Shared Key is disallowed, and ${role} has no DataActions`
}

/** The five requests in turn, each authorized, then a pause. */
export function azrbacCycle(round: number, ctx: SimContext) {
  const s = azrbacParams(ctx.params)
  const o = azrbacOutcome(s)
  const i = round % (AZRBAC_REQUESTS.length + 1)
  if (i === AZRBAC_REQUESTS.length) return 1.6
  const { r, d } = o.decisions[i]
  const ok = azrbacAllowed(d)
  if (r.plane === 'control') {
    const hops = r.node === 'arm' ? ['analyst', 'arm'] : ['analyst', 'arm', r.node]
    if (ok) ctx.emit({ hops, color: COLORS.request, tag: r.label, back: true, backColor: COLORS.hit, backTag: '200 OK' })
    else ctx.emit({ hops, color: COLORS.request, tag: r.label, dropAt: 1, dropTag: '403 AuthorizationFailed' })
  } else if (d === 'allow-key') {
    ctx.emit({ hops: ['analyst', 'arm', r.node], color: COLORS.sync, tag: 'listKeys', back: true, backColor: COLORS.sync, backTag: 'account key' })
    ctx.emit({ hops: ['analyst', r.node], color: COLORS.request, tag: `${r.label} (Shared Key)`, back: true, backColor: COLORS.hit, backTag: '200 OK', delay: 0.8 })
  } else {
    ctx.emit({ hops: ['analyst', 'entra'], color: COLORS.sync, tag: 'token', back: true, backColor: COLORS.sync, backTag: `token, group ${AZRBAC_GROUP}` })
    if (ok) ctx.emit({ hops: ['analyst', r.node], color: COLORS.request, tag: r.label, back: true, backColor: COLORS.hit, backTag: '200 OK', delay: 0.8 })
    else ctx.emit({ hops: ['analyst', r.node], color: COLORS.request, tag: r.label, dropAt: 1, dropTag: '403 AuthorizationPermissionMismatch', delay: 0.8 })
  }
  ctx.log(r.plane === 'control' ? 'arm' : r.node, `${r.action}${r.target ? ` on ${r.target}` : ' on rg-reports'} -> ${azrbacWhy(s, d)}`, ok ? (d === 'allow-key' ? 'warn' : 'ok') : 'err')
  return 1.4
}

export function azrbacStats(ctx: SimContext): Stat[] {
  const s = azrbacParams(ctx.params)
  const o = azrbacOutcome(s)
  return [
    { node: 'analyst', label: 'Requests allowed', value: String(o.allowed), num: o.allowed },
    { node: 'analyst', label: 'Role assigned', value: AZRBAC_ROLES[s.role].name },
    { node: 'entra', label: 'Reads via Entra ID', value: String(o.viaEntra), num: o.viaEntra },
    { node: 'arm', label: 'Control plane allowed', value: String(o.control), num: o.control },
    { node: 'arm', label: 'Account delete', value: o.deletes ? 'allowed' : 'denied', tone: o.deletes ? 'bad' : 'good' },
    { node: 'reports', label: 'Report blob read', value: o.report, tone: o.report === 'via Entra ID' ? 'good' : o.report === 'denied' ? 'neutral' : 'bad' },
    { node: 'reports', label: 'Reads via account key', value: String(o.viaKey), num: o.viaKey, tone: o.viaKey ? 'bad' : 'good' },
    { node: 'hr', label: 'Payroll blob read', value: o.payroll ? 'yes' : 'no', tone: o.payroll ? 'bad' : 'good' },
  ]
}

export function azrbacConfig(ctx: SimContext): ConfigFile[] {
  const s = azrbacParams(ctx.params)
  const o = azrbacOutcome(s)
  const r = AZRBAC_ROLES[s.role]
  const list = (xs: readonly string[]) => (xs.length ? xs.map((x) => `  ${x}`).join('\n') : '  (none)')
  return [
    { node: 'arm', path: 'role assignment', text: `principal: group ${AZRBAC_GROUP} (Microsoft Entra ID)\nrole: ${r.name}\nscope: ${AZRBAC_SCOPE_ID[s.scope]}` },
    { node: 'analyst', path: `role definition: ${r.name}`, text: `Actions:\n${list(r.actions)}\nNotActions (some):\n${list(r.notActions)}\nDataActions:\n${list(r.dataActions)}` },
    { node: 'reports', path: 'storage accounts streports and sthr', text: `allowSharedKeyAccess: ${s.sharedKey ? 'true (or not set)' : 'false'}\nallowed ${o.allowed} of 5: ${o.viaKey} with the account key, ${o.viaEntra} with Entra ID` },
  ]
}
