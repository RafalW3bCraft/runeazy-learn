/** PostgreSQL catalogue topics and their bounded execution examples. */
export const POSTGRES_TOPICS = {
  "pg-use-types-constraints-and-jsonb": "constraints",
  "pg-use-reading-explain": "planner",
  "pg-use-migrations-without-downtime": "migration",
  "pg-use-connection-pooling-with-pgbouncer": "pool",
  "pg-use-watching-it-pg-stat-statements": "rank",
  "pg-use-read-replicas-in-practice": "replica",
  "pg-use-partitioning-big-tables": "partition",
  "pg-inside-process-model": "process",
  "pg-inside-8-kb-pages-and-shared-buffers": "buffers",
  "pg-inside-heap-tuples-and-the-tuple-header": "visibility",
  "pg-inside-b-tree-indexes": "tree",
  "pg-inside-wal-and-checkpoints": "redo",
  "pg-inside-vacuum-and-autovacuum": "vacuum",
  "pg-inside-locks-and-deadlocks": "deadlock",
  "pg-inside-parser-rewriter-and-planner": "planner",
  "pg-inside-statistics-and-cost-estimates": "planner",
  "pg-inside-the-executor-and-its-nodes": "planner",
  "pg-inside-streaming-replication": "stream",
  "pg-inside-crash-recovery": "redo",
  "pg-inside-logical-decoding": "slot"
} as const
export type PostgresTopic = keyof typeof POSTGRES_TOPICS
