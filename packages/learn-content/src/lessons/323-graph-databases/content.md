## Overview

A graph database stores things as vertices and the relationships between them as edges, and answers questions by walking from vertex to vertex. Apache AGE adds this to PostgreSQL: you create a graph, write openCypher inside SQL, and AGE keeps vertices and edges in ordinary tables. Here an expenses app keeps the org chart as a graph and asks two questions all day: who is below this manager, and is this claimant below them at all.

## How it works

- **Vertices, edges and labels:** Each employee is a vertex with the label Employee; each "reports to" is a REPORTS_TO edge from the employee to their manager. AGE creates a schema for the graph and a table per label, so an edge is a row with a start_id and an end_id. A change of manager deletes one edge and creates another.
- **Traverse by following edges:** A variable-length match such as `MATCH (m:Employee {id: 100})<-[:REPORTS_TO*1..2]-(e)` starts at one vertex and follows edges a hop at a time. Each vertex it expands needs one lookup of the edges that end there, which this model counts as one index scan on end_id: 3 reports per manager and 2 levels cost 4 and return 12 people. AGE itself runs a variable-length match over an in-memory copy of the graph's vertices and edges that it loads from the label tables, and that load grows with the whole graph.
- **Depth multiplies the frontier:** With 3 reports per manager, level 1 has 3 people, level 2 has 9 and level 3 has 27: each level is the last one times the fan-out. The team within 2 levels is 3 + 9 = 12; at 4 levels it is 120. Bound the depth in every query, because an unbounded `*` on a graph with cycles or many paths can run until a timeout stops it.
- **A path answers a permission question:** Before approving a claim, the app asks whether a REPORTS_TO path leads from the claimant to the manager within the approval depth. Employee 1001 reports straight to 100, so a path of 1 hop exists and the approval goes ahead. Employee 2001 sits under another manager, the match returns 0 rows and the app answers 403.

## Try it

1. Press play at the defaults: 3 reports per manager, 2 levels down. The team query comes back with every person below the manager, the approval for 1001 finds a path and the one for 2001 is refused. **Team size** reads 12 and **Index scans** reads 4.
2. Set **Levels down** to 4 and keep **Reports per manager** at 3. **Team size** jumps to 120, **Frontier** reads 81 and **Index scans** reads 40.
3. Set **Reports per manager** to 6 and **Levels down** to 2. **Team size** reads 42 and **Index scans** reads 7.

## Sources

- [Overview (Apache AGE master documentation)](https://age.apache.org/age-manual/master/intro/overview.html): AGE is a PostgreSQL extension that adds graph database functionality with openCypher alongside SQL
- [Graphs (Apache AGE master documentation)](https://age.apache.org/age-manual/master/intro/graphs.html): create_graph makes a namespace listed in ag_catalog.ag_graph with parent tables _ag_label_vertex and _ag_label_edge; each label is a table, created automatically when Cypher first uses it
- [MATCH (Apache AGE master documentation)](https://age.apache.org/age-manual/master/clauses/match.html): variable-length edges such as *3..5, *..5 and *, which return all matching paths; the SELECT * FROM cypher(...) AS (... agtype) form
- [Prepared Statements (Apache AGE master documentation)](https://age.apache.org/age-manual/master/advanced/prepared_statements.html): a PostgreSQL parameter as the third argument of cypher(), holding an agtype map of Cypher parameters
- [apache/age on GitHub](https://github.com/apache/age): Apache License 2.0
- [Apache AGE source, PG17/v1.6.0-rc0 and master (label_commands.c, ag_label.h, cypher_clause.c, cypher_gram.y, age_vle.c, age_global_graph.c)](https://github.com/apache/age/tree/master/src/backend): edge tables have id, start_id, end_id and properties with a primary key on id; fixed-length edges become joins on start_id/end_id; variable-length edges run in age_vle over a global graph cache that loads every vertex and edge of the graph; an edge pattern takes a single label; unbounded patterns enumerate paths with no termination guarantee beyond edge uniqueness
