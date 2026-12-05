import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Client sslmode, pg_hba.conf hostssl lines and an on-path relay ──
//
// PostgreSQL 19 docs 32.19 SSL Support (Table 32.1: eavesdropping and MITM protection per sslmode; prefer is the
// default; with a public CA, verify-ca accepts a server somebody else registered with that CA), 32.1.2 Parameter Key
// Words (allow tries a non-SSL connection first, prefer an SSL one first; require, verify-ca and verify-full only try
// SSL), 20.1 The pg_hba.conf File (the first record matching connection type, address, database and user is used;
// hostssl matches only SSL connections, host both; no matching record means access is denied); REL_19_STABLE auth.c
// (FATAL no pg_hba.conf entry for host ..., no encryption), fe-connect.c (an error during startup makes libpq retry
// with the next encryption method, so allow retries with SSL), fe-secure-common.c (server certificate for "..." does
// not match host name "...") and fe-secure-openssl.c (SSL error: certificate verify failed).
// A shop's app connects to db.shop.example with the sslmode chosen. The server has ssl = on and, with `enforce`, only
// a hostssl line in pg_hba.conf (as Neon's proxy and Supabase's "Enforce SSL" behave); without it, a host line after
// the hostssl line also admits plaintext. `attacker` puts an on-path relay in front of the server (DNS for
// db.shop.example forged to its address). The relay accepts plaintext or TLS from the app, using either a self-signed
// certificate or one a public CA issued for its own name, and opens its own TLS connection to the real server, so it
// reads and can change every query while the app sees nothing wrong.
// Simplifications, named: no GSSAPI; no ~/.postgresql/root.crt, so require does not verify anything; verify-ca and
// verify-full use the operating system's root store as a file (as Neon's docs suggest), so a public CA's certificate
// for another name chains to a trusted root; the relay offers only SCRAM-SHA-256 and the app keeps the default
// channel_binding=prefer, so the relayed password exchange succeeds (channel_binding=require would stop it); network
// allow-lists are not modelled. Server log lines assume log_connections = 'authorization' and log_line_prefix = '%h '.
// 600 queries a minute and the addresses are this example's.

export type PgsecMode = 'disable' | 'allow' | 'prefer' | 'require' | 'verify-ca' | 'verify-full'
export type PgsecAttacker = 'none' | 'selfsigned' | 'publicca'
export interface PgsecSetup { mode: PgsecMode; enforce: boolean; attacker: PgsecAttacker }
export type PgsecKind = 'ok' | 'plaintext' | 'hba' | 'mitm' | 'certfail' | 'namefail'

export const PGSEC_QPM = 600
export const PGSEC_HOST = 'db.shop.example'
export const PGSEC_SERVER_IP = '203.0.113.10'
export const PGSEC_APP_IP = '192.0.2.15'
export const PGSEC_RELAY_IP = '198.51.100.66'
export const PGSEC_RELAY_NAME = 'relay.attacker.example'
const HBA_SSL = 'hostssl  all  all  0.0.0.0/0  scram-sha-256'
const HBA_ANY = 'host     all  all  0.0.0.0/0  scram-sha-256'
const TLS_LOG = 'SSL enabled (protocol=TLSv1.3, cipher=TLS_AES_256_GCM_SHA384, bits=256)'
const MODES: PgsecMode[] = ['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full']

export function pgsecParams(params: Params): PgsecSetup {
  const mode = String(p(params, 'mode', 'require')) as PgsecMode
  return {
    mode: MODES.includes(mode) ? mode : 'require',
    enforce: Boolean(p(params, 'enforce', true)),
    attacker: p(params, 'attacker', 'none') as PgsecAttacker,
  }
}

/** What the client checks about the server's certificate. */
export function pgsecCheck(mode: PgsecMode) {
  return mode === 'verify-full' ? 'CA and host name' : mode === 'verify-ca' ? 'CA chain only' : 'not checked'
}

export function pgsecOutcome(s: PgsecSetup) {
  const tls = s.mode !== 'disable' && s.mode !== 'allow'
  const check = pgsecCheck(s.mode)
  const base = { check, attempts: 1, exposed: 0, failed: 0, relayUsed: false, to: PGSEC_SERVER_IP, from: PGSEC_APP_IP }
  if (s.attacker === 'none') {
    // plaintext first (disable, allow) meets pg_hba.conf; prefer and stronger start with SSL, which hostssl accepts
    if (!tls && s.enforce) {
      if (s.mode === 'allow') {
        return { ...base, kind: 'ok' as PgsecKind, attempts: 2, encrypted: true, line: 'line 1, hostssl', leg: 'not in the path', state: 'Connected over TLS on retry', error: '' }
      }
      return { ...base, kind: 'hba' as PgsecKind, failed: PGSEC_QPM, encrypted: false, line: 'none, no encryption', leg: 'not in the path', state: 'Refused by pg_hba.conf', error: `FATAL:  no pg_hba.conf entry for host "${PGSEC_APP_IP}", user "shop", database "shop", no encryption` }
    }
    if (!tls) return { ...base, kind: 'plaintext' as PgsecKind, encrypted: false, line: 'line 2, host', leg: 'not in the path', state: 'Connected in plaintext', error: '' }
    return { ...base, kind: 'ok' as PgsecKind, encrypted: true, line: 'line 1, hostssl', leg: 'not in the path', state: 'Connected over TLS', error: '' }
  }
  // the relay answers for db.shop.example; its own connection to the server uses TLS, so the hostssl line admits it
  const relayed = { ...base, to: PGSEC_RELAY_IP, from: PGSEC_RELAY_IP, line: 'line 1, hostssl (relay)' }
  if (s.mode === 'verify-ca' && s.attacker === 'selfsigned') {
    return { ...relayed, kind: 'certfail' as PgsecKind, failed: PGSEC_QPM, encrypted: false, line: 'none, never reached', from: '', leg: 'refused by app', state: 'Refused: certificate verify failed', error: 'SSL error: certificate verify failed' }
  }
  if (s.mode === 'verify-full') {
    const self = s.attacker === 'selfsigned'
    return {
      ...relayed, kind: (self ? 'certfail' : 'namefail') as PgsecKind, failed: PGSEC_QPM, encrypted: false, line: 'none, never reached', from: '', leg: 'refused by app',
      state: self ? 'Refused: certificate verify failed' : 'Refused: host name mismatch',
      error: self ? 'SSL error: certificate verify failed' : `server certificate for "${PGSEC_RELAY_NAME}" does not match host name "${PGSEC_HOST}"`,
    }
  }
  return {
    ...relayed, kind: 'mitm' as PgsecKind, exposed: PGSEC_QPM, relayUsed: true, encrypted: tls,
    leg: tls ? (s.attacker === 'publicca' ? "TLS, relay's public cert" : "TLS, relay's own cert") : 'plaintext from the app',
    state: tls ? 'Connected, to the relay' : 'Connected in plaintext, to the relay', error: '',
  }
}

type Step = (ctx: SimContext) => void

function pgsecSteps(s: PgsecSetup): Step[] {
  const o = pgsecOutcome(s)
  const relay = s.attacker !== 'none'
  const target = relay ? 'relay' : 'db'
  const certNote = s.attacker === 'publicca' ? `a public CA's certificate for ${PGSEC_RELAY_NAME}` : 'a self-signed certificate'
  const resolve: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'dns'], color: COLORS.request, tag: PGSEC_HOST, back: true, backColor: relay ? COLORS.error : COLORS.hit, backTag: o.to })
    ctx.log('dns', `${PGSEC_HOST}.  300  IN  A  ${o.to}${relay ? '   (forged: the relay)' : ''}`, relay ? 'warn' : 'info')
  }
  const hello: Step = (ctx) => {
    const tls = s.mode !== 'disable' && s.mode !== 'allow'
    if (!tls) {
      ctx.emit({ hops: ['app', target], color: COLORS.request, tag: 'StartupMessage, no SSL' })
      ctx.log('app', `sslmode=${s.mode}: ${s.mode === 'allow' ? 'try plaintext first' : 'plaintext only'}`, s.mode === 'disable' ? 'warn' : 'info')
    } else {
      ctx.emit({ hops: ['app', target], color: COLORS.request, tag: 'SSLRequest', back: true, backColor: COLORS.hit, backTag: "'S'" })
      ctx.log('app', `sslmode=${s.mode}: SSL only${s.mode === 'prefer' ? ', plaintext if SSL fails' : ''}; server certificate ${o.check}`, 'info')
      if (relay) ctx.log('relay', `TLS with the app using ${certNote}`, 'warn')
    }
  }
  const steps: Step[] = [resolve, hello]
  if (o.kind === 'hba') {
    steps.push((ctx) => {
      ctx.emit({ hops: ['app', 'db'], color: COLORS.request, tag: 'user shop, no SSL', dropAt: 1, dropTag: 'no pg_hba.conf entry' })
      ctx.log('db', `${PGSEC_APP_IP} ${o.error}`, 'err')
      ctx.log('app', `connection failed: ${o.error}`, 'err')
    }, (ctx) => {
      ctx.emit({ hops: ['app', 'db'], color: COLORS.error, tag: 'SELECT ...', dropAt: 1, dropTag: 'no connection' })
      ctx.log('app', `${PGSEC_QPM} queries a minute fail: sslmode=disable never asks for SSL`, 'err')
    })
  } else if (o.kind === 'certfail' || o.kind === 'namefail') {
    steps.push((ctx) => {
      ctx.emit({ hops: ['app', 'relay'], color: COLORS.request, tag: 'TLS handshake', back: true, backColor: COLORS.error, backTag: o.kind === 'namefail' ? PGSEC_RELAY_NAME : 'self-signed' })
      ctx.log('app', `connection to server at "${PGSEC_HOST}" (${PGSEC_RELAY_IP}), port 5432 failed: ${o.error}`, 'err')
      ctx.log('relay', 'the app closed the connection before sending a password or a query', 'info')
    }, (ctx) => {
      ctx.emit({ hops: ['app', 'relay'], color: COLORS.error, tag: 'SELECT ...', dropAt: 1, dropTag: 'no connection' })
      ctx.log('app', `${PGSEC_QPM} queries a minute fail, loudly, instead of passing through the relay`, 'warn')
    })
  } else {
    steps.push((ctx) => {
      if (s.mode === 'allow' && o.attempts === 2) {
        ctx.emit({ hops: ['app', 'db'], color: COLORS.request, tag: 'user shop, no SSL', dropAt: 1, dropTag: 'no pg_hba.conf entry' })
        ctx.emit({ hops: ['app', 'db'], color: COLORS.request, tag: 'SSLRequest', back: true, backColor: COLORS.hit, backTag: "'S'", delay: 1 })
        ctx.log('db', `${PGSEC_APP_IP} FATAL:  no pg_hba.conf entry for host "${PGSEC_APP_IP}", user "shop", database "shop", no encryption`, 'warn')
        ctx.log('app', 'sslmode=allow: plaintext refused, retrying with SSL', 'info')
      }
      if (relay) {
        ctx.emit({ hops: ['relay', 'db'], color: COLORS.sync, tag: 'SSLRequest, user shop', back: true, backColor: COLORS.hit, backTag: 'hostssl line 1' })
        ctx.log('relay', `opened its own TLS connection to ${PGSEC_SERVER_IP} and relays the SCRAM exchange`, 'warn')
      }
      ctx.emit({ hops: relay ? ['app', 'relay', 'db'] : ['app', 'db'], color: COLORS.request, tag: 'SCRAM-SHA-256', back: true, backColor: COLORS.hit, backTag: 'AuthenticationOk', delay: s.mode === 'allow' && o.attempts === 2 ? 1.6 : 0 })
      if (o.encrypted || relay) ctx.log('db', `${o.from} LOG:  connection authorized: user=shop database=shop ${TLS_LOG}`, relay ? 'warn' : 'info')
      else ctx.log('db', `${o.from} LOG:  connection authorized: user=shop database=shop`, 'warn')
      if (relay) ctx.log('db', `the session comes from ${PGSEC_RELAY_IP}, the relay, over TLS: line 1, hostssl, matched`, 'warn')
    }, (ctx) => {
      ctx.emit({ hops: relay ? ['app', 'relay', 'db'] : ['app', 'db'], color: COLORS.request, tag: 'SELECT * FROM orders', back: true, backColor: COLORS.hit, backTag: 'rows' })
      if (relay) {
        ctx.log('relay', `reads every query and row in clear: ${PGSEC_QPM} a minute`, 'err')
        ctx.log('app', 'no error: the app believes it is talking to the server', 'warn')
      } else ctx.log('app', `${PGSEC_QPM} queries a minute over ${o.encrypted ? 'TLS' : 'plaintext'}`, o.encrypted ? 'ok' : 'warn')
    })
  }
  steps.push(() => {})
  return steps
}

/** One step of the connection per cycle, then a pause before it repeats. */
export function pgsecCycle(round: number, ctx: SimContext) {
  const steps = pgsecSteps(pgsecParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

const relay = (s: PgsecSetup) => s.attacker !== 'none'

export function pgsecStats(ctx: SimContext): Stat[] {
  const s = pgsecParams(ctx.params)
  const o = pgsecOutcome(s)
  const refused = o.kind === 'hba' || o.kind === 'certfail' || o.kind === 'namefail'
  return [
    { node: 'app', label: 'Failed queries / min', value: String(o.failed), num: o.failed, tone: o.failed ? 'bad' : 'good', failure: refused ? o.state : undefined },
    { node: 'app', label: 'Server identity check', value: o.check, tone: s.mode === 'verify-full' ? 'good' : undefined },
    { node: 'app', label: 'Connect attempts', value: String(o.attempts), num: o.attempts },
    { node: 'app', label: 'Leaves the app as', value: refused ? 'no connection' : o.encrypted ? 'TLS' : 'plaintext', tone: refused ? undefined : o.encrypted ? 'good' : 'bad' },
    { node: 'dns', label: 'Name resolves to', value: relay(s) ? `relay, ${o.to}` : `server, ${o.to}`, tone: relay(s) ? 'bad' : undefined },
    { node: 'relay', label: 'Queries exposed / min', value: String(o.exposed), num: o.exposed, tone: o.exposed ? 'bad' : 'good' },
    { node: 'relay', label: 'Relay in the path', value: o.leg },
    { node: 'db', label: 'pg_hba.conf line matched', value: o.line },
    { node: 'db', label: 'Connection state', value: o.state, tone: o.kind === 'ok' ? 'good' : 'bad' },
  ]
}

export function pgsecConfig(ctx: SimContext): ConfigFile[] {
  const s = pgsecParams(ctx.params)
  const verify = s.mode === 'verify-ca' || s.mode === 'verify-full'
  return [
    {
      node: 'app',
      path: 'connection string (app)',
      text: [
        `postgresql://shop@${PGSEC_HOST}:5432/shop?sslmode=${s.mode}`,
        verify ? '  &sslrootcert=/etc/ssl/certs/ca-certificates.crt' : '# no root certificate: nothing to verify against',
        '# channel_binding left at its default, prefer',
      ].join('\n'),
    },
    {
      node: 'db',
      path: 'pg_hba.conf (server)',
      text: [
        "# postgresql.conf: ssl = on, log_connections = 'authorization', log_line_prefix = '%h '",
        '# TYPE   DATABASE USER ADDRESS    METHOD',
        HBA_SSL,
        s.enforce ? '# no host line: plaintext matches nothing' : HBA_ANY,
      ].join('\n'),
    },
    {
      node: 'relay',
      path: 'relay',
      text: s.attacker === 'none'
        ? '# not in the path: DNS points at the server'
        : [`listens on ${PGSEC_RELAY_IP}:5432, DNS for ${PGSEC_HOST} forged`, s.attacker === 'publicca' ? `certificate: CN=${PGSEC_RELAY_NAME}, from a public CA` : 'certificate: self-signed', `upstream: ${PGSEC_SERVER_IP}:5432 with sslmode=require`].join('\n'),
    },
  ]
}
