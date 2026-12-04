## Overview

GraphQL lets a client ask one endpoint for exactly the fields it needs, in the shape it needs them, checked against a typed schema. The server answers by calling a resolver function for every field of every object. That is where the cost hides: a feed of 16 posts with their authors can turn one HTTP request into 17 database queries, unless the author lookups are batched with DataLoader into 2.

## How it works

- **One request, the fields you ask for:** The page sends `query { posts(first: 4) { title author { name } } }` as one POST to /graphql. The server validates it against the schema, runs it, and returns a `data` object with exactly that shape: no extra fields, no second round trip for the authors. A resolver that fails does not fail the request: the response comes back with a 2xx status (usually 200; the draft GraphQL-over-HTTP spec recommends 294 with its newer media type), partial data and an `errors` array naming the failed path, so clients must check `errors`.
- **Resolvers and the N+1 problem:** The executor calls `Post.author` once per post. If that resolver runs `SELECT ... FROM authors WHERE id = $1`, a list of N posts costs 1 query for the posts plus N for the authors: 5 round trips for 4 posts, 17 for 16. Each query is cheap; their number and the round trips are not.
- **Batching with DataLoader:** Resolvers call `authors.load(id)` instead. DataLoader collects every key requested in the same tick of the event loop, removes duplicates and calls a batch function once, which runs `WHERE id = ANY($1)`: 2 round trips whatever the number of posts. The batch function must return one result per key, in key order. Create a new DataLoader per request: its cache is per request, so users never see each other’s data.
- **Limiting what clients can ask:** One query can nest lists inside lists, and each level multiplies the work. Public APIs cap it: GitHub’s GraphQL API allows `first` or `last` of 1 to 100 per list, rejects a query that could return more than 500,000 nodes, and rate-limits by a computed point cost (5,000 points an hour for a user). Private APIs often go further and accept only persisted queries they have seen before.

## Try it

1. Press play at the defaults: 4 posts, no batching. One request from the web app turns into a posts query and then a burst of author queries, one per post. **Database round trips** reads 5.
2. Set **Posts in the feed** to 16. The burst of author queries gets four times longer. **Database round trips** reads 17 and **Author resolver calls** 16.
3. Keep 16 posts and turn on **Batch with DataLoader**. The 16 lookups now go to DataLoader, which sends one query for all of them. **Database round trips** drops to 2 and **Keys per batch** reads 16.

## Sources

- [GraphQL specification: execution](https://spec.graphql.org/October2021/#sec-Execution)
- [graphql/dataloader on GitHub](https://github.com/graphql/dataloader)
- [GitHub Docs: rate limits and node limits for the GraphQL API](https://docs.github.com/en/graphql/overview/rate-limits-and-node-limits-for-the-graphql-api)
- [GraphQL over HTTP (working draft)](https://graphql.github.io/graphql-over-http/draft/): partial responses with data and errors; 294 recommended with application/graphql-response+json
