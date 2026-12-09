## Overview

A reporting query reads one view, `SELECT * FROM order_report WHERE order_id = 42`. The view joins orders to 11 lookup tables with explicit JOINs, each lookup joined to orders. Before anything runs, PostgreSQL parses the text, resolves its names, lets the rewriter replace the view with its definition and asks the planner for the cheapest join order. You choose how many tables the view joins, `join_collapse_limit` and `geqo_threshold`, and watch how the planner splits and searches the join. The table names, and the planning time of 2 microseconds per join pair tried, are this model's.

## How it works

- **The parser checks only syntax:** the parser, built from gram.y and scan.l, checks the text's syntax and builds a raw parse tree without looking at the system catalogs. The transformation step that follows looks up tables, functions and types and builds the query tree, so a misspelled column fails there, before any planning.
- **The rewriter expands the view:** a view is a relation with an ON SELECT DO INSTEAD rule named `_RETURN`. The rewriter replaces the view's entry in the query with a subquery holding the view's own query, so a one-item query reaches the planner as a 12-table join.
- **Join orders are searched level by level:** below `geqo_threshold` the planner uses dynamic programming: all two-item joins, then all three-item joins built from them, and so on, trying joins that have a join clause first. Because every lookup joins only orders here, it builds the 2047 joins that contain orders from 11264 pairs. This model counts pairs; the real planner also costs several join methods per pair.
- **The collapse limit cuts the join list:** explicit JOINs are flattened into one list only while it has at most `join_collapse_limit` items, 8 by default. Past that the list is cut, and each piece is planned on its own: 12 tables become problems of 8 and 5 items, 480 pairs, but no order that starts with a table from the second piece is considered. At 1 the written order is kept.
- **GEQO plans the big problems:** a problem with at least `geqo_threshold` items, 12 by default, goes to the genetic query optimizer when `geqo` is on. At the default `geqo_effort` of 5 it starts from 250 random join orders and breeds 250 more, keeping the cheapest: 500 orders of 11 joins. It is faster, but it may not find the best plan.
- **Planning time against plan quality:** raising the limits lets the planner see more orders, and costs planning time that grows exponentially: an 18-table view searched exhaustively tries 1114112 pairs, over 2 s in this model, on every planning. Aha! raised geqo_threshold to 20 because a bad plan costs it more than extra planning; check Planning Time before copying that.

## Try it

1. Press play at the defaults: 12 tables, join_collapse_limit 8, geqo_threshold 12. The JOIN list is cut in two. **Join pairs tried** reads 480 and **Join problems** 8 + 5.
2. Set **join_collapse_limit** to 12. One 12-item problem reaches geqo_threshold, so GEQO plans it. **Join search** reads GEQO, **GEQO join orders** 500 and **Join pairs tried** 5500.
3. Set **geqo_threshold** to 20, as Aha! did. The 12 items are searched exhaustively. **Join pairs tried** reads 11264 and **Planning time, this model** 22.53 ms.
4. Set **Tables in the view** to 18 and **join_collapse_limit** to 18. Still below the threshold, the search explodes. **Join pairs tried** reads 1114112 and **Planning time, this model** 2228 ms.

## Sources

- [51.1. The Path of a Query (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/query-path.html): parser, rewrite system, planner/optimizer and executor; the rewriter realizes views by rewriting the query to the base tables
- [51.3. The Parser Stage (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/parser-stage.html): gram.y and scan.l; no catalog lookups during raw parsing; the transformation process builds the query tree
- [39.2. Views and the Rule System (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/rules-views.html): a view is a relation with an ON SELECT DO INSTEAD rule named _RETURN; the rewriter substitutes a subquery range-table entry
- [51.5. Planner/Optimizer (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/planner-optimizer.html): near-exhaustive search below geqo_threshold, joins with a join clause tried first, heuristics above it
- [14.3. Controlling the Planner with Explicit JOIN Clauses (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/explicit-joins.html): join orders grow exponentially; join_collapse_limit = 1 keeps the written order; from_collapse_limit for subqueries from views
- [19.7. Query Planning (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/runtime-config-query.html): geqo on, geqo_threshold 12, geqo_effort 5, from_collapse_limit 8, join_collapse_limit set the same as from_collapse_limit
- [61.3. Genetic Query Optimization (GEQO) in PostgreSQL (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/geqo-pg-intro.html): join orders encoded as strings, the least fit discarded, the best one found used; geqo_seed makes it repeatable
- [initsplan.c, allpaths.c and geqo_main.c (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/backend/optimizer/plan/initsplan.c): deconstruct_recurse cuts the JOIN list at join_collapse_limit; make_rel_from_joinlist calls geqo() when levels_needed >= geqo_threshold; gimme_pool_size and gimme_number_generations
- [Optimizing with the PostgreSQL deterministic query planner (Aha! engineering, 2022)](https://www.aha.io/engineering/articles/optimizing-with-the-postgresql-deterministic-query-planner): why Aha! raised geqo_threshold to 20 and raises join_collapse_limit and from_collapse_limit
