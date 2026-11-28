export interface PolicyResult {
  rows: (string | number)[][]
  passed: boolean
  reason: string
}

export interface Comparison {
  brief: string
  cases: string[]
  control: string
  options: string[]
  columns: string[]
  run: (option: number) => PolicyResult
}

function deadlineResult(backoff: number, option: number) {
  const start = 550 + backoff
  const useful = 200
  const available = 1000 - start - 100
  const sent = option === 0 || (option === 1 && available >= useful)
  const replyAt = start + (sent ? useful : 0) + 100
  return { sent, replyAt, available, onTime: replyAt <= 1000 }
}

export const deadlineComparison: Comparison = {
  brief: 'Return the payment status within 1,000 ms when a retry fits. Otherwise return pending within the same deadline. The retry reads a status and causes no charge.',
  cases: ['At 550 ms the first lookup has failed. The next lookup would take 200 ms and the caller needs 100 ms for the reply.', 'Replay that trace with a 100 ms backoff and a 300 ms backoff. Predict which retry can finish in time.'],
  control: 'Retry policy',
  options: ['Start a fresh 450 ms timeout after each wait', 'Retry only if the original budget fits the lookup and reply', 'Skip every retry'],
  columns: ['Backoff', 'Usable', 'Retry sent', 'Caller at 1 s'],
  run(option) {
    const waits = [100, 300]
    const results = waits.map((n) => deadlineResult(n, option))
    const passed = results[0].sent && results[0].onTime && !results[1].sent
    return {
      rows: results.map((r, i) => [waits[i] + ' ms', r.available + ' ms', r.sent ? 'Yes' : 'No',
        r.onTime ? (r.sent ? 'Status' : 'Pending') + ' at ' + r.replyAt + ' ms' : 'Timed out']),
      passed,
      reason: passed ? 'The short path returns status at 950 ms. The long path has only 50 ms for a 200 ms call, so it returns pending at 950 ms without sending the retry.'
        : results[1].sent ? 'The long path would deliver the answer at 1,150 ms, after the caller left. The fresh attempt timer hid the end-to-end deadline.'
        : 'The short path has 250 ms available. Skipping that retry loses a status result the customer could have received on time.',
    }
  },
}

export const paymentComparison: Comparison = {
  brief: 'Recover one $25 order after the worker crashes. The API has only a pending row. The phone should receive a confirmed provider receipt and the customer should pay exactly once.',
  cases: ['Case A: the provider charged the card and its reply was lost.', 'Case B: the first call never reached the provider. Both cases use the same merchant, amount and operation. The provider still retains completed keys.'],
  control: 'Recovery action',
  options: ['Send the charge with a new provider key', 'Return success using only the pending API row', 'Replay the original amount and provider key'],
  columns: ['Before crash', 'New charges', 'Total', 'Confirmed receipt'],
  run(option) {
    const results = [true, false].map((charged) => {
      const contactsProvider = option !== 1
      const replays = option === 2 && charged
      const added = Number(contactsProvider && !replays)
      const total = Number(charged) + added
      const receipt = contactsProvider ? (total === 2 ? 'pay_9002' : 'pay_9001') : 'None'
      return { charged, added, total, receipt }
    })
    return {
      rows: results.map((r) => [r.charged ? 'Charged' : 'Unsent', r.added, r.total, r.receipt]),
      passed: results.every((r) => r.total === 1 && r.receipt !== 'None'),
      reason: option === 2 ? 'One replay returns the existing receipt. The other performs the first charge. Both end with one charge and a confirmed reference to save in the API row.'
        : option === 0 ? 'A new key creates a second $25 charge in case A. The client saw the same pending state in both histories.'
        : 'Pending proves the API claimed the work. It contains no confirmed receipt. Reporting success leaves the customer uncharged in case B.',
    }
  },
}

export const bulkheadComparison: Comparison = {
  brief: 'Pick a review concurrency limit for one 20-worker API instance. Admit the healthy peak of eight reviews while keeping room for eight price lookups during a review stall.',
  cases: ['Healthy peak: eight reviews start, then eight independent price lookups arrive.', 'Stalled peak: eighteen review calls arrive first, then the same eight price lookups. Measure admission before any calls finish. The breaker is closed and permit wait is zero.'],
  control: 'Concurrent review permits',
  options: ['5 permits', '10 permits', '20 permits'],
  columns: ['Burst', 'Reviews in', 'Reviews refused', 'Prices in'],
  run(option) {
    const limit = [5, 10, 20][option]
    const peaks = [8, 18].map((demand) => {
      const reviews = Math.min(limit, demand)
      return { reviews, refused: demand - reviews, prices: Math.min(8, 20 - reviews) }
    })
    return {
      rows: peaks.map((r, i) => [i === 0 ? 'Healthy' : 'Stalled', r.reviews, r.refused, r.prices + ' / 8']),
      passed: peaks[0].refused === 0 && peaks[1].prices === 8,
      reason: limit === 10 ? 'All eight healthy reviews fit. During the stall, ten reviews occupy workers and eight are refused locally. All eight price lookups start with two workers to spare.'
        : limit === 5 ? 'Prices fit, but three healthy reviews are refused before they reach the service. This limit is below the measured healthy peak.'
        : 'All eighteen stalled reviews occupy workers. Only two of the eight price lookups can start. Healthy traffic is now losing capacity to reviews.',
    }
  },
}
