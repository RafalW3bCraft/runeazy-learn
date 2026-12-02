import { describe, expect, it } from 'vitest'
import { INITIAL_CWND, MIN_RTO_MS, MSS, SEGMENTS, rtoAfterFirstSample, seqOf, transfer, type Loss } from '@runeazy/learn-engine/sim/scenarios/tcp'

const losses: Loss[] = ['none', 'early', 'tail']

describe('Inside TCP: one download, round trip by round trip', () => {
  it('delivers every segment exactly once to the receiver, whatever is lost', () => {
    for (const loss of losses) for (const rwnd of [2, 4, 16, 64]) for (const rtt of [10, 40, 200]) {
      const run = transfer(rtt, loss, rwnd)
      const delivered = run.events.filter((e) => (e.kind === 'data' || e.kind === 'retx') && e.seg).map((e) => e.seg!)
      expect(delivered.slice().sort((a, b) => a - b), `${loss} rwnd ${rwnd} rtt ${rtt}`).toEqual(Array.from({ length: SEGMENTS }, (_, i) => i + 1))
      expect(run.retransmissions).toBe(loss === 'none' ? 0 : 1)
    }
  })

  it('never has more in flight than the receive window, and grows the window by slow start until a loss', () => {
    for (const rwnd of [2, 4, 16, 64]) for (const loss of losses) {
      const run = transfer(40, loss, rwnd)
      for (const round of run.rounds) expect(round.sent.length).toBeLessThanOrEqual(rwnd)
    }
    const windows = transfer(40, 'none', 64).rounds.map((r) => r.window)
    expect(windows).toEqual([INITIAL_CWND, 8, 16, 32])
  })

  it('repairs a loss with three or more duplicate ACKs by fast retransmit, and otherwise by the timer', () => {
    const early = transfer(40, 'early', 64), tail = transfer(40, 'tail', 64)
    const lossRound = early.rounds.find((r) => r.lost)!
    expect(lossRound.dupAcks).toBeGreaterThanOrEqual(3)
    expect(early).toMatchObject({ fastRetransmits: 1, timeouts: 0 })
    expect(tail.rounds.find((r) => r.lost)!.dupAcks).toBeLessThan(3)
    expect(tail).toMatchObject({ fastRetransmits: 0, timeouts: 1 })
    // The timer costs at least MIN_RTO_MS; fast retransmit costs about one round trip.
    expect(tail.time - transfer(40, 'none', 64).time).toBeGreaterThanOrEqual(MIN_RTO_MS)
    expect(early.time - transfer(40, 'none', 64).time).toBeLessThan(MIN_RTO_MS)
  })

  it('halves the window after fast retransmit and restarts from one segment after a timeout', () => {
    const early = transfer(40, 'early', 64)
    const i = early.rounds.findIndex((r) => r.lost)
    expect(early.rounds[i + 1].window).toBe(Math.max(Math.floor(early.rounds[i].sent.length / 2), 2))
    const tail = transfer(40, 'tail', 64)
    const j = tail.rounds.findIndex((r) => r.lost)
    expect(tail.rounds[j + 1].window).toBe(1)
  })

  it('acknowledges cumulatively: duplicate ACKs name the hole, and the next ACK jumps past what was held', () => {
    const early = transfer(40, 'early', 64)
    const dups = early.events.filter((e) => e.kind === 'dup')
    expect(dups.length).toBeGreaterThanOrEqual(3)
    for (const d of dups) expect(d.text).toContain(`ack ${seqOf(5)},`)
    const afterRetx = early.events.find((e, k) => e.kind === 'ack' && k > early.events.findIndex((x) => x.kind === 'retx'))!
    expect(afterRetx.text).toMatch(/jumps past/)
    expect(seqOf(SEGMENTS) + MSS - 1).toBe(SEGMENTS * MSS)
  })

  it("follows RFC 6298's first-sample RTO with its 1 second floor, and scales time with the round trip", () => {
    expect(rtoAfterFirstSample(40)).toBe(1000)
    expect(rtoAfterFirstSample(500)).toBe(1500)
    expect(transfer(200, 'none', 64).time).toBe(5 * transfer(40, 'none', 64).time)
    expect(transfer(200, 'none', 64).roundTrips).toBe(transfer(40, 'none', 64).roundTrips)
  })
})
