import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'
import { cycledScenario } from './cycled'

// ── TLS: the handshake's round trips, the certificate check, resumption, 0-RTT and mutual TLS ──
//
// A teaching model of one HTTPS request over a new TCP connection. It counts round trips as the message flows of
// RFC 5246 (TLS 1.2) and RFC 8446 (TLS 1.3) draw them and ignores computation time, so time = round trips x RTT.
// A full handshake sends the server's certificate chain, which the client validates; a resumed handshake uses a
// pre-shared key from an earlier connection and sends no certificate. 0-RTT sends the request with the first flight,
// where it can be replayed. Mutual TLS asks the client for a certificate too.

export type Version = 'tls13' | 'tls12'
export type Resume = 'full' | 'resumed' | '0rtt'
export type Cert = 'valid' | 'expired' | 'wrong-name' | 'unknown-ca'
export type Mtls = 'off' | 'on' | 'missing'
export interface TlsSetup { version: Version; resume: Resume; rtt: number; cert: Cert; mtls: Mtls }

/** What the client reports when the certificate fails, with RFC 8446 6.2 alert names where the RFC defines one. */
const CERT_ALERT: Record<Exclude<Cert, 'valid'>, { alert: string; why: string }> = {
  expired: { alert: 'certificate_expired', why: 'the server certificate is past its notAfter date' },
  'wrong-name': { alert: 'name mismatch', why: 'no dNSName in subjectAltName matches the name requested (RFC 9525); the client aborts, and which alert it sends, if any, varies' },
  'unknown-ca': { alert: 'unknown_ca', why: 'the chain does not reach a trust anchor: an intermediate is missing or the root is not trusted' },
}

export function handshake(setup: TlsSetup) {
  // TLS 1.2 has no 0-RTT: asking for it resumes the session instead.
  const resume: Resume = setup.version === 'tls12' && setup.resume === '0rtt' ? 'resumed' : setup.resume
  const tcpRtts = 1
  const tlsRtts = setup.version === 'tls12' ? (resume === 'full' ? 2 : 1) : resume === '0rtt' ? 0 : 1
  const certificateSent = resume === 'full'
  // A resumed handshake authenticates with the key from the earlier connection, so this connection checks no certificate.
  const certProblem = certificateSent && setup.cert !== 'valid' ? CERT_ALERT[setup.cert] : null
  const clientCertMissing = setup.mtls === 'missing'
  const alert = certProblem ? certProblem.alert : clientCertMissing ? (setup.version === 'tls13' ? 'certificate_required' : 'handshake_failure') : null
  const ok = alert === null
  const roundTripsBeforeRequest = tcpRtts + tlsRtts
  // The response needs one more round trip after the request leaves; with 0-RTT the request left with the first flight.
  const totalRtts = roundTripsBeforeRequest + 1
  return {
    resume, tcpRtts, tlsRtts, roundTripsBeforeRequest, totalRtts, certificateSent, ok, alert,
    alertBy: certProblem ? 'client' : clientCertMissing ? 'server' : null,
    why: certProblem ? certProblem.why : clientCertMissing ? 'the server asked for a client certificate and got none' : null,
    timeToFirstByte: ok ? totalRtts * setup.rtt : null,
    replayable: ok && resume === '0rtt',
    clientAuthenticated: ok && setup.mtls === 'on',
  }
}

export function tlsParams(params: Params): TlsSetup {
  return {
    version: p(params, 'version', 'tls13') as Version,
    resume: p(params, 'resume', 'full') as Resume,
    rtt: Number(p(params, 'rtt', 80)),
    cert: p(params, 'cert', 'valid') as Cert,
    mtls: p(params, 'mtls', 'off') as Mtls,
  }
}

function tlsCycle(round: number, ctx: SimContext) {
  const s = tlsParams(ctx.params)
  const h = handshake(s)
  const v13 = s.version === 'tls13'
  let delay = 0
  const step = 1.3
  ctx.emit({ hops: ['client', 'server'], color: COLORS.request, tag: 'SYN', back: true, backColor: COLORS.request, backTag: 'SYN-ACK' })
  delay += step * 2
  const early = h.resume === '0rtt'
  ctx.emit({ hops: ['client', 'server'], color: COLORS.dns, tag: early ? 'ClientHello + early data' : h.resume === 'full' ? 'ClientHello' : 'ClientHello (PSK)', delay })
  if (early && round % 2 === 1) {
    ctx.emit({ hops: ['replayer', 'server'], color: COLORS.error, tag: 'same early data again', delay: delay + 0.6 })
    ctx.log('replayer', 'an on-path attacker resends the captured ClientHello and early data: the server may process the request twice', 'warn')
  }
  if (h.certificateSent) ctx.emit({ hops: ['server', 'chain'], color: COLORS.sync, tag: 'certificate chain', delay: delay + step, back: true, backColor: COLORS.sync })
  const serverFlight = h.certificateSent ? (v13 ? 'ServerHello ... Certificate, Finished' : 'ServerHello, Certificate, ServerHelloDone') : 'ServerHello (PSK), Finished'
  ctx.emit({ hops: ['server', 'client'], color: COLORS.dns, tag: serverFlight, delay: delay + step * 2, reply: true })
  delay += step * 4
  if (h.certificateSent) {
    ctx.emit({ hops: ['client', 'ca'], color: h.ok || h.alertBy === 'server' ? COLORS.hit : COLORS.error, tag: 'validate chain', delay, back: true, backColor: h.alertBy === 'client' ? COLORS.error : COLORS.hit, backTag: h.alertBy === 'client' ? h.alert! : 'trusted' })
    delay += step * 2
  }
  if (!h.ok) {
    const from = h.alertBy === 'client' ? 'client' : 'server'
    ctx.emit({ hops: from === 'client' ? ['client', 'server'] : ['server', 'client'], color: COLORS.error, tag: h.alert!.includes('_') ? `alert: ${h.alert}` : `abort: ${h.alert}`, delay, ...(from === 'server' ? { reply: true } : {}) })
    ctx.log(from, `${h.alert!.includes('_') ? 'fatal alert ' : 'handshake aborted: '}${h.alert}: ${h.why}`, 'err')
    return delay + 2.5
  }
  if (!v13 && h.resume === 'full') {
    ctx.emit({ hops: ['client', 'server'], color: COLORS.dns, tag: 'ClientKeyExchange, Finished', delay, back: true, backColor: COLORS.dns, backTag: 'Finished' })
    delay += step * 2
  }
  if (!early) {
    ctx.emit({ hops: ['client', 'server'], color: COLORS.request, tag: s.mtls === 'on' ? 'Certificate, Finished, GET /' : 'Finished, GET /', delay })
    delay += step
  }
  ctx.emit({ hops: ['server', 'client'], color: COLORS.hit, tag: '200 OK', delay: delay + step, reply: true })
  ctx.log('client', `${v13 ? 'TLS 1.3' : 'TLS 1.2'}, ${h.resume === 'full' ? 'full handshake' : h.resume === '0rtt' ? '0-RTT' : 'resumed'}: first byte after ${h.totalRtts} round trips = ${h.timeToFirstByte} ms`, 'ok')
  return delay + step + 2.4
}

function tlsStats(ctx: SimContext): Stat[] {
  const s = tlsParams(ctx.params)
  const h = handshake(s)
  return [
    { node: 'client', label: 'Round trips before the GET', value: String(h.roundTripsBeforeRequest), num: h.roundTripsBeforeRequest },
    { node: 'client', label: 'Time to first byte', value: h.timeToFirstByte === null ? 'failed' : `${h.timeToFirstByte} ms`, num: h.timeToFirstByte ?? 0, tone: h.ok ? 'neutral' : 'bad' },
    { node: 'server', label: 'Handshake', value: h.ok ? 'ok' : h.alert!, num: h.ok ? 1 : 0, tone: h.ok ? 'good' : 'bad', ...(h.ok ? {} : { failure: `TLS handshake failed: ${h.alert}` }) },
    { node: 'chain', label: 'Certificate sent', value: h.certificateSent ? 'yes' : 'no', num: h.certificateSent ? 1 : 0 },
    { node: 'replayer', label: 'Replay risk', value: h.replayable ? 'early data replayable' : 'none', num: h.replayable ? 1 : 0, tone: h.replayable ? 'bad' : 'neutral' },
    { node: 'server', label: 'Client authenticated', value: h.clientAuthenticated ? 'yes' : 'no', num: h.clientAuthenticated ? 1 : 0 },
  ]
}

function tlsConfig(ctx: SimContext): ConfigFile[] {
  const s = tlsParams(ctx.params)
  const h = handshake(s)
  const flow = s.version === 'tls13'
    ? h.resume === '0rtt' ? 'ClientHello + key_share + psk + early_data + (GET /) ->\n<- ServerHello, EncryptedExtensions, Finished\nEndOfEarlyData, Finished ->\n<- 200 OK' : h.resume === 'resumed' ? 'ClientHello + key_share + pre_shared_key ->\n<- ServerHello, EncryptedExtensions, Finished\nFinished, GET / ->\n<- 200 OK' : `ClientHello + key_share ->\n<- ServerHello, EncryptedExtensions,${s.mtls !== 'off' ? ' CertificateRequest,' : ''}\n   Certificate, CertificateVerify, Finished\n${s.mtls !== 'off' ? 'Certificate, CertificateVerify, ' : ''}Finished, GET / ->\n<- 200 OK`
    : h.resume === 'full' ? 'ClientHello ->\n<- ServerHello, Certificate, ServerKeyExchange, ServerHelloDone\nClientKeyExchange, ChangeCipherSpec, Finished ->\n<- ChangeCipherSpec, Finished\nGET / ->\n<- 200 OK' : 'ClientHello (session id) ->\n<- ServerHello, ChangeCipherSpec, Finished\nChangeCipherSpec, Finished, GET / ->\n<- 200 OK'
  return [
    { node: 'client', path: `message flow (${s.version === 'tls13' ? 'RFC 8446' : 'RFC 5246'}), after the TCP handshake`, text: `${flow}\n\nround trips: TCP ${h.tcpRtts} + TLS ${h.tlsRtts} + request 1 = ${h.totalRtts}\nat ${s.rtt} ms: ${h.timeToFirstByte === null ? 'failed: ' + h.alert : h.timeToFirstByte + ' ms'}` },
    { node: 'chain', path: 'certificate chain sent by shop.example', text: `0 subject: CN=shop.example  SAN: DNS:shop.example, DNS:www.shop.example\n  issuer: Example Issuing CA 1${s.cert === 'expired' ? '\n  notAfter: (in the past)' : ''}\n${s.cert === 'unknown-ca' ? '(intermediate not sent)\n' : '1 subject: Example Issuing CA 1\n  issuer: Example Root CA\n'}${s.cert === 'wrong-name' ? '\nrequested name: api.shop.example (not in SAN)' : ''}` },
  ]
}

export const tlsScenario = cycledScenario({ cycle: tlsCycle, stats: tlsStats, config: tlsConfig })
