import { describe, expect, it } from 'vitest'
import { bulkheadComparison, deadlineComparison, paymentComparison } from '../src/ui/incidents/checkoutPolicies'

describe('checkout policy comparisons', () => {
  it('accounts for retry wait and reply reserve against the original deadline', () => {
    const bounded = deadlineComparison.run(1)
    expect(bounded.rows).toEqual([['100 ms', '250 ms', 'Yes', 'Status at 950 ms'], ['300 ms', '50 ms', 'No', 'Pending at 950 ms']])
    expect(bounded.passed).toBe(true)
    expect(deadlineComparison.run(0).rows[1][3]).toBe('Timed out')
    expect(deadlineComparison.run(2).passed).toBe(false)
  })

  it('reconciles both unknown payment histories with one confirmed charge', () => {
    const replay = paymentComparison.run(2)
    expect(replay.rows).toEqual([['Charged', 0, 1, 'pay_9001'], ['Unsent', 1, 1, 'pay_9001']])
    expect(replay.passed).toBe(true)
    expect(paymentComparison.run(0).rows[0]).toEqual(['Charged', 1, 2, 'pay_9002'])
    expect(paymentComparison.run(1).rows[1]).toEqual(['Unsent', 0, 0, 'None'])
  })

  it('sizes the bulkhead against healthy demand and shared worker headroom', () => {
    expect(bulkheadComparison.run(1).rows).toEqual([['Healthy', 8, 0, '8 / 8'], ['Stalled', 10, 8, '8 / 8']])
    expect(bulkheadComparison.run(0).rows[0][2]).toBe(3)
    expect(bulkheadComparison.run(2).rows[1][3]).toBe('2 / 8')
    expect(bulkheadComparison.options.map((_, i) => bulkheadComparison.run(i).passed)).toEqual([false, true, false])
  })
})
