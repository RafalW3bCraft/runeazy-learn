import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Networking basics: a home with a laptop and a phone, a home router that does NAT, the ISP's router, two routers
 * of the internet, the shop's web server and a video call server.
 *
 * The laptop loads the shop's home page once a second, over TCP and TLS, as a fresh connection each time. Its time is
 * worked out from real numbers, not from how fast the dots move on the stage:
 *
 *   load = 1 RTT (TCP handshake) + 1 RTT (TLS 1.3 handshake) + ROUNDS RTT (the request, then the page sent in
 *          slow-start windows: about 14 KB in the first round trip, doubling each one) + PAGE_MBIT / bandwidth
 *          + one RTT for every lost data packet (resent after duplicate ACKs) + 1 s if the SYN itself is lost
 *          (Linux waits 1 s before it sends a lost SYN again).
 *
 * The phone is on a video call: 30 frames a second, one packet each, to the call server and on to a friend.
 *   over UDP: a frame arrives RTT / 2 later (plus up to 10 ms of jitter), or is lost and simply skipped.
 *   over TCP: a lost frame is resent once three later frames have been acknowledged twice over (3 duplicate ACKs,
 *             about 100 ms at 30 frames a second) plus a round trip; TCP hands frames over in order, so every frame
 *             behind it waits too. A frame later than LATE ms after it was sent freezes the picture.
 *
 * Routing: packets normally go ISP router, router A, server. With router A down, the ISP router sends them through
 * router B, a longer way round (DETOUR ms more on each round trip). With both down there is no route at all.
 */
const PAGE_KB = 250
const PAGE_MBIT = (PAGE_KB * 8) / 1000
/** Data packets in a page: 1,460 bytes of data each. */
const SEGMENTS = Math.ceil((PAGE_KB * 1000) / 1460)
/** Slow-start rounds for the page: 10 packets, then 20, 40, 80, 160. */
const ROUNDS = (() => {
  let sent = 0
  let window = 10
  let rounds = 0
  while (sent < SEGMENTS) {
    sent += window
    window *= 2
    rounds++
  }
  return rounds
})()
/** Round trips before the page arrives, with nothing lost: TCP, TLS, then the request and the page. */
const TRIPS = 2 + ROUNDS
const SYN_TIMEOUT = 1000
const FPS = 30
const DUP_ACKS_MS = 100
const LATE = 150
const DETOUR = 25

const IP = { laptop: '192.168.1.23', phone: '192.168.1.42', public: '198.51.100.7', isp: '100.64.0.1', ra: '62.115.40.1', rb: '80.81.192.9', web: '203.0.113.10', call: '203.0.113.50' }

interface Frame {
  sent: number
  delay: number
  lost: boolean
}

interface S {
  pageAcc: { t: number }
  callAcc: { t: number }
  frameAcc: { t: number }
  loads: number[]
  failedLoads: RateMeter
  retrans: RateMeter
  handshakes: RateMeter
  routerA: RateMeter
  routerB: RateMeter
  callIn: RateMeter
  frames: Frame[]
  /** When the last frame was handed to the app (TCP keeps order). */
  lastDelivered: number
  port: number
  pages: number
  lastRoute: string
}

const settings = (ctx: SimContext) => ({
  rtt: p(ctx.params, 'rtt', 40),
  bw: p(ctx.params, 'bandwidth', 20),
  loss: p(ctx.params, 'loss', 0) / 100,
  callOver: p(ctx.params, 'callOver', 'udp'),
})

/** The router packets go through, or null when there is no way to the servers. */
function route(ctx: SimContext): 'ra' | 'rb' | null {
  if (!ctx.failed.has('ra')) return 'ra'
  if (!ctx.failed.has('rb')) return 'rb'
  return null
}

/** The round trip time on today's route, in ms. */
function rttNow(ctx: SimContext) {
  const r = route(ctx)
  return settings(ctx).rtt + (r === 'rb' ? DETOUR : 0)
}

function pageLoad(s: S, ctx: SimContext) {
  const set = settings(ctx)
  const r = route(ctx)
  s.port = s.port >= 60999 ? 50000 : s.port + 1
  if (!r || ctx.failed.has('web')) {
    s.failedLoads.mark(ctx.time)
    const hops = r ? ['laptop', 'home', 'isp', r, 'web'] : ['laptop', 'home', 'isp']
    ctx.emit({ hops, color: COLORS.request, dropAt: hops.length - 1, meta: { kind: 'page' } })
    ctx.log('home', `conntrack: tcp SYN_SENT src=${IP.laptop} dst=${IP.web} sport=${s.port} dport=443 [UNREPLIED]`, 'warn')
    return
  }
  const rtt = rttNow(ctx)
  let lost = 0
  for (let i = 0; i < SEGMENTS; i++) if (ctx.rand() < set.loss) lost++
  const synLost = ctx.rand() < set.loss
  const ms = TRIPS * rtt + (PAGE_MBIT / set.bw) * 1000 + lost * rtt + (synLost ? SYN_TIMEOUT : 0)
  s.loads.push(ms)
  if (s.loads.length > 6) s.loads.shift()
  s.handshakes.mark(ctx.time)
  for (let i = 0; i < lost + (synLost ? 1 : 0); i++) s.retrans.mark(ctx.time)
  s.pages++
  ;(r === 'ra' ? s.routerA : s.routerB).mark(ctx.time)
  const hops = ['laptop', 'home', 'isp', r, 'web']
  ctx.emit({ hops, color: COLORS.request, back: true, backColor: COLORS.hit, meta: { kind: 'page' } })
  if (lost || synLost) ctx.emit({ hops: ['web', r, 'isp', 'home', 'laptop'], color: COLORS.miss, reply: true, delay: 0.3, meta: { kind: 'resend' } })
  if (s.lastRoute !== r) {
    if (r === 'rb') ctx.log('isp', `%ROUTING-5-ADJCHANGE: neighbor ${IP.ra} Down, route to 203.0.113.0/24 now via ${IP.rb}`, 'warn')
    else if (s.lastRoute === 'rb') ctx.log('isp', `%ROUTING-5-ADJCHANGE: neighbor ${IP.ra} Up, route to 203.0.113.0/24 back via ${IP.ra}`, 'ok')
    s.lastRoute = r
  }
  ctx.log('web', `${IP.public}:${s.port} - - [${clock(ctx.time)}] "GET / HTTP/1.1" 200 ${PAGE_KB * 1000} rt=${(ms / 1000).toFixed(3)}${lost ? ` retrans=${lost}` : ''}`, ms > 1000 ? 'warn' : 'info')
  if (s.pages % 5 === 1) ctx.log('home', `conntrack: tcp ESTABLISHED src=${IP.laptop} sport=${s.port} dst=${IP.web} dport=443 -> nat src=${IP.public} sport=${s.port}`)
}

function frames(s: S, ctx: SimContext) {
  const set = settings(ctx)
  const r = route(ctx)
  const down = !r || ctx.failed.has('call')
  const rtt = rttNow(ctx)
  const owd = rtt / 2 + ctx.rand() * 10
  const lost = down || ctx.rand() < set.loss
  let delay: number
  if (set.callOver === 'tcp' && !down) {
    // A lost frame is sent again after the duplicate ACKs and a round trip; TCP delivers in order.
    const arrives = ctx.time + (owd + (lost ? DUP_ACKS_MS + rtt : 0)) / 1000
    const delivered = Math.max(arrives, s.lastDelivered)
    s.lastDelivered = delivered
    delay = (delivered - ctx.time) * 1000
    s.frames.push({ sent: ctx.time, delay, lost: false })
  } else {
    delay = owd
    s.frames.push({ sent: ctx.time, delay, lost })
  }
  if (!down) s.callIn.mark(ctx.time)
  s.frames = s.frames.filter((f) => ctx.time - f.sent <= 3)
}

const recent = (s: S, ctx: SimContext) => s.frames.filter((f) => ctx.time - f.sent <= 3)

export const networkingBasics: Scenario<S> = {
  init: () => ({
    pageAcc: { t: 0.9 },
    callAcc: { t: 0 },
    frameAcc: { t: 0 },
    loads: [],
    failedLoads: new RateMeter(),
    retrans: new RateMeter(),
    handshakes: new RateMeter(),
    routerA: new RateMeter(),
    routerB: new RateMeter(),
    callIn: new RateMeter(),
    frames: [],
    lastDelivered: 0,
    port: 51200,
    pages: 0,
    lastRoute: 'ra',
  }),

  tick(s, ctx, dt) {
    every(s.pageAcc, 1 * ctx.traffic, dt, () => pageLoad(s, ctx))
    every(s.frameAcc, FPS, dt, () => frames(s, ctx))
    // The call on the stage: a few of its 30 packets a second are drawn, both ways.
    every(s.callAcc, 2, dt, () => {
      const r = route(ctx)
      const over = settings(ctx).callOver
      if (!r || ctx.failed.has('call')) {
        ctx.emit({ hops: r ? ['phone', 'home', 'isp', r, 'call'] : ['phone', 'home', 'isp'], color: COLORS.dns, dropAt: r ? 4 : 2 })
        return
      }
      const lossy = ctx.rand() < settings(ctx).loss * 4
      ctx.emit({ hops: ['phone', 'home', 'isp', r, 'call'], color: COLORS.dns, dropAt: lossy && over === 'udp' ? 1 + Math.floor(ctx.rand() * 3) : undefined })
      ctx.emit({ hops: ['call', r, 'isp', 'home', 'phone'], color: COLORS.dns, reply: true, delay: 0.2 })
      if (lossy) ctx.log('call', over === 'udp' ? `rtp: ssrc=0x5f3a2c11 seq gap, 1 packet lost, frame skipped` : `tcp: retransmit to ${IP.public}, frames after it held back`, 'warn')
    })
  },

  stats(s, ctx) {
    const set = settings(ctx)
    const avg = s.loads.length ? s.loads.reduce((a, b) => a + b, 0) / s.loads.length : 0
    const fr = recent(s, ctx)
    const got = fr.filter((f) => !f.lost)
    const callDelay = got.length ? got.reduce((a, f) => a + f.delay, 0) / got.length : 0
    const lostShare = fr.length ? fr.filter((f) => f.lost).length / fr.length : 0
    const lateShare = fr.length ? got.filter((f) => f.delay > LATE).length / fr.length : 0
    const failed = s.failedLoads.rate(ctx.time)
    const r = route(ctx)
    const conns = s.handshakes.count(ctx.time, 2)
    const out: Stat[] = [
      { node: 'laptop', label: 'Page load time', value: s.loads.length ? `${Math.round(avg)} ms` : '–', num: Math.round(avg), tone: avg > 1000 ? 'bad' : avg && avg < 500 ? 'good' : 'neutral' },
      { node: 'laptop', label: 'Round trips / page', value: String(TRIPS), num: TRIPS },
      { node: 'laptop', label: 'Failed loads / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
      { node: 'phone', label: 'Call delay', value: got.length ? `${Math.round(callDelay)} ms` : '–', num: Math.round(callDelay), tone: callDelay > LATE ? 'bad' : callDelay && callDelay < 100 ? 'good' : 'neutral' },
      { node: 'phone', label: 'Frames lost', value: `${Math.round(lostShare * 100)}%`, num: Math.round(lostShare * 100), tone: lostShare > 0.02 ? 'bad' : 'good' },
      { node: 'phone', label: 'Late frames', value: `${Math.round(lateShare * 100)}%`, num: Math.round(lateShare * 100), tone: lateShare > 0.02 ? 'bad' : 'good' },
      { node: 'home', label: 'NAT entries', value: String(conns + (ctx.failed.has('call') || !r ? 0 : 1)), num: conns + (ctx.failed.has('call') || !r ? 0 : 1) },
      { node: 'isp', label: 'Route to servers', value: r === 'ra' ? 'via router A' : r === 'rb' ? 'via router B' : 'no route', tone: r ? 'neutral' : 'bad' },
      { node: 'isp', label: 'Round trip time', value: r ? `${rttNow(ctx)} ms` : '–', num: r ? rttNow(ctx) : 0 },
      { node: 'ra', label: 'Pages / s', value: num(s.routerA.rate(ctx.time)), num: s.routerA.rate(ctx.time) },
      { node: 'rb', label: 'Pages / s', value: num(s.routerB.rate(ctx.time)), num: s.routerB.rate(ctx.time) },
      { node: 'web', label: 'Retransmissions / s', value: num(s.retrans.rate(ctx.time)), num: s.retrans.rate(ctx.time), tone: s.retrans.rate(ctx.time) > 0 ? 'bad' : 'good' },
      { node: 'web', label: 'Handshakes / s', value: num(s.handshakes.rate(ctx.time)), num: s.handshakes.rate(ctx.time) },
      { node: 'call', label: 'Frames in / s', value: num(s.callIn.rate(ctx.time)), num: s.callIn.rate(ctx.time) },
      { node: 'call', label: 'Call sent over', value: set.callOver === 'tcp' ? 'TCP' : 'UDP' },
    ]
    return out
  },

  config(_s, ctx) {
    const set = settings(ctx)
    const files: ConfigFile[] = [
      {
        node: 'home',
        path: '/etc/config/network',
        text: [
          '# OpenWrt on the home router',
          "config interface 'lan'",
          "\toption proto 'static'",
          `\toption ipaddr '192.168.1.1'      # private: only valid inside the home`,
          "\toption netmask '255.255.255.0'",
          '',
          "config interface 'wan'",
          `\toption proto 'dhcp'               # the ISP hands out ${IP.public}`,
          '',
          '# /etc/config/firewall: NAT, many private addresses behind one public one',
          "config zone",
          "\toption name 'wan'",
          "\toption masq '1'",
        ].join('\n'),
      },
      {
        node: 'web',
        path: '/etc/sysctl.d/90-tcp.conf',
        text: [
          '# TCP settings on the shop server (Linux)',
          'net.ipv4.tcp_congestion_control = cubic',
          'net.ipv4.tcp_syn_retries = 6        # a lost SYN is resent after 1 s, then 2 s, 4 s...',
          'net.ipv4.tcp_sack = 1               # say exactly which packets arrived',
          '# initial window: 10 packets, about 14 KB, doubling each round trip (slow start)',
        ].join('\n'),
      },
      {
        node: 'call',
        path: '/etc/call-server/media.yml',
        text: [
          '# Media relay for video calls',
          `transport: ${set.callOver === 'tcp' ? 'tcp   # every frame resent until it arrives, in order' : 'udp   # RTP over UDP: a lost frame is skipped, never waited for'}`,
          'listen: 0.0.0.0:3478',
          'frames_per_second: 30',
          `late_after_ms: ${LATE}   # a frame later than this freezes the picture`,
        ].join('\n'),
      },
    ]
    return files
  },

  onCommand(s, cmd, ctx) {
    const set = settings(ctx)
    const r = route(ctx)
    const rtt = rttNow(ctx)
    if (cmd === 'ping') {
      ctx.print(`PING ${IP.web} (${IP.web}): 56 data bytes`)
      let got = 0
      const times: number[] = []
      for (let i = 0; i < 4; i++) {
        if (!r || ctx.failed.has('web') || ctx.rand() < set.loss) {
          ctx.print(`Request timeout for icmp_seq ${i}`, 'warn')
          continue
        }
        const t = rtt + ctx.rand() * 3
        times.push(t)
        got++
        ctx.print(`64 bytes from ${IP.web}: icmp_seq=${i} ttl=${r === 'rb' ? 59 : 60} time=${t.toFixed(1)} ms`)
      }
      ctx.print(`--- ${IP.web} ping statistics ---`)
      ctx.print(`4 packets transmitted, ${got} packets received, ${Math.round(((4 - got) / 4) * 100)}.0% packet loss`, got < 4 ? 'warn' : 'ok')
      if (times.length) ctx.print(`round-trip min/avg/max = ${Math.min(...times).toFixed(1)}/${(times.reduce((a, b) => a + b, 0) / times.length).toFixed(1)}/${Math.max(...times).toFixed(1)} ms`)
      return
    }
    if (cmd === 'traceroute') {
      ctx.print(`traceroute to ${IP.web} (${IP.web}), 30 hops max, 60 byte packets`)
      const hops: [string, string, number][] = [
        ['router.home', '192.168.1.1', 1],
        ['isp-gw', IP.isp, 6],
      ]
      if (r === 'ra') hops.push(['router-a.lon', IP.ra, rtt * 0.7])
      if (r === 'rb') hops.push(['router-b.fra', IP.rb, rtt * 0.75])
      if (r && !ctx.failed.has('web')) hops.push(['shop.example.com', IP.web, rtt])
      hops.forEach(([name, ip, t], i) => ctx.print(` ${i + 1}  ${name} (${ip})  ${t.toFixed(3)} ms  ${(t + 0.4).toFixed(3)} ms  ${(t + 0.2).toFixed(3)} ms`))
      if (!r || ctx.failed.has('web')) {
        ctx.print(` ${hops.length + 1}  * * *`, 'warn')
        ctx.print('# no answer from here on: a router or the server is down', 'warn')
      } else ctx.print(`# ${hops.length} hops; each router lowers the packet's TTL by one`, 'info')
      return
    }
    if (cmd === 'curl') {
      if (!r || ctx.failed.has('web')) {
        ctx.print(`curl: (28) Failed to connect to shop.example.com port 443 after 75000 ms: Timeout was reached`, 'err')
        return
      }
      const bw = (PAGE_MBIT / set.bw) * 1000
      ctx.print(`dns ${(0.002).toFixed(3)}  connect ${(rtt / 1000).toFixed(3)}  tls ${((2 * rtt) / 1000).toFixed(3)}  first byte ${((3 * rtt) / 1000).toFixed(3)}  total ${((TRIPS * rtt + bw) / 1000).toFixed(3)}`)
      ctx.print(`# ${TRIPS} round trips of ${rtt} ms (${TRIPS * rtt} ms) and ${Math.round(bw)} ms of sending ${PAGE_KB} KB at ${set.bw} Mbit/s`, 'info')
      if (set.loss > 0) ctx.print(`# with ${Math.round(set.loss * 100)}% loss, each lost packet adds about one more round trip`, 'warn')
      return
    }
    if (cmd === 'conntrack') {
      if (!r) {
        ctx.print('conntrack v1.4.7 (conntrack-tools): 0 flow entries have been shown.', 'warn')
        return
      }
      ctx.print(`tcp  6 117 ESTABLISHED src=${IP.laptop} dst=${IP.web} sport=${s.port} dport=443 src=${IP.web} dst=${IP.public} sport=443 dport=${s.port} [ASSURED]`)
      if (!ctx.failed.has('call'))
        ctx.print(`${set.callOver === 'tcp' ? 'tcp  6 431999 ESTABLISHED' : 'udp  17 179'} src=${IP.phone} dst=${IP.call} sport=40112 dport=3478 src=${IP.call} dst=${IP.public} sport=3478 dport=40112 [ASSURED]`)
      ctx.print(`conntrack v1.4.7 (conntrack-tools): ${ctx.failed.has('call') ? 1 : 2} flow entries have been shown.`)
      ctx.print(`# both devices leave as ${IP.public}; the ports tell the answers apart`, 'info')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
