import { describe, expect, it } from 'vitest'
import { PORTS_PER_ADDRESS, inSubnet, natRun, nextHop, type Family } from '@runeazy/learn-engine/sim/scenarios/nat'
import { handshake, type Cert, type Mtls, type Resume, type Version } from '@runeazy/learn-engine/sim/scenarios/tls'
import { VXLAN_OVERHEAD, pathMtu, pathRun, throughputMbps, type Fix, type Icmp, type Tunnel } from '@runeazy/learn-engine/sim/scenarios/mtu'
import { COMMANDS, FAULTS, SHOWS, toolOutput, type Fault, type Tool } from '@runeazy/learn-engine/sim/scenarios/netdebug'

describe('IPv4, IPv6 and NAT', () => {
  it('decides on-link or via the gateway by comparing the prefix bits', () => {
    expect(inSubnet('10.0.1.50', '10.0.1.0/24')).toBe(true)
    expect(inSubnet('10.0.2.5', '10.0.1.0/24')).toBe(false)
    expect(inSubnet('10.0.2.5', '10.0.0.0/16')).toBe(true)
    expect(inSubnet('203.0.113.9', '0.0.0.0/0')).toBe(true)
    expect(inSubnet('10.0.1.12', '10.0.1.12/32')).toBe(true)
    expect(inSubnet('10.0.1.13', '10.0.1.12/32')).toBe(false)
    expect(nextHop('10.0.1.50')).toBe('direct')
    expect(nextHop('198.51.100.7')).toBe('nat-gateway')
  })

  it("needs rate x hold ports to one destination (Little's law), and fails the excess once the pool is full", () => {
    expect(natRun({ family: 'ipv4', rate: 300, held: 120, addresses: 1 })).toMatchObject({ wanted: 36_000, capacity: 55_000, failingPct: 0 })
    expect(natRun({ family: 'ipv4', rate: 600, held: 120, addresses: 1 })).toMatchObject({ wanted: 72_000, inUse: 55_000, failingPct: 24 })
    expect(natRun({ family: 'ipv4', rate: 600, held: 120, addresses: 2 })).toMatchObject({ capacity: 110_000, failingPct: 0 })
    expect(natRun({ family: 'ipv4', rate: 600, held: 30, addresses: 1 })).toMatchObject({ wanted: 18_000, failingPct: 0 })
    expect(natRun({ family: 'ipv6', rate: 2000, held: 300, addresses: 1 })).toMatchObject({ failingPct: 0, translated: false })
  })

  it('never uses more ports than it has, and gets no better with more load or fewer addresses', () => {
    for (const family of ['ipv4', 'ipv6'] as Family[]) for (let addresses = 1; addresses <= 8; addresses++) {
      let before = -1
      for (let rate = 100; rate <= 2000; rate += 100) {
        const run = natRun({ family, rate, held: 120, addresses })
        expect(run.inUse).toBeLessThanOrEqual(run.capacity)
        expect(run.acceptedPerSecond).toBeLessThanOrEqual(rate)
        expect(run.failingPct).toBeGreaterThanOrEqual(before)
        before = run.failingPct
        if (family === 'ipv4' && addresses < 8) expect(natRun({ family, rate, held: 120, addresses: addresses + 1 }).failingPct).toBeLessThanOrEqual(run.failingPct)
      }
    }
    expect(PORTS_PER_ADDRESS).toBe(55_000)
  })
})

describe('TLS: round trips, certificates, resumption, 0-RTT and mutual TLS', () => {
  const base = { version: 'tls13' as Version, resume: 'full' as Resume, rtt: 80, cert: 'valid' as Cert, mtls: 'off' as Mtls }

  it('counts the round trips each message flow draws', () => {
    expect(handshake(base)).toMatchObject({ roundTripsBeforeRequest: 2, timeToFirstByte: 240, certificateSent: true })
    expect(handshake({ ...base, version: 'tls12' })).toMatchObject({ roundTripsBeforeRequest: 3, timeToFirstByte: 320 })
    expect(handshake({ ...base, resume: 'resumed' })).toMatchObject({ roundTripsBeforeRequest: 2, timeToFirstByte: 240, certificateSent: false })
    expect(handshake({ ...base, resume: '0rtt' })).toMatchObject({ roundTripsBeforeRequest: 1, timeToFirstByte: 160, replayable: true })
    // TLS 1.2 has no 0-RTT: the request waits for an abbreviated handshake.
    expect(handshake({ ...base, version: 'tls12', resume: '0rtt' })).toMatchObject({ resume: 'resumed', timeToFirstByte: 240, replayable: false })
  })

  it('never makes resumption slower than a full handshake, or 0-RTT slower than resumption, and scales with the RTT', () => {
    for (const version of ['tls13', 'tls12'] as Version[]) for (const rtt of [10, 80, 200]) {
      const t = (resume: Resume) => handshake({ ...base, version, rtt, resume }).timeToFirstByte!
      expect(t('resumed')).toBeLessThanOrEqual(t('full'))
      expect(t('0rtt')).toBeLessThanOrEqual(t('resumed'))
      expect(t('full') % rtt).toBe(0)
    }
  })

  it('fails a full handshake on a bad certificate, at the client, with the RFC 8446 alert', () => {
    expect(handshake({ ...base, cert: 'expired' })).toMatchObject({ ok: false, alert: 'certificate_expired', alertBy: 'client', timeToFirstByte: null })
    expect(handshake({ ...base, cert: 'unknown-ca' })).toMatchObject({ ok: false, alert: 'unknown_ca', alertBy: 'client' })
    expect(handshake({ ...base, cert: 'wrong-name' })).toMatchObject({ ok: false, alertBy: 'client' })
    // A resumed connection sends no certificate, so this connection checks none.
    expect(handshake({ ...base, cert: 'expired', resume: 'resumed' })).toMatchObject({ ok: true, certificateSent: false })
  })

  it('asks for a client certificate with mutual TLS, and the server refuses a client without one', () => {
    expect(handshake({ ...base, mtls: 'on' })).toMatchObject({ ok: true, clientAuthenticated: true, roundTripsBeforeRequest: 2 })
    expect(handshake({ ...base, mtls: 'missing' })).toMatchObject({ ok: false, alert: 'certificate_required', alertBy: 'server' })
  })
})

describe('MTU, packet loss and latency', () => {
  const base = { tunnel: 'none' as Tunnel, icmp: 'allowed' as Icmp, fix: 'none' as Fix, rtt: 50, loss: 0 }

  it('subtracts the VXLAN headers from the path MTU', () => {
    expect(VXLAN_OVERHEAD).toBe(50)
    expect(pathMtu('vxlan')).toBe(1450)
    expect(pathMtu('none')).toBe(1500)
  })

  it('repairs a too-big packet with ICMP, hangs without it, and needs no ICMP once the MSS is clamped', () => {
    expect(pathRun(base)).toMatchObject({ tooBig: false, packet: 1500, seconds: 0.9 })
    expect(pathRun({ ...base, tunnel: 'vxlan' })).toMatchObject({ tooBig: true, icmpSeen: true, stalls: false, packet: 1450, seconds: 0.95 })
    expect(pathRun({ ...base, tunnel: 'vxlan', icmp: 'blocked' })).toMatchObject({ stalls: true, seconds: Infinity })
    expect(pathRun({ ...base, tunnel: 'vxlan', icmp: 'blocked', fix: 'clamp' })).toMatchObject({ tooBig: false, stalls: false, packet: 1450, mss: 1410 })
    for (const tunnel of ['none', 'vxlan'] as Tunnel[]) for (const icmp of ['allowed', 'blocked'] as Icmp[]) for (const fix of ['none', 'clamp'] as Fix[]) {
      const run = pathRun({ ...base, tunnel, icmp, fix })
      expect(run.stalls, `${tunnel} ${icmp} ${fix}`).toBe(tunnel === 'vxlan' && icmp === 'blocked' && fix === 'none')
      if (!run.stalls) expect(run.packet).toBeLessThanOrEqual(pathMtu(tunnel))
    }
  })

  it('cuts loss-limited throughput by the square root of the loss rate and in proportion to the RTT', () => {
    expect(throughputMbps(1460, 50, 0.1)).toBeCloseTo(8.86, 1)
    expect(throughputMbps(1460, 50, 1)).toBeCloseTo(2.8, 1)
    expect(throughputMbps(1460, 200, 0.1)).toBeCloseTo(2.22, 1)
    expect(throughputMbps(1460, 50, 0)).toBe(100)
    expect(throughputMbps(1460, 50, 0.01) / throughputMbps(1460, 50, 1)).toBeCloseTo(10, 5)
    expect(throughputMbps(1460, 25, 0.1) / throughputMbps(1460, 50, 0.1)).toBeCloseTo(2, 5)
  })
})

describe('Debugging a network: which tool points at which fault', () => {
  const faults = Object.keys(FAULTS) as Fault[]
  const tools = Object.keys(COMMANDS) as Tool[]

  it("gives curl's documented exit codes, and prints the matching message", () => {
    expect(Object.fromEntries(faults.map((f) => [f, FAULTS[f].exit]))).toEqual({ none: 0, dns: 6, route: 28, filtered: 28, refused: 7, tls: 60, mtu: 28 })
    for (const f of faults) if (f !== 'none') expect(toolOutput('curl', f), f).toContain(`curl: (${FAULTS[f].exit})`)
    expect(toolOutput('curl', 'none')).toContain('200 OK')
  })

  it('shows that ping working proves little: it succeeds for faults above the network layer', () => {
    for (const f of ['filtered', 'refused', 'tls', 'mtu'] as Fault[]) expect(toolOutput('ping', f), f).toContain(' 0% packet loss')
    expect(toolOutput('ping', 'route')).toContain('100% packet loss')
    expect(toolOutput('pingbig', 'mtu')).toContain('100% packet loss')
    expect(toolOutput('pingbig', 'refused')).toContain(' 0% packet loss')
  })

  it('stops traceroute where the route ends, answers a closed port with RST, and retries a filtered SYN', () => {
    const answered = (out: string) => out.split('\n').filter((l) => / ms /.test(l)).length
    expect(answered(toolOutput('traceroute', 'route'))).toBe(3)
    expect(answered(toolOutput('traceroute', 'none'))).toBe(5)
    expect(toolOutput('tcpdump', 'refused')).toContain('Flags [R.]')
    const filtered = toolOutput('tcpdump', 'filtered')
    expect(filtered.split('\n').filter((l) => l.includes('Flags [S],')).length).toBeGreaterThanOrEqual(3)
    expect(filtered).not.toContain('Flags [S.]')
    expect(toolOutput('dig', 'dns')).toContain('status: NXDOMAIN')
    for (const f of faults) if (f !== 'dns') expect(toolOutput('dig', f)).toContain('status: NOERROR')
  })

  it('has at least one tool that points at every fault, and none that cry wolf on a healthy path', () => {
    for (const f of faults) {
      const yes = tools.filter((t) => SHOWS[f][t] === 'yes')
      if (f === 'none') expect(yes).toEqual([])
      else expect(yes.length, f).toBeGreaterThan(0)
    }
  })
})
