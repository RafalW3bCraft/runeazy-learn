## Overview

An exchange's core is a matching engine: it keeps an order book per instrument and turns crossing buy and sell orders into trades, in a strict order everyone can audit. It must be fast, never lose an acknowledged order and be able to rebuild its exact state after a crash. The LMAX Exchange architecture, described by Martin Fowler in 2011, is a well-known public design: a single-threaded in-memory engine fed by a journalled, replicated stream of input events.

## How it works

- **Price, then time:** Orders match by price-time priority. A buy limit order for 7 ACME at $11 meets the asks cheapest first: 2 shares at $10, then 3 at $11. The 4 at $12 are above the limit, so 5 shares fill in 2 trades at an average of $10.60 and 2 rest on the book as a bid at $11. Among orders at one price, the one that arrived first fills first.
- **One thread owns the book:** The engine applies input events one at a time on a single thread with everything in memory: no locks, no database calls, and a result that depends only on the order of events. LMAX reported 6 million orders a second this way on one thread.
- **Journal and replicate first:** Before the engine applies an event, it is written to a journal on disk and sent to a hot standby. LMAX does this with the Disruptor, a ring buffer where the journaller and replicator run in parallel and the business logic waits for both.
- **Replay rebuilds the book:** Because the book is the result of applying the events in order, a restart loads the last snapshot and replays the journal after it. The standby, applying the same events in the same order, holds an identical book and can take over.

## Try it

1. Press play at the defaults: buy 7 shares, limit $11. The order is journalled and replicated, then fills 2 at $10 and 3 at $11; two trades go to the market data feed. **Shares filled** reads 5 and **Shares resting** reads 2.
2. Set **Limit price** to 12 and keep **Buy quantity** at 7. Three trades: 2 at $10, 3 at $11, 2 at $12. **Shares filled** reads 7 and **Average price** reads 11.
3. Set **Buy quantity** to 14 and keep **Limit price** at 12. The book runs out. **Shares filled** reads 9 and **Shares resting** reads 5.

## Sources

- [Martin Fowler: The LMAX Architecture (2011)](https://martinfowler.com/articles/lmax.html)
- [LMAX Disruptor: technical paper and documentation](https://lmax-exchange.github.io/disruptor/)
- [FIX Trading Community: FIX protocol (NewOrderSingle, ExecutionReport)](https://www.fixtrading.org/standards/)
