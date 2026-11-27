## Overview

At the on-sale moment thousands of fans press Buy for a few hundred tickets within seconds. The event page they see is cached and can be wrong by the time they click, so the only thing that decides is a check in the database made while holding a lock: count what is left, then claim one. A claim is a hold for a limited time, so tickets left in abandoned carts return to sale.

## How it works

- **Availability on the page is a hint:** The event page and its "7 left" come from a cache refreshed every few seconds, because thousands of page views cannot each run a count. Every fan who loaded the page in the same second sees the same number, so 12 fans can try for 7 tickets. The page only decides who tries, never who gets one.
- **Check under a lock:** A Buy opens a transaction, takes a PostgreSQL advisory lock on the quota, counts what is left and inserts the cart position before committing. A second Buy of the same quota waits at the lock until the first commits, then sees the new count. Without the lock, two requests could both count 1 left and both insert: one ticket sold twice. pretix gives up after 3 seconds of waiting with a lock timeout.
- **A hold that expires:** A successful check creates a cart position held for 30 minutes (pretix's default reservation period) while the fan enters details and pays. A periodic task deletes expired cart positions, which frees their tickets. With 12 attempts on 7 tickets, 7 are held and 5 are refused at once with a clear "sold out", rather than at the payment step.
- **The quota counts every claim:** Available is the limit minus paid orders, minus orders awaiting payment, minus live cart positions. With a limit of 100, 85 paid and 8 awaiting payment, 7 are left. Unpaid orders whose payment period lapses free their tickets too, which is how a sold-out show can have tickets again an hour later.

## Try it

1. Press play at the defaults: 12 checkout attempts, 7 available seats. Every fan loads the cached page, then presses Buy. The first 7 come back held and go on to pay; the rest come back sold out. **Rejected checkouts** reads 5.
2. Set **Checkout attempts** to 16 and keep **Available seats** at 7. **Tickets held** stays at 7 and **Rejected checkouts** rises to 9.
3. Set **Checkout attempts** to 12 and **Available seats** to 10. **Tickets held** reads 10 and **Rejected checkouts** drops to 2.

## Sources

- [pretix: quotas and how availability is calculated](https://docs.pretix.eu/en/latest/development/concepts.html)
- [pretix: resource locking with PostgreSQL advisory locks](https://docs.pretix.eu/en/latest/development/implementation/locking.html)
- [PostgreSQL: advisory locks](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS)
