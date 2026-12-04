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
- [Project, Airflow 3.4.0 Documentation](https://airflow.apache.org/docs/apache-airflow/stable/project.html): started at Airbnb in October 2014, Apache top-level project in January 2019
- [Apache Airflow 2.0 is here! (December 17, 2020)](https://airflow.apache.org/blog/airflow-two-point-oh-is-here/): more than one scheduler supported from 2.0; MySQL 5 and MariaDB excluded at the time
- [Apache Airflow 3 is Generally Available! (April 22, 2025)](https://airflow.apache.org/blog/airflow-three-point-oh-is-here/): Airflow 3 release, Task Execution Interface, other-language task SDKs
- [Upgrading to Airflow 3, Airflow 3.4.0 Documentation](https://airflow.apache.org/docs/apache-airflow/stable/installation/upgrading_to_airflow3.html): no direct metadata database access from task code; heartbeats and state go through the API server
- [Configuration Reference, Airflow 3.4.0 Documentation](https://airflow.apache.org/docs/apache-airflow/stable/configurations-ref.html): use_row_level_locking True, task_instance_heartbeat_timeout 300 s, catchup_by_default False
- [airflow-core/src/airflow/models/dagrun.py (main)](https://raw.githubusercontent.com/apache/airflow/main/airflow-core/src/airflow/models/dagrun.py): UniqueConstraint on (dag_id, run_id), scheduled__ run ID format
- [airflow-core/src/airflow/models/dag.py (main)](https://raw.githubusercontent.com/apache/airflow/main/airflow-core/src/airflow/models/dag.py): next_dagrun_create_after, due DAGs selected with skip_locked=True
- [The Airflow 2.0 Scheduler, Astronomer (Dec 17, 2020)](https://www.astronomer.io/blog/airflow-2-scheduler/): active/active schedulers coordinating through the shared metadata database
- [Kubernetes Executor, cncf.kubernetes provider 11.1.0](https://airflow.apache.org/docs/apache-airflow-providers-cncf-kubernetes/stable/kubernetes_executor.html): each task instance runs in its own pod
