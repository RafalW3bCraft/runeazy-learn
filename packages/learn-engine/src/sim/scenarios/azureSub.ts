import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Scope inheritance in Azure, taught through resource locks ──
//
// What is Azure Resource Manager? (Microsoft Learn): four levels of management scope, management groups,
// subscriptions, resource groups and resources; lower levels inherit settings from higher ones; each resource exists
// in only one resource group; deleting a resource group deletes all the resources in it. Lock your Azure resources
// (Microsoft Learn): a lock can be set on a subscription, a resource group or a resource, not on a management group;
// CanNotDelete lets authorized users read and modify but not delete; ReadOnly lets them read but not delete or
// update; a lock at a parent scope is inherited by every resource in that scope, even ones added later, and the most
// restrictive lock in the chain wins; a Delete lock on one resource blocks deleting its resource group as a whole
// (no partial deletion); locks apply to control plane operations (https://management.azure.com) only, not data plane
// ones, so a lock on a storage account does not protect the blobs in it; locks block POST calls, so a ReadOnly lock
// on a storage account stops listing its keys. REST API reference: Storage Accounts - Delete is DELETE, Update is
// PATCH, List Keys is POST on management.azure.com; Delete Blob is DELETE on the account's blob endpoint.
//
// Here the management group corp holds the subscription prod, which holds the resource group rg-shop with this
// example's 4 resources: the storage account stshop01, a VM, its disk and its network interface. You place one lock
// (CanNotDelete or ReadOnly) at one scope and try one of five operations. Simplifications: one lock at a time; only
// the five operations listed; the operator is assumed to have every Azure RBAC permission needed (a lock overrides
// permissions); readings are the state once the lock exists; other reasons a delete can fail (a backup, a dependent
// resource in another group, a lock added by a service) are not modelled; the resource group deletion order and its
// retries are not modelled.

export interface AzsubSetup { scope: string; lock: string; op: string }

export const AZSUB_RESOURCES = 4
export const AZSUB_OPS = [
  { id: 'delete-rg', name: 'Delete the resource group', method: 'DELETE', plane: 'control', kind: 'delete', target: 'rg' },
  { id: 'delete-sa', name: 'Delete the storage account', method: 'DELETE', plane: 'control', kind: 'delete', target: 'storage' },
  { id: 'update', name: 'Change a setting', method: 'PATCH', plane: 'control', kind: 'update', target: 'storage' },
  { id: 'listkeys', name: 'List account keys', method: 'POST', plane: 'control', kind: 'post', target: 'storage' },
  { id: 'blob', name: 'Delete a blob', method: 'DELETE', plane: 'data', kind: 'delete', target: 'storage' },
] as const
export type AzsubOp = (typeof AZSUB_OPS)[number]

const LEVEL: Record<string, string> = { CanNotDelete: 'CanNotDelete', ReadOnly: 'ReadOnly' }

export function azsubParams(params: Params): AzsubSetup {
  return { scope: String(p(params, 'scope', 'none')), lock: String(p(params, 'lock', 'CanNotDelete')), op: String(p(params, 'op', 'delete-rg')) }
}

/** Whether a lock of `level`, set at a scope that covers the operation's target, blocks the operation. */
function blocks(level: string, op: AzsubOp) {
  if (op.plane === 'data') return false
  if (op.kind === 'delete') return true
  return level === 'ReadOnly'
}

export function azsubOutcome(s: AzsubSetup) {
  const level = LEVEL[s.lock] ?? 'CanNotDelete'
  const op = AZSUB_OPS.find((o) => o.id === s.op) ?? AZSUB_OPS[0]
  // A lock exists only at a scope that supports one: never on a management group.
  const placed = s.scope === 'sub' || s.scope === 'rg' || s.scope === 'storage'
  const onSub = placed && s.scope === 'sub'
  const onGroup = placed && (s.scope === 'sub' || s.scope === 'rg')
  const onStorage = placed
  // A group delete is blocked by a lock on the group or above it, or on any resource inside it.
  const covers = op.target === 'rg' ? placed : onStorage
  const isBlocked = covers && blocks(level, op)
  const deleted = isBlocked ? 0 : op.id === 'delete-rg' ? AZSUB_RESOURCES : op.id === 'delete-sa' ? 1 : 0
  const blockedOps = AZSUB_OPS.filter((o) => (o.target === 'rg' ? placed : onStorage) && blocks(level, o)).length
  const where = (own: boolean, inherited: boolean) => (!inherited ? 'None' : own ? `${level}` : `${level} (inherited)`)
  return {
    level, op: op.id, opName: op.name, method: op.method, plane: op.plane,
    placed, refused: s.scope === 'mg',
    subLock: onSub ? level : 'None',
    groupLock: where(s.scope === 'rg', onGroup),
    storageLock: where(s.scope === 'storage', onStorage),
    blocked: isBlocked, deleted, blockedOps,
    groupLeft: op.id === 'delete-rg' && !isBlocked ? 0 : AZSUB_RESOURCES - (op.id === 'delete-sa' && !isBlocked ? 1 : 0),
  }
}

const SCOPE_PATH: Record<string, string> = {
  sub: '/subscriptions/{prod}',
  rg: '/subscriptions/{prod}/resourceGroups/rg-shop',
  storage: '/subscriptions/{prod}/resourceGroups/rg-shop/providers/Microsoft.Storage/storageAccounts/stshop01',
}

/** Each cycle: the operator sends the chosen request, then the lock is shown flowing down the scopes, then a pause. */
export function azsubCycle(round: number, ctx: SimContext) {
  const s = azsubParams(ctx.params)
  const o = azsubOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    const hops = o.op === 'delete-rg' ? ['ops', 'sub', 'rg'] : ['ops', 'sub', 'rg', 'storage']
    const tag = `${o.method} ${o.plane === 'data' ? 'blob' : o.op === 'delete-rg' ? 'rg-shop' : 'stshop01'}`
    if (o.blocked) {
      ctx.emit({ hops, color: COLORS.request, tag })
      ctx.emit({ hops: [...hops].reverse(), color: COLORS.error, tag: `blocked by ${o.level}`, reply: true, delay: 1.1 })
    } else {
      ctx.emit({ hops, color: o.plane === 'data' ? COLORS.miss : COLORS.request, tag, back: true, backColor: COLORS.hit, backTag: o.deleted ? `${o.deleted} deleted` : 'done' })
    }
    const target = o.plane === 'data' ? 'https://stshop01.blob.core.windows.net/orders/2026-12-05.json' : o.op === 'delete-rg' ? SCOPE_PATH.rg : SCOPE_PATH.storage + (o.op === 'listkeys' ? '/listKeys' : '')
    ctx.log(o.op === 'delete-rg' ? 'rg' : 'storage', `${o.method} ${target}: ${o.blocked ? `blocked by a ${o.level} lock (this model's message)` : o.plane === 'data' ? 'data plane request, locks do not apply' : o.deleted ? `${o.deleted} resource${o.deleted > 1 ? 's' : ''} deleted` : 'succeeded'}`, o.blocked ? 'err' : 'ok')
  } else {
    if (o.refused) {
      ctx.log('mg', 'A lock cannot be added to a management group: nothing below corp is locked', 'warn')
    } else if (o.placed) {
      const chain = s.scope === 'sub' ? ['sub', 'rg', 'storage'] : s.scope === 'rg' ? ['rg', 'storage'] : []
      if (chain.length) ctx.emit({ hops: chain, color: COLORS.sync, tag: `${o.level} inherited` })
      ctx.log(s.scope, `lock shop-lock (${o.level}) at ${SCOPE_PATH[s.scope]}${chain.length ? ': inherited by every resource below' : ''}`, 'info')
    } else {
      ctx.log('sub', 'no locks in the subscription', 'info')
    }
  }
  return 1.3
}

export function azsubStats(ctx: SimContext): Stat[] {
  const s = azsubParams(ctx.params)
  const o = azsubOutcome(s)
  return [
    { node: 'ops', label: 'Resources deleted', value: String(o.deleted), num: o.deleted, tone: o.deleted ? 'bad' : 'neutral' },
    { node: 'ops', label: 'Request result', value: o.blocked ? 'Blocked' : 'Allowed', tone: o.blocked ? 'bad' : 'good' },
    { node: 'mg', label: 'Management group lock', value: 'Not supported', tone: o.refused ? 'bad' : 'neutral' },
    { node: 'sub', label: 'Subscription lock', value: o.subLock },
    { node: 'rg', label: 'Resource group lock', value: o.groupLock },
    { node: 'rg', label: 'Resources left in group', value: String(o.groupLeft), num: o.groupLeft },
    { node: 'storage', label: 'Storage account lock', value: o.storageLock },
    { node: 'storage', label: 'Operations blocked', value: `${o.blockedOps} of 5`, num: o.blockedOps },
    { node: 'storage', label: 'Request plane', value: o.plane === 'data' ? 'Data plane' : 'Control plane' },
  ]
}

const CLI: Record<string, string> = {
  'delete-rg': 'az group delete --name rg-shop',
  'delete-sa': 'az storage account delete \\\n  --name stshop01 --resource-group rg-shop',
  update: 'az storage account update \\\n  --name stshop01 --resource-group rg-shop \\\n  --min-tls-version TLS1_2',
  listkeys: 'az storage account keys list \\\n  --account-name stshop01 --resource-group rg-shop',
  blob: 'az storage blob delete --account-name stshop01 \\\n  --container-name orders --name 2026-12-05.json \\\n  --auth-mode login',
}

export function azsubConfig(ctx: SimContext): ConfigFile[] {
  const s = azsubParams(ctx.params)
  const o = azsubOutcome(s)
  const lock = o.refused
    ? 'Locks can be set on a subscription, a resource group\nor a resource. You can\'t add a lock to a\nmanagement group, so nothing is locked here.'
    : !o.placed
      ? 'No lock. Every operation is decided by\nAzure RBAC alone.'
      : s.scope === 'sub'
        ? `az lock create --name shop-lock \\\n  --lock-type ${o.level}`
        : s.scope === 'rg'
          ? `az lock create --name shop-lock \\\n  --lock-type ${o.level} --resource-group rg-shop`
          : `az lock create --name shop-lock \\\n  --lock-type ${o.level} --resource-group rg-shop \\\n  --resource-type Microsoft.Storage/storageAccounts \\\n  --resource stshop01`
  return [
    { node: s.scope === 'mg' ? 'mg' : s.scope === 'none' ? 'sub' : s.scope, path: 'the lock', text: lock },
    { node: 'ops', path: 'the request', text: `${CLI[o.op]}\n# ${o.method} on the ${o.plane} plane: ${o.blocked ? 'blocked' : 'allowed'}` },
    { node: 'rg', path: 'rg-shop (this example)', text: 'stshop01   Microsoft.Storage/storageAccounts\nvm-web     Microsoft.Compute/virtualMachines\nvm-web-os  Microsoft.Compute/disks\nvm-web-nic Microsoft.Network/networkInterfaces' },
  ]
}
