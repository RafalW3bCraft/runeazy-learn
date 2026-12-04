## Overview

Counting distinct things exactly means remembering every one of them. HyperLogLog counts them approximately in fixed memory: it hashes each item, keeps a few registers that each remember only the largest rank seen, and estimates the count from those registers. Valkey, like Redis, has it built in: `PFADD`, `PFCOUNT` and `PFMERGE` on a key that never grows past about 12 KB, with a standard error of 0.81%. Here the web app runs `PFADD visits:2026-11-24 u:<id>` on every page view. 12 views come from 4 visitors; a sketch of 8 registers ends with 3 in use and estimates 4.

## How it works

- **Hash each visitor, keep only a maximum:** the visitor id is hashed. The first bits of the hash pick a register, here 3 bits for 8 registers, and the rank is one more than the number of leading zeros in the rest. u:4 hashes to `8153ce73`: register 4, rank 5. The register keeps the largest rank it has seen and forgets everything else, so memory never grows with the number of visitors.
- **Repeats change nothing:** a returning visitor hashes to the same register with the same rank, so nothing changes and `PFADD` answers 0. Page views do not inflate the count; only new visitors can. A new visitor can also answer 0, when its register already holds a larger rank, and a visitor can answer 1 without using a new register, as u:4 does after u:3 in register 4.
- **Estimate from the registers:** while many registers are empty, the estimate is linear counting, m ln(m / empty): 8 ln(8 / 5) = 4 for 3 used registers out of 8. Once most are full, the ranks take over: a rank of 5 is about a 1-in-32 event, so large ranks mean many distinct visitors. The standard error is about 1.04 / sqrt(m): 37% for 8 registers, 0.81% for Valkey's 16,384.
- **Sketches merge by taking maxima:** `PFMERGE visits:2026-w48` with the seven daily keys keeps, register by register, the larger rank. The result is the sketch of the union, so a visitor seen on three days is counted once. Adding the daily PFCOUNT results instead counts that visitor three times.

## Try it

1. Press play at the defaults: 12 page views, 8 registers. Each visitor’s first view makes a register grow, their repeat views change nothing, the dashboard asks PFCOUNT and the day is merged into the week. **Occupied registers** reads 3.
2. Set **Page views** to 36 and keep **Registers** at 8. **Occupied registers** reads 6, **Estimate** reads 11 and **True count** reads 12.
3. Set **Registers** to 64 and **Page views** to 36. **Occupied registers** reads 12 and **Estimate** reads 13.

## Sources

- [Valkey Command · PFADD](https://valkey.io/commands/pfadd/): returns 1 if at least one internal register was altered, 0 otherwise
- [Valkey Command · PFCOUNT](https://valkey.io/commands/pfcount/): standard error 0.81%; 12k bytes per key; dense form is 12288 bytes of 16384 6-bit counters; sparse and dense representations; several keys are merged into a temporary sketch; a HyperLogLog is a String readable with GET and restorable with SET
- [Valkey Command · PFMERGE](https://valkey.io/commands/pfmerge/): merges sketches into one approximating the union
- [Valkey source: src/hyperloglog.c, valkey.conf, README.md (unstable, read 2026-12-04)](https://github.com/valkey-io/valkey/blob/unstable/src/hyperloglog.c): HLL_P 14 (16,384 registers) of 6 bits; 'HYLL' magic header; merge keeps the maximum per register; Ertl's improved estimator; hll-sparse-max-bytes default 3000; Valkey forked from open-source Redis before its licence change
- [Redis new data structure: the HyperLogLog, Salvatore Sanfilippo (about 2014-04-01)](http://antirez.com/news/75): 16384 registers, 12 kbytes per key, standard error 0.81%; shipped in Redis 2.8.9
- [HyperLogLog: the analysis of a near-optimal cardinality estimation algorithm, Flajolet, Fusy, Gandouet and Meunier (AofA 2007)](https://algo.inria.fr/flajolet/Publications/FlFuGaMe07.pdf): standard error about 1.04/sqrt(m); rho as the position of the leftmost 1-bit; small-range correction m log(m/V) while registers are empty
