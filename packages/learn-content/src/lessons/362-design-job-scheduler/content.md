## Overview

A job scheduler turns "run this every night at 02:00" into exactly one run of each job for each intended time, even when several scheduler processes are alive for high availability. Apache Airflow is a widely used open-source example: since Airflow 2.0 you can run several schedulers against one PostgreSQL metadata database, which decides which runs exist, while Celery workers do the work.

## How it works

- **One run per intended time:** A run is identified by what it is for, not by who noticed it. Airflow keys a DAG run on (dag_id, run_id), and a scheduled run_id is built from the intended time, such as `scheduled__2026-11-23T02:00:00+00:00`. A second insert for the same slot violates the unique key instead of creating a second run. Without that key, 3 replicas that each see 3 due DAGs create 9 runs: 6 duplicates.
- **Lock the due rows:** Each scheduler loop selects due DAG rows with `SELECT ... FOR UPDATE SKIP LOCKED`. The first replica locks the 3 rows, creates the runs and moves each DAG's next run time forward; the others skip the locked rows and get nothing. That is why Airflow's multi-scheduler mode needs a database with SKIP LOCKED, such as PostgreSQL 12 or later.
- **Queue tasks to workers:** Deciding and doing are separate. With the CeleryExecutor the scheduler sends each ready task instance to a Redis broker, and any free Celery worker takes it, runs it and reports the result. In Airflow 3 workers report through the API server rather than writing to the database themselves.
- **Heartbeats, retries and missed runs:** A running task heartbeats; if the heartbeats stop for longer than the configured timeout (5 minutes by default), the scheduler treats the task as lost and retries it under its retry policy. Whether a run missed during an outage is created later is a decision you make per DAG with `catchup`. Because a retry can run the same task twice, the task itself must be safe to repeat.

## Try it

1. Press play at the defaults: 3 scheduler replicas, unique run key on. One replica gets the 3 due DAGs and the others get 0 rows; 3 runs are created and 3 tasks reach the workers. **Runs created** reads 3 and **Duplicate runs** reads 0.
2. Set **Unique run key** to Off and keep **Scheduler replicas** at 3. Every replica now creates its own run for each DAG. **Runs created** reads 9 and **Duplicate runs** reads 6.
3. Set **Scheduler replicas** to 6 and keep **Unique run key** Off. **Runs created** reads 18 and **Tasks queued** reads 18: the workers run every duplicate.

## Sources

- [Airflow: scheduler, running more than one scheduler](https://airflow.apache.org/docs/apache-airflow/stable/administration-and-deployment/scheduler.html)
- [Airflow: DAG runs, catchup and run IDs](https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/dag-run.html)
- [Airflow: Celery executor](https://airflow.apache.org/docs/apache-airflow-providers-celery/stable/celery_executor.html)
- [PostgreSQL: SELECT ... FOR UPDATE SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)
