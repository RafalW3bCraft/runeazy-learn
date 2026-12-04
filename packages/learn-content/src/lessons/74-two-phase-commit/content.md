## Overview

Two-phase commit makes one transaction atomic across several databases. A coordinator first asks every participant to prepare, which in PostgreSQL is `PREPARE TRANSACTION`: the participant writes the transaction to disk and promises it can commit. Only when every participant has voted yes does the coordinator log its decision and send `COMMIT PREPARED`; one no vote means `ROLLBACK PREPARED` for all. Here a checkout changes three PostgreSQL databases, orders, payments and stock. You can make stock vote no, crash the coordinator before or after its decision and choose how long it stays down.

## How it works

- **Prepare is a promise:** after `PREPARE TRANSACTION` the transaction survives a restart, keeps its locks and can only be ended by `COMMIT PREPARED` or `ROLLBACK PREPARED`. PostgreSQL ships with `max_prepared_transactions = 0`, which turns the feature off.
- **One no vote aborts all:** a participant whose transaction failed answers no (its prepare becomes a rollback). The coordinator rolls back the others; Committed reads 0.
- **The decision log:** the decision is written durably before phase 2. A coordinator that crashes after the first `COMMIT PREPARED` reads commit from its log on restart and finishes the 2 it had not reached.
- **Blocked in doubt:** a coordinator lost before its decision leaves all 3 prepared participants unable to decide. They hold their locks until it returns; with no decision logged it presumes abort.
- **Recovering in-doubt transactions:** `pg_prepared_xacts` lists them. Only the coordinator's log says how to finish each one, and long-lived prepared transactions block other writers and hold back VACUUM.

## Try it

1. Press play at the defaults: every database votes yes and the coordinator does not crash. Updates, then PREPARE with three yes answers, a commit written to the decision log, then COMMIT PREPARED everywhere. **Committed** reads 1 and **In doubt** 0.
2. Turn on **Stock votes no**. Stock answers no, the coordinator sends ROLLBACK PREPARED to orders and payments and the checkout gets 409. **Committed** reads 0 and **In doubt** 0.
3. Turn off **Stock votes no** and set **Coordinator crash** to Before decision. Three yes votes, then the coordinator is lost and the checkout gets 503. All three wait prepared until it restarts, reads no decision and rolls them back. **In doubt** reads 3.
4. Set **Coordinator crash** to After first commit. Orders commits, then the coordinator is lost; on restart it reads commit from its log and finishes the others. **In doubt** reads 2 and **Committed** 1.
5. Set **Coordinator crash** to Before decision and **Coordinator down for** to 300. The same three prepared transactions now hold their locks for five minutes. **Max lock wait** reads 300 s.

## Sources

- [PREPARE TRANSACTION (PostgreSQL 19 documentation)](https://www.postgresql.org/docs/current/sql-prepare-transaction.html): state stored on disk, no longer tied to the session, failure becomes ROLLBACK, meant for external transaction managers, held locks, VACUUM and wraparound caution
- [COMMIT PREPARED (PostgreSQL 19 documentation)](https://www.postgresql.org/docs/current/sql-commit-prepared.html): finishes a prepared transaction from any session, by the same user or a superuser
- [67.4. Two-Phase Transactions (PostgreSQL 19 documentation)](https://www.postgresql.org/docs/current/two-phase.html): intended for external transaction management systems, follows the X/Open XA model
- [53.18. pg_prepared_xacts (PostgreSQL 19 documentation)](https://www.postgresql.org/docs/current/view-pg-prepared-xacts.html): gid, prepared time, owner and database columns
- [19.4. Resource Consumption (PostgreSQL 19 documentation)](https://www.postgresql.org/docs/current/runtime-config-resource.html): max_prepared_transactions defaults to 0 (disabled), set at server start, at least max_connections when used
