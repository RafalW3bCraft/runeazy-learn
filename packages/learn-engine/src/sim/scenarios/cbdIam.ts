import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Keystone Fernet tokens: key rotation against token lifetime ──
//
// Keystone 2025.2 docs, "Fernet - Frequently Asked Questions": a fernet key repository holds one staged key (index 0,
// decrypts only, the next primary), one primary key (the highest index, the only key that encrypts new tokens) and
// secondary keys (old primaries, decrypt only). keystone-manage fernet_rotate promotes the staged key, creates a new
// staged key and prunes old secondary keys. Rotate too often and "secondary keys are removed that might still be
// needed to decrypt unexpired tokens": tokens then fail early. Rule: max_active_keys = token_expiration /
// rotation_frequency + 2 (the staged key and a buffer key); when expired tokens must still validate (service
// tokens), (token_expiration + allow_expired_window) / rotation_frequency + 2. Worked example: 24 h tokens, rotation
// every 6 h, max_active_keys=6. A compromised key lets an attacker build their own tokens "until the compromised key
// has been removed from the repository"; a fernet token is a bearer token.
// Keystone configuration options (2025.2): [token] expiration 3600, allow_expired_window 172800 (two days);
// [fernet_tokens] max_active_keys 3. keystone/common/fernet_utils.py (stable/2025.2) rotate_keys: promote 0 to
// max + 1, then purge the lowest indexes while more than max_active_keys - 1 non-staged keys remain.
// Cinder 2025.2 "Using service tokens": with a valid service token, Keystone validates an expired user token, so a
// long chain of operations (Nova to Cinder) survives the user token expiring.
// OVHcloud Public Cloud docs: its Keystone v3 tokens are valid for 24 hours.
//
// Derivation, this model's: a key is staged for one rotation period R, primary for R, then secondary until it is
// pruned at (max_active_keys - 1) * R after it became primary. A token signed at offset u into the primary period
// must decrypt until u + L (L = expiration, plus allow_expired_window when expired tokens must validate), so the share
// of tokens that fail early is (L - (keys - 2) * R) / R, clamped to 0..100%. A stolen key file is usable for at
// most keys * R hours (from its creation as the staged key to its pruning). Simplifications: tokens are issued
// evenly over time; rotation is exactly periodic and the repository is distributed to every Keystone node before the
// next rotation; revocation, the validation cache in keystonemiddleware and clock skew are not modelled; the
// "needed" key count rounds the documented formula up to a whole key.

export type CbiamLife = '1h' | '24h' | 'svc'
export interface CbiamSetup { life: CbiamLife; rotate: number; keys: number }

/** Hours a token must still decrypt: [token] expiration, plus allow_expired_window for the service-token case. */
export const CBIAM_MUST: Record<CbiamLife, number> = { '1h': 1, '24h': 24, svc: 49 }
/** Hours a stolen token works on its own: its expiration (the expired window needs a valid service token too). */
export const CBIAM_TOKEN: Record<CbiamLife, number> = { '1h': 1, '24h': 24, svc: 1 }
const lifeName: Record<CbiamLife, string> = { '1h': '1 h tokens', '24h': '24 h tokens', svc: '1 h tokens + 48 h expired window' }

export function cbiamParams(params: Params): CbiamSetup {
  const l = String(p(params, 'life', '1h'))
  return {
    life: (l === '24h' || l === 'svc' ? l : '1h') as CbiamLife,
    rotate: Math.max(1, Number(p(params, 'rotate', 6))),
    keys: Math.max(3, Number(p(params, 'keys', 3))),
  }
}

export function cbiamOutcome(s: CbiamSetup) {
  const must = CBIAM_MUST[s.life]
  const cover = (s.keys - 2) * s.rotate
  const share = Math.min(1, Math.max(0, (must - cover) / s.rotate))
  const failingPct = Math.round(share * 100)
  const needed = Math.ceil(must / s.rotate) + 2
  return {
    ...s,
    must,
    cover,
    failingPct,
    needed,
    ok: failingPct === 0,
    stolenKey: s.keys * s.rotate,
    stolenToken: CBIAM_TOKEN[s.life],
    rotationsPerDay: Math.round((24 / s.rotate) * 10) / 10,
    /** Shortest time a token lives before its key is pruned (the youngest token of a key). */
    shortest: Math.min(must, cover),
  }
}

type Step = (ctx: SimContext) => void

function cbiamSteps(s: CbiamSetup): Step[] {
  const o = cbiamOutcome(s)
  const issue: Step = (ctx) => {
    ctx.emit({ hops: ['user', 'keystone'], color: COLORS.request, tag: 'POST /v3/auth/tokens', back: true, backColor: COLORS.hit, backTag: 'X-Subject-Token gAAAAA...' })
    ctx.emit({ hops: ['keystone', 'keys'], color: COLORS.sync, tag: 'encrypt with primary key', delay: 0.3 })
    ctx.log('keystone', `token issued, project-scoped, expires in ${CBIAM_TOKEN[s.life]} h`, 'info')
  }
  const use: Step = (ctx) => {
    ctx.emit({ hops: ['user', 'nova', 'keystone'], color: COLORS.request, tag: 'X-Auth-Token', back: true, backColor: COLORS.hit, backTag: '200 token valid' })
    ctx.log('nova', 'keystonemiddleware: token validated by Keystone, request allowed', 'ok')
    if (s.life === 'svc') {
      ctx.emit({ hops: ['nova', 'cinder'], color: COLORS.request, tag: 'user token + X-Service-Token', delay: 0.5 })
      ctx.log('cinder', 'user token and Nova\'s service token both valid', 'ok')
    }
  }
  const rotate: Step = (ctx) => {
    ctx.emit({ hops: ['keystone', 'keys'], color: COLORS.sync, tag: 'keystone-manage fernet_rotate' })
    ctx.log('keys', `rotation every ${s.rotate} h: staged key 0 becomes primary, new key 0 created`, 'info')
    ctx.log('keys', `max_active_keys ${s.keys}: oldest secondary pruned, keys cover ${o.cover} h`, o.ok ? 'info' : 'warn')
  }
  const later: Step = (ctx) => {
    const hops = s.life === 'svc' ? ['nova', 'cinder', 'keystone'] : ['user', 'nova', 'keystone']
    if (o.ok) {
      ctx.emit({ hops, color: COLORS.request, tag: `token at ${o.must} h`, back: true, backColor: COLORS.hit, backTag: '200 token valid' })
      ctx.log('keystone', `a token's key is kept for at least ${o.cover} h, the token needs ${o.must} h: valid until it expires`, 'ok')
    } else {
      ctx.emit({ hops, color: COLORS.request, tag: `token at ${o.cover + s.rotate} h`, dropAt: hops.length - 1, dropTag: 'cannot decrypt: invalid' })
      ctx.log('keystone', `the key that encrypted this token was pruned: ${o.failingPct}% of tokens fail before ${o.must} h`, 'err')
      ctx.log(s.life === 'svc' ? 'cinder' : 'nova', '401 Unauthorized: the user must authenticate again', 'err')
    }
  }
  return [issue, use, rotate, later, () => {}]
}

/** One step per cycle: issue a token, use it, rotate the keys, use the token late in its life. */
export function cbiamCycle(round: number, ctx: SimContext) {
  const steps = cbiamSteps(cbiamParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function cbiamStats(ctx: SimContext): Stat[] {
  const s = cbiamParams(ctx.params)
  const o = cbiamOutcome(s)
  return [
    { node: 'nova', label: 'Tokens failing early', value: `${o.failingPct}%`, num: o.failingPct, tone: o.ok ? 'good' : 'bad', failure: o.ok ? undefined : 'Tokens rejected before they expire' },
    { node: 'keys', label: 'Keys in repository', value: String(s.keys), num: s.keys },
    { node: 'keys', label: 'Keys needed', value: String(o.needed), num: o.needed, tone: s.keys >= o.needed ? 'good' : 'bad' },
    { node: 'keys', label: 'Stolen key usable (h)', value: String(o.stolenKey), num: o.stolenKey },
    { node: 'keystone', label: 'Keys cover (h)', value: String(o.cover), num: o.cover },
    { node: 'keystone', label: 'Rotations a day', value: String(o.rotationsPerDay), num: o.rotationsPerDay },
    { node: 'user', label: 'Stolen token usable (h)', value: String(o.stolenToken), num: o.stolenToken },
    { node: 'cinder', label: 'Must validate for (h)', value: String(o.must), num: o.must },
  ]
}

export function cbiamConfig(ctx: SimContext): ConfigFile[] {
  const s = cbiamParams(ctx.params)
  const o = cbiamOutcome(s)
  return [{
    node: 'keystone',
    path: '/etc/keystone/keystone.conf',
    text: [
      '[token]',
      'provider = fernet',
      `expiration = ${CBIAM_TOKEN[s.life] * 3600}`,
      'allow_expired_window = 172800',
      `# expired tokens validated: ${s.life === 'svc' ? 'yes, Nova sends service tokens' : 'no'}`,
      '',
      '[fernet_tokens]',
      'key_repository = /etc/keystone/fernet-keys/',
      `max_active_keys = ${s.keys}`,
    ].join('\n'),
  }, {
    node: 'keys',
    path: 'this example',
    text: [
      `${lifeName[s.life]}: must decrypt for ${o.must} h`,
      `keystone-manage fernet_rotate every ${s.rotate} h`,
      `keys cover (${s.keys} - 2) x ${s.rotate} = ${o.cover} h`,
      `needed: ceil(${o.must} / ${s.rotate}) + 2 = ${o.needed} keys`,
      `tokens failing early: ${o.failingPct}%`,
      `a stolen key works for up to ${s.keys} x ${s.rotate} = ${o.stolenKey} h`,
    ].join('\n'),
  }]
}
