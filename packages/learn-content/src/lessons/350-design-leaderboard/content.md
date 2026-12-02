## Overview

A leaderboard keeps every player's score in order so that two questions are cheap: who is at the top, and where do I stand? A sorted set in Valkey or Redis answers both with logarithmic work. Scores arrive as match results from a stream, and the service writes each one to two systems that share no transaction: PostgreSQL, the durable history, and the sorted set. The design must still count every match exactly once in the board, even when the service crashes between those two writes.

## How it works

- **Scores in a sorted set:** Each player is a member with a numeric score. `ZINCRBY lb 5 p:1203` adds points and `ZADD lb 40 p:1203` sets the score outright; either moves the member to its new place in O(log N). `ZRANGE lb 0 9 REV WITHSCORES` returns the top 10 in O(log N + M), where M is the number of members returned. Complexity says how the work grows with the board; the time a request takes also depends on the hardware, the network, the reply size and what else the server is doing, so measure it under your own load.
- **Ranks and ties:** `ZREVRANK lb p:0007` returns a position counted from 0. Equal scores are ordered by member name, so two players on 40 points get different positions for no reason a player would accept. To let ties share a rank, count the players strictly above instead: `ZCOUNT lb (40 +inf` plus one. With 40 points here you are 5th by position but =3rd by shared rank.
- **Counting each match once:** Kafka delivers at least once, and the consumer commits its offset only after it has applied a result, so a crash means the result is delivered again. Adding points only when the PostgreSQL insert adds a row stops a plain redelivery counting twice, but it loses points when the crash falls after the database commit and before the sorted-set write: the redelivered result finds its row and is skipped. Instead, insert the result and add its points to the player's `totals` row in one transaction, then write the total itself with `ZADD lb GT 44 p:1203`. Writing an absolute total twice changes nothing, so a crash at either gap heals when the result is redelivered. `GT` keeps a delayed, smaller total from overwriting a newer one, which holds only while totals never go down.
- **Very large boards:** One sorted set can hold millions of members; its operations stay logarithmic and the cost that grows is memory. Beyond that, or for fairness, boards are split by season, region or friends list. Exact ranks matter near the top; for a player millions down, an approximate rank from a histogram of score ranges is usually good enough and far cheaper. Because `totals` is the source of truth, the board can always be rebuilt from it, and a periodic job that compares the two catches anything the design missed.

## Try it

1. Press play at the defaults: your score 40, ties share a rank, results applied with `ZADD GT`, no crash. **Your rank** reads 3 and **Players tied with you** reads 2.
2. Set **Ties share a rank** to Off and keep **Your score** at 40. Rank answers now carry a position. **Your rank** reads 5, though nothing about the scores changed.
3. Set **Your score** to 41 and keep **Ties share a rank** Off. **Players tied with you** drops to 0 and **Your rank** reads 3.
4. Set **Apply a result by** to ZINCRBY if the row is new and **Crash while applying match 8812** to After the database commit. The redelivered result finds its row and is skipped. **Points lost** reads 5: **Board p:1203** reads 39 while **History p:1203** reads 44.
5. Keep the crash and set **Apply a result by** to ZINCRBY every delivery. That heals this crash, but set the crash to After the Valkey write and the same result is added twice: **Points counted twice** reads 5.
6. Set **Apply a result by** to ZADD GT the total and try both crash points. **Points lost** and **Points counted twice** both read 0, and the board matches the history.

## Model limits

This is a teaching model, not a production system. One consumer applies four results in order and crashes at most once; a real deployment has many partitions, consumers and retries. Ranks are computed from a fixed list of other players. Totals that can go down (penalties, corrections) need a version or timestamp check instead of `GT`. No latency figures are modelled.

## Sources

- [Valkey: sorted sets, including leaderboards](https://valkey.io/topics/sorted-sets/)
- [Valkey: ZADD (options GT, LT, NX and complexity)](https://valkey.io/commands/zadd/)
- [Valkey: ZRANGE (complexity O(log(N)+M))](https://valkey.io/commands/zrange/)
- [Valkey: ZREVRANK](https://valkey.io/commands/zrevrank/)
- [Valkey: ZCOUNT](https://valkey.io/commands/zcount/)
- [AWS Prescriptive Guidance: transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), for the same dual-write problem solved with an outbox and idempotent consumers
