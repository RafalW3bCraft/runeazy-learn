## Overview

A graph database stores things as vertices and the relationships between them as edges, and answers questions by walking from vertex to vertex. Apache AGE adds this to PostgreSQL: you create a graph, write openCypher inside SQL, and AGE keeps vertices and edges in ordinary tables. Here an expenses app keeps the org chart of a 5,000-person company as a graph and asks two questions all day: who is below this manager, and is this claimant below them at all.

## How it works

- **Vertices, edges and labels:** Each employee is a vertex with the label Employee; each "reports to" is a REPORTS_TO edge from the employee to their manager. AGE creates a schema for the graph and a table per label, so an edge is a row with a start_id and an end_id. A change of manager deletes one edge and creates another.
- **One hop is an index join:** A pattern with a fixed number of hops, such as `MATCH (m:Employee {id: 100})<-[:REPORTS_TO]-(e)`, becomes an SQL join between the label tables on end_id and start_id. AGE creates B-tree indexes on start_id and end_id for every edge label, so "who reports to 100?" reads the few matching edges, however large the table.
- **Variable length walks a cached graph:** A variable-length match such as `<-[:REPORTS_TO*1..2]-` works differently. AGE first gets the connection's in-memory copy of the whole graph, built by reading every vertex and edge label table: here 5,000 vertices and 4,999 edges, 9,999 rows. Then it walks that copy depth first, following one edge into each person it finds: 3 reports per manager and 2 levels walk 12 edges and return 12 people. The first match pays for the whole graph; later ones reuse the copy.
- **Depth multiplies the frontier:** With 3 reports per manager, level 1 has 3 people, level 2 has 9 and level 3 has 27: each level is the last one times the fan-out. The team within 2 levels is 3 + 9 = 12; at 4 levels it is 120. AGE never reuses an edge within one path but may revisit a vertex, so an unbounded `*` on a graph with cycles can enumerate a huge number of paths. Bound the depth in every query.
- **A path answers a permission question:** Before approving a claim, the app asks whether a REPORTS_TO path leads from the claimant to the manager within the approval depth. Employee 1001 reports straight to 100, so a path of 1 edge exists and the approval goes ahead. Employee 2001 sits under another manager, the walk goes up without reaching 100, the match returns 0 rows and the app answers 403.
- **A write invalidates the cache:** The in-memory copy is only valid while the graph is unchanged. In AGE's development branch and its 1.8.0 release candidate for PostgreSQL 18, a graph version counter is bumped by every Cypher write, so one moved edge makes the next variable-length match reload all 9,999 rows. Earlier releases compare transaction snapshots instead and rebuild whenever the snapshot differs, which on a busy server is most statements.

## Try it

1. Press play at the defaults: 3 reports per manager, 2 levels down. The team query comes back with every person below the manager, the approval for 1001 finds a path and the one for 2001 is refused. **Team size** reads 12, **Edges walked** 12 and **Graph rows cached** 9999.
2. Set **Levels down** to 4 and keep **Reports per manager** at 3. **Team size** jumps to 120, **Frontier** reads 81 and **Edges walked** 120.
3. Set **Reports per manager** to 6 and **Levels down** to 2. **Team size** and **Edges walked** read 42.
4. Set **Reports per manager** to 1 and **Levels down** to 1. **Team size** reads 1, but **Graph rows cached** still reads 9999.

## Model limits

The company size (5,000 employees, a perfect tree with the same number of reports per manager) is illustrative. The model counts rows and edges, not time; it does not model the cost of building the hash tables, row-level security, which makes AGE rebuild the copy for every statement, or how often other transactions change the snapshot.

## Sources

- [Overview (Apache AGE master documentation)](https://age.apache.org/age-manual/master/intro/overview.html): AGE is a PostgreSQL extension that adds graph database functionality with openCypher alongside SQL
- [Graphs (Apache AGE master documentation)](https://age.apache.org/age-manual/master/intro/graphs.html): create_graph makes a namespace listed in ag_catalog.ag_graph; each label becomes a table in it
- [MATCH (Apache AGE master documentation)](https://age.apache.org/age-manual/master/clauses/match.html): variable-length edges such as *1..3 and unbounded *
- [apache/age: age_vle.c (master)](https://github.com/apache/age/blob/master/src/backend/utils/adt/age_vle.c): variable-length matches use edge-isomorphism (an edge at most once per path, vertices may recur); paths are found by depth-first search over the cached graph; bounded patterns cost polynomial in the edges, factorial in the depth bound; unbounded patterns on cycle-rich graphs are O(E!) in the worst case
- [apache/age: age_global_graph.c (master)](https://github.com/apache/age/blob/master/src/backend/utils/adt/age_global_graph.c): the cache is built by scanning every vertex and every edge label table into backend-local hash tables and reused until invalid; a per-graph version counter (bumped by Cypher CREATE, DELETE, SET and MERGE and by triggers on label tables) or, without it, a snapshot comparison decides; caches loaded under row-level security are rebuilt every statement
- [apache/age: label_commands.c (master)](https://github.com/apache/age/blob/master/src/backend/commands/label_commands.c): each label table has an id primary key; edge labels get B-tree indexes on start_id and end_id
- [apache/age: cypher_clause.c (master)](https://github.com/apache/age/blob/master/src/backend/parser/cypher_clause.c): a fixed edge in a pattern becomes join conditions on start_id and end_id
- [apache/age on GitHub](https://github.com/apache/age): release tags show the graph version counter in PG18/v1.8.0-rc0 (July 2026) and not in earlier releases such as PG17/v1.7.0-rc0
