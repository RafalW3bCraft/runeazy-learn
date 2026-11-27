## Overview

A leaderboard keeps every player's score in order so that two questions are cheap: who is at the top, and where do I stand? A sorted set in Valkey or Redis answers both in O(log N). Scores arrive as match results from a stream, so the design must also count each match exactly once and be able to rebuild the board from a durable record.

## How it works

- **Scores in a sorted set:** Each player is a member with a numeric score. `ZINCRBY lb 5 p:1203` adds points and moves the member to its new place; `ZRANGE lb 0 9 REV WITHSCORES` returns the top 10, highest first. Both cost O(log N) plus the members returned, so a board of millions answers in well under a millisecond on the server.
- **Ranks and ties:** `ZREVRANK lb p:0007` returns a position counted from 0. Equal scores are ordered by member name, so two players on 40 points get different positions for no reason a player would accept. To let ties share a rank, count the players strictly above instead: `ZCOUNT lb (40 +inf` plus one. With 40 points here you are 5th by position but =3rd by shared rank.
- **Counting each match once:** Kafka delivers at least once, so a result can arrive twice. The service first inserts it into PostgreSQL with a unique key on (match_id, player_id) and only calls `ZINCRBY` when the insert added a row. The table is also the source of truth: if the sorted set is lost, it is rebuilt by summing the history.
- **Very large boards:** One sorted set comfortably holds millions of members. Beyond that, or for fairness, boards are split by season, region or friends list. Exact ranks matter near the top; for a player millions down, an approximate rank from a histogram of score ranges is usually good enough and far cheaper.

## Try it

1. Press play at the defaults: your score 40, ties share a rank. Match results flow in, one duplicate is skipped, and rank requests come back from the sorted set. **Your rank** reads 3 and **Players tied with you** reads 2.
2. Set **Ties share a rank** to Off and keep **Your score** at 40. Rank answers now carry a position. **Your rank** reads 5, though nothing about the scores changed.
3. Set **Your score** to 41 and keep **Ties share a rank** Off. **Players tied with you** drops to 0 and **Your rank** reads 3.

## Sources

- [Valkey: sorted sets, including leaderboards](https://valkey.io/topics/sorted-sets/)
- [Valkey: ZREVRANK](https://valkey.io/commands/zrevrank/)
- [Valkey: ZCOUNT](https://valkey.io/commands/zcount/)
