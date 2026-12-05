## Overview

A sorted set associates each unique member with a numeric score and supports ordered access. It is useful for leaderboards, schedules and ranked windows. Updating a member score moves the member rather than adding a second copy of it.

## How it works

- **Score and member ordering:** Ordering is by score and then by member bytes when scores tie. Reversed ranges reverse that ordering too. Rank-based ranges and score-based ranges answer different questions, while offset and limit affect the returned window. The three-member example uses one-based displayed leaderboard positions; native rank commands use zero-based ranks.
- **Worked example:** Amy and Cam each score twenty while Ben scores ten. Descending order places Ben third. Raising Ben to thirty makes him first; reading in ascending order makes the same score third. Equal scores use member ordering, not arrival order.
- **Operational decisions:** Choose whether a larger or smaller score is better and document tie behavior. Limit result sizes, consider how scores are updated atomically, and keep rank calculations separate from business rules such as shared places for equal scores. Do not assume insertion order breaks a tie.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
ZADD scores 20 amy 10 ben 20 cam
ZRANGE scores 0 -1 REV WITHSCORES
ZADD scores 30 ben
ZREVRANK scores ben
```

## Try it

1. Press play at the defaults. With Ben score = 10, Use ascending order = Off, the Ben leaderboard rank reading is 3.
2. Raise Ben score to thirty. With Ben score = 30, Use ascending order = Off, the Ben leaderboard rank reading is 1.
3. Read those scores in ascending order. With Ben score = 30, Use ascending order = On, the Ben leaderboard rank reading is 3.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Sorted Sets](https://valkey.io/topics/sorted-sets/)
