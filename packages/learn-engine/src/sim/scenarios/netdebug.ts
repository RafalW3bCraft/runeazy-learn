import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'
import { cycledScenario } from './cycled'

// ── Debugging a network: one failing request, six tools, and which of them points at the fault ──
//
// A teaching model of `curl https://shop.example/` from a laptop, through a DNS resolver, four routers and a
// firewall to the server. One fault at a time: a missing DNS record, a route that drops packets after hop 3, a
// firewall that silently drops port 443, a server with nothing listening, an expired certificate, or a path MTU
// black hole. Each tool's output below is written the way the real tool prints it; exact wording and timings vary
// between versions. Addresses are from the documentation ranges.

export type Fault = 'none' | 'dns' | 'route' | 'filtered' | 'refused' | 'tls' | 'mtu'
export type Tool = 'dig' | 'ping' | 'pingbig' | 'traceroute' | 'curl' | 'tcpdump'
export type Shows = 'yes' | 'partly' | 'no'

const HOST = 'shop.example'
const IP = '203.0.113.80'
const ME = '192.0.2.10'
const RESOLVER = '192.0.2.53'
const HOPS = ['192.0.2.1', '198.51.100.1', '198.51.100.9', '203.0.113.1']
const HOP_MS = [1.0, 8.2, 15.7, 29.8]
export const MAX_TIME_S = 10

export const COMMANDS: Record<Tool, string> = {
  dig: `dig ${HOST}`,
  ping: `ping -c 3 ${HOST}`,
  pingbig: `ping -c 3 -M do -s 1472 ${HOST}`,
  traceroute: `traceroute ${HOST}`,
  curl: `curl -v --max-time ${MAX_TIME_S} https://${HOST}/`,
  tcpdump: `sudo tcpdump -n -c 8 'host ${IP} or port 53'`,
}

/** What curl reports for each fault, which layer it is, and the part of the path where it happens. */
export const FAULTS: Record<Fault, { exit: number; seconds: number; layer: string; at: string; message: string }> = {
  none: { exit: 0, seconds: 0.14, layer: 'nothing', at: 'server', message: '< HTTP/1.1 200 OK' },
  dns: { exit: 6, seconds: 0.01, layer: 'name', at: 'resolver', message: `curl: (6) Could not resolve host: ${HOST}` },
  route: { exit: 28, seconds: MAX_TIME_S, layer: 'route', at: 'routers', message: `curl: (28) Connection timed out after ${MAX_TIME_S * 1000 + 2} milliseconds` },
  filtered: { exit: 28, seconds: MAX_TIME_S, layer: 'port (filtered)', at: 'firewall', message: `curl: (28) Connection timed out after ${MAX_TIME_S * 1000 + 2} milliseconds` },
  refused: { exit: 7, seconds: 0.03, layer: 'port (closed)', at: 'server', message: `curl: (7) Failed to connect to ${HOST} port 443 after 31 ms: Couldn't connect to server` },
  tls: { exit: 60, seconds: 0.09, layer: 'TLS certificate', at: 'server', message: 'curl: (60) SSL certificate problem: certificate has expired' },
  mtu: { exit: 28, seconds: MAX_TIME_S, layer: 'packet size', at: 'routers', message: `curl: (28) Operation timed out after ${MAX_TIME_S * 1000 + 1} milliseconds with 0 bytes received` },
}

/** Does this tool's output point at this fault? `partly`: it shows something is wrong but not what. */
export const SHOWS: Record<Fault, Record<Tool, Shows>> = {
  none: { dig: 'no', ping: 'no', pingbig: 'no', traceroute: 'no', curl: 'no', tcpdump: 'no' },
  dns: { dig: 'yes', ping: 'yes', pingbig: 'yes', traceroute: 'yes', curl: 'yes', tcpdump: 'yes' },
  route: { dig: 'no', ping: 'partly', pingbig: 'partly', traceroute: 'yes', curl: 'partly', tcpdump: 'partly' },
  filtered: { dig: 'no', ping: 'no', pingbig: 'no', traceroute: 'partly', curl: 'partly', tcpdump: 'yes' },
  refused: { dig: 'no', ping: 'no', pingbig: 'no', traceroute: 'no', curl: 'yes', tcpdump: 'yes' },
  tls: { dig: 'no', ping: 'no', pingbig: 'no', traceroute: 'no', curl: 'yes', tcpdump: 'no' },
  mtu: { dig: 'no', ping: 'no', pingbig: 'yes', traceroute: 'no', curl: 'partly', tcpdump: 'partly' },
}

const pingLines = (fault: Fault, big: boolean) => {
  if (fault === 'dns') return `ping: ${HOST}: Name or service not known`
  const head = `PING ${HOST} (${IP}) ${big ? '1472(1500)' : '56(84)'} bytes of data.`
  const lost = fault === 'route' || (big && fault === 'mtu')
  if (lost) return `${head}\n\n--- ${HOST} ping statistics ---\n3 packets transmitted, 0 received, 100% packet loss, time 2046ms`
  const size = big ? 1480 : 64
  const rows = [30.4, 30.1, 30.6].map((t, i) => `${size} bytes from ${IP}: icmp_seq=${i + 1} ttl=57 time=${t} ms`).join('\n')
  return `${head}\n${rows}\n\n--- ${HOST} ping statistics ---\n3 packets transmitted, 3 received, 0% packet loss, time 2003ms`
}

const traceLines = (fault: Fault) => {
  if (fault === 'dns') return `${HOST}: Name or service not known\nCannot handle "host" cmdline arg \`${HOST}' on position 1 (argc 1)`
  const head = `traceroute to ${HOST} (${IP}), 30 hops max, 60 byte packets`
  const reach = fault === 'route' ? 3 : 4
  const hops = HOPS.slice(0, reach).map((h, i) => `${String(i + 1).padStart(2)}  ${h}  ${HOP_MS[i]} ms  ${(HOP_MS[i] - 0.2).toFixed(1)} ms  ${(HOP_MS[i] + 0.3).toFixed(1)} ms`)
  if (fault === 'route' || fault === 'filtered') return [head, ...hops, `${String(reach + 1).padStart(2)}  * * *`, `${String(reach + 2).padStart(2)}  * * *`, ' ...', '30  * * *'].join('\n')
  return [head, ...hops, ` 5  ${IP}  30.3 ms  30.2 ms  30.5 ms`].join('\n')
}

const digLines = (fault: Fault) => fault === 'dns'
  ? `;; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN, id: 41321\n;; flags: qr rd ra; QUERY: 1, ANSWER: 0, AUTHORITY: 1, ADDITIONAL: 1\n\n;; QUESTION SECTION:\n;${HOST}.\t\t\tIN\tA\n\n;; AUTHORITY SECTION:\nexample.\t\t3600\tIN\tSOA\tns.example. hostmaster.example. 2026113001 7200 900 1209600 3600\n\n;; Query time: 14 msec\n;; SERVER: ${RESOLVER}#53(${RESOLVER}) (UDP)`
  : `;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 41321\n;; flags: qr rd ra; QUERY: 1, ANSWER: 1, AUTHORITY: 0, ADDITIONAL: 1\n\n;; QUESTION SECTION:\n;${HOST}.\t\t\tIN\tA\n\n;; ANSWER SECTION:\n${HOST}.\t\t300\tIN\tA\t${IP}\n\n;; Query time: 12 msec\n;; SERVER: ${RESOLVER}#53(${RESOLVER}) (UDP)`

const curlLines = (fault: Fault) => {
  const out = [`* Host ${HOST}:443 was resolved.`, `* IPv4: ${IP}`, `*   Trying ${IP}:443...`]
  if (fault === 'dns') return `* Could not resolve host: ${HOST}\n${FAULTS.dns.message}`
  if (fault === 'route' || fault === 'filtered') return [...out, FAULTS[fault].message].join('\n')
  if (fault === 'refused') return [...out, `* connect to ${IP} port 443 from ${ME} port 51514 failed: Connection refused`, FAULTS.refused.message].join('\n')
  out.push(`* Connected to ${HOST} (${IP}) port 443`, '* TLSv1.3 (OUT), TLS handshake, Client hello (1):')
  if (fault === 'mtu') return [...out, FAULTS.mtu.message].join('\n')
  out.push('* TLSv1.3 (IN), TLS handshake, Server hello (2):', '* TLSv1.3 (IN), TLS handshake, Certificate (11):')
  if (fault === 'tls') return [...out, '* SSL certificate problem: certificate has expired', FAULTS.tls.message].join('\n')
  return [...out, '* SSL connection using TLSv1.3 / TLS_AES_128_GCM_SHA256', '> GET / HTTP/1.1', `> Host: ${HOST}`, '>', '< HTTP/1.1 200 OK', '< content-type: text/html'].join('\n')
}

const tcpdumpLines = (fault: Fault) => {
  const c = `${ME}.51514`, s = `${IP}.443`
  if (fault === 'dns') return `12:00:00.000 IP ${ME}.40213 > ${RESOLVER}.53: 41321+ A? ${HOST}. (30)\n12:00:00.014 IP ${RESOLVER}.53 > ${ME}.40213: 41321 NXDomain 0/1/0 (89)`
  const dns = `12:00:00.000 IP ${ME}.40213 > ${RESOLVER}.53: 41321+ A? ${HOST}. (30)\n12:00:00.012 IP ${RESOLVER}.53 > ${ME}.40213: 41321 1/0/0 A ${IP} (46)`
  const syn = (t: string) => `${t} IP ${c} > ${s}: Flags [S], seq 1000, win 64240, options [mss 1460,sackOK,TS,nop,wscale 7], length 0`
  if (fault === 'route' || fault === 'filtered') return [dns, syn('12:00:00.013'), syn('12:00:01.045'), syn('12:00:03.093'), syn('12:00:07.189'), '(no reply to any SYN; curl gives up at 10 s)'].join('\n')
  if (fault === 'refused') return [dns, syn('12:00:00.013'), `12:00:00.044 IP ${s} > ${c}: Flags [R.], seq 0, ack 1001, win 0, length 0`].join('\n')
  const shake = [dns, syn('12:00:00.013'), `12:00:00.043 IP ${s} > ${c}: Flags [S.], seq 5000, ack 1001, win 65160, options [mss 1460,...], length 0`, `12:00:00.043 IP ${c} > ${s}: Flags [.], ack 1, length 0`, `12:00:00.044 IP ${c} > ${s}: Flags [P.], seq 1:518, ack 1, length 517`]
  if (fault === 'mtu') return [...shake, `12:00:00.074 IP ${s} > ${c}: Flags [.], ack 518, length 0`, '(the server\'s 1500-byte packets never arrive; curl gives up at 10 s)'].join('\n')
  const flight = `12:00:00.075 IP ${s} > ${c}: Flags [P.], seq 1:2897, ack 518, length 2896`
  if (fault === 'tls') return [...shake, flight, `12:00:00.077 IP ${c} > ${s}: Flags [P.], seq 518:542, ack 2897, length 24`, `12:00:00.077 IP ${c} > ${s}: Flags [F.], seq 542, ack 2897, length 0`].join('\n')
  return [...shake, flight, `12:00:00.077 IP ${c} > ${s}: Flags [P.], seq 518:600, ack 2897, length 82`].join('\n')
}

export function toolOutput(tool: Tool, fault: Fault): string {
  switch (tool) {
    case 'dig': return digLines(fault)
    case 'ping': return pingLines(fault, false)
    case 'pingbig': return pingLines(fault, true)
    case 'traceroute': return traceLines(fault)
    case 'curl': return curlLines(fault)
    case 'tcpdump': return tcpdumpLines(fault)
  }
}

export function debugParams(params: Params) {
  return { fault: p(params, 'fault', 'refused') as Fault, tool: p(params, 'tool', 'curl') as Tool }
}

function debugCycle(round: number, ctx: SimContext) {
  const { fault } = debugParams(ctx.params)
  const f = FAULTS[fault]
  ctx.emit({ hops: ['laptop', 'resolver'], color: COLORS.dns, tag: `A? ${HOST}`, back: true, backColor: fault === 'dns' ? COLORS.error : COLORS.dns, backTag: fault === 'dns' ? 'NXDOMAIN' : IP })
  if (fault === 'dns') {
    ctx.log('laptop', f.message, 'err')
    return 3
  }
  const path = ['laptop', 'routers', 'firewall', 'server']
  const syn = { hops: path, color: COLORS.request, tag: 'SYN :443', delay: 2.2 }
  if (fault === 'route') ctx.emit({ ...syn, dropAt: 1, dropTag: 'dropped after hop 3' })
  else if (fault === 'filtered') ctx.emit({ ...syn, dropAt: 2, dropTag: 'dropped: port 443' })
  else if (fault === 'refused') ctx.emit({ ...syn, back: true, backColor: COLORS.error, backTag: 'RST' })
  else {
    ctx.emit({ ...syn, back: true, backColor: COLORS.request, backTag: 'SYN-ACK' })
    ctx.emit({ hops: path, color: COLORS.dns, tag: 'ClientHello', delay: 6 })
    if (fault === 'mtu') ctx.emit({ hops: ['server', 'firewall', 'routers'], color: COLORS.error, tag: '1500-byte server flight', delay: 9, dropAt: 2, dropTag: 'too big; ICMP blocked' })
    else ctx.emit({ hops: ['server', 'firewall', 'routers', 'laptop'], color: fault === 'tls' ? COLORS.error : COLORS.hit, tag: fault === 'tls' ? 'certificate: expired' : 'certificate, 200 OK', delay: 9, reply: true })
  }
  if (round % 2) ctx.log('laptop', `$ ${COMMANDS.curl}  ->  ${fault === 'none' ? 'HTTP 200' : f.message}`, fault === 'none' ? 'ok' : 'err')
  return fault === 'route' || fault === 'filtered' || fault === 'refused' ? 7 : 13
}

function debugStats(ctx: SimContext): Stat[] {
  const { fault, tool } = debugParams(ctx.params)
  const f = FAULTS[fault]
  const shows = SHOWS[fault][tool]
  return [
    { node: 'laptop', label: 'curl exit code', value: String(f.exit), num: f.exit, tone: f.exit ? 'bad' : 'good', ...(f.exit ? { failure: `curl exit ${f.exit}` } : {}) },
    { node: 'laptop', label: 'curl gave up after', value: f.exit ? `${f.seconds} s` : 'did not', num: f.exit ? f.seconds : 0 },
    { node: f.at, label: 'Fails at', value: f.layer, num: fault === 'none' ? 0 : 1, tone: fault === 'none' ? 'good' : 'bad' },
    { node: 'laptop', label: 'This tool shows the fault', value: shows, num: shows === 'yes' ? 2 : shows === 'partly' ? 1 : 0, tone: shows === 'yes' ? 'good' : shows === 'partly' ? 'neutral' : 'bad' },
  ]
}

function debugConfig(ctx: SimContext): ConfigFile[] {
  const { fault, tool } = debugParams(ctx.params)
  return [{ node: 'laptop', path: `$ ${COMMANDS[tool]}`, text: toolOutput(tool, fault) }]
}

function debugCommand(id: string, ctx: SimContext) {
  const { fault } = debugParams(ctx.params)
  if (!(id in COMMANDS)) return
  const tool = id as Tool
  for (const line of toolOutput(tool, fault).split('\n')) ctx.print(line, /status: NXDOMAIN|curl: \(|100% packet loss|\* \* \*|Flags \[R\.\]|Name or service not known/.test(line) ? 'err' : 'info')
}

export const debugScenario = cycledScenario({ cycle: debugCycle, stats: debugStats, config: debugConfig, command: debugCommand })
