## Overview

A web crawler keeps a database of every URL it knows and works in rounds: pick the most valuable URLs that are due, fetch them without overloading any site, then record what came back and the new links found. The hard parts are not the downloads but the choices: which pages now, how many from one site, and how fast to ask.

## How it works

- **Generate, fetch, update:** Apache Nutch, an open-source crawler, runs each round as separate jobs. Generate reads the crawl database and writes a fetch list; fetch downloads it into a segment and parse extracts text and links; updatedb marks those pages fetched, schedules their next visit (30 days by default) and adds new outlinks as unfetched. URLs not chosen are not lost: they wait in the database.
- **Robots.txt first:** Before any page on a host, the crawler fetches /robots.txt and checks every URL against its rules (RFC 9309). The longest matching rule wins, so `Allow: /cart/help` beats `Disallow: /cart`. A 4xx for robots.txt means no rules; a 5xx means assume everything is disallowed. A cached copy should not be used for more than 24 hours.
- **A cap per host:** The generator takes URLs in score order but skips any whose host already has `generate.max.count` URLs in the list, and stops at `topN`. With 12 URLs spread over 3 hosts, a list of 9 and a cap of 2 per host gives 6 pages; the other 6 wait. Without the cap one huge site would fill every list.
- **One queue per host:** The fetcher puts each host in its own queue, lets one thread at a time use it and waits `fetcher.server.delay` (5 seconds by default) between requests to the same host. Hosts are fetched in parallel, so a round takes about as long as its busiest host: 2 pages from one host take 5 seconds of waiting.

## Try it

1. Press play at the defaults: fetch list size 9, 2 pages per host. Each site gets a robots.txt request, then 2 page requests; some URLs go back to the database as left for later. **Pages fetched** reads 6.
2. Set **Pages per host** to 4 and keep **Fetch list size** at 9. **Pages fetched** rises to 9, three per site, and **Politeness wait** reads 10 seconds.
3. Set **Fetch list size** to 12 and **Pages per host** to 4. Nothing is left for later: **Pages fetched** reads 12 and **Politeness wait** reads 15 seconds.

## Sources

- [nutch-default.xml (Apache Nutch, master branch)](https://raw.githubusercontent.com/apache/nutch/master/conf/nutch-default.xml): db.fetch.interval.default 2592000 s (30 days), db.fetch.retry.max 3, generate.max.count -1 (unlimited) counted by generate.count.mode host, fetcher.server.delay 5.0 s, fetcher.threads.fetch 10, fetcher.threads.per.queue 1, fetcher.queue.mode byHost, fetcher.max.crawl.delay 30 s (longer Crawl-Delay means skip), fetcher.parse false, http.agent.name must not be empty
- [Generator.java (Apache Nutch, master branch)](https://raw.githubusercontent.com/apache/nutch/master/src/java/org/apache/nutch/crawl/Generator.java): the generator is a Hadoop MapReduce job that sorts by score descending, skips URLs of a host over maxCount and stops at topN
- [FetcherThread.java (Apache Nutch, master branch)](https://raw.githubusercontent.com/apache/nutch/master/src/java/org/apache/nutch/fetcher/FetcherThread.java): the "fetching ... (queue crawl delay=...ms)" log line; pages whose Crawl-Delay exceeds the maximum are skipped as robots-denied
- [NutchTutorial (Apache Nutch wiki)](https://cwiki.apache.org/confluence/display/NUTCH/NutchTutorial): inject seeds, then generate (fetch list in a new segment, -topN), fetch, parse and updatedb each round; Nutch 1.x relies on Hadoop data structures
- [Apache Nutch](https://nutch.apache.org/): an extensible, scalable web crawler from the Apache Software Foundation built on Apache Hadoop data structures
- [RFC 9309: Robots Exclusion Protocol (September 2022)](https://www.rfc-editor.org/rfc/rfc9309): most specific (longest) match wins and allow SHOULD win a tie; user-agent group or the * group; 4xx means the crawler MAY access anything; 5xx means assume complete disallow; cached copy SHOULD NOT be used for more than 24 hours unless unreachable
