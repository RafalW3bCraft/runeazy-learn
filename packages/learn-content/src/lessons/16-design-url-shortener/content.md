## Overview

A **URL shortener** turns a long web address into a short one. `https://sho.example/2blNow` stands for `https://shop.example.com/products/42?utm_campaign=winter`. When someone opens the short link, the service answers with a **redirect**: a response that tells the browser to go to the long address instead.

It is a small system, and it uses most of the common building blocks: a load balancer, app servers, a cache, a database and a queue. That makes it a good whole design to start with.

The skill to take away is the order of the work, more than the answer. Say what the system must do, put rough numbers on it, choose the API, the data and the parts, and then ask what happens when each part fails.

## How it works

- **Requirements:** start with what it must do: make a short link for a long URL, and redirect everyone who opens it, fast, without ever losing a link. Say also what it need not do yet: accounts, custom names, expiry dates. A public shortener must also resist abuse: rate-limit link creation and check new URLs against phishing and malware lists.
- **Rough numbers:** assume 1 million new links and 100 million clicks a day: about 12 writes and 1,160 reads a second, 100 reads for every write. At 500 bytes a link, a year of links is about 180 GB.
- **API and data:** two calls: `POST /api/links` creates a link and answers `201 Created`, and `GET /2blNow` follows it. One table, `links`, with three columns: `code`, `long_url` and `created_at`.
- **Short code:** give each link the next number from a counter and write it in base 62 (`0-9`, `a-z`, `A-Z`): six characters allow 62^6, about 56.8 billion links, and seven allow about 3.5 trillion. With many app servers, each can reserve a block of numbers at a time, and a reversible scramble of the number hides the order. A random code, or part of a hash of the URL, is harder to guess, but two links can get the same one, so the database needs a unique constraint and the app must try again on a clash.
- **Redirect:** the answer to a click is a status code and a `Location` header that holds the long URL. A `302 Found` comes back to you on every click, so you can count clicks and change the link later, while a browser may remember a `301 Moved Permanently` and skip you next time.
- **Read path:** reads outnumber writes, so the click gets the help: a cache in front of the database, and several identical app servers behind a load balancer. Counting clicks is handed to a queue, so it never slows the redirect (see Message Queues). Cache unknown codes too, briefly, or a scan of random codes reaches the database on every guess.
- **What fails:** go through the parts one by one: with an app server down the load balancer uses the others, and with the cache down every click reads the database, slower but correct, as long as the database can carry the full read load. With the database down, links in the cache still redirect while new and rarely clicked links fail, which is why the database gets a replica (see Replication).

## Real world

Link shorteners are everywhere. Bitly and TinyURL are public services. X wraps every link in a post with its own shortener, t.co, and YouTube shares videos as youtu.be links. Companies run their own for newsletters, text messages and printed QR codes.

The same shape, a small key that looks up a longer value on a path that is almost all reads, appears in many other systems: paste sites, invitation links, image hosts. The steps you used here work for those too: requirements, numbers, API, data, the hot path, and then what fails.

## Try it

1. Press play and watch. Yellow **Click on a short link** packets go from the **BROWSER** through the **LOAD BALANCER** to the two app servers in turn. As the cache fills up, most come back green from **CACHE (REDIS)** and **Cache hit rate** climbs to about 80%. The others are orange: they read the **DATABASE**, and a blue **Fill cache** packet follows. Now and then a pink **New link** is written.
2. Turn off **Cache enabled**. Every click is now orange. **Database reads / s** rises to 5, one for every click, and **Answer time** goes from about 25 ms to about 120 ms. Nothing fails: the design works without its cache, only slower. Now drag **Clicks per second** to 12. The database manages about 8 reads a second, so **Answer time** climbs towards 2,000 ms and **Failed / s** starts counting. Then turn **Cache enabled** back on and drag **Clicks per second** back to 5.
3. Drag **Clicks on popular links** down to 20%. Clicks are now spread thin over hundreds of links, and the cache has room for only 40. **Cache hit rate** settles at about 20% and **Database reads / s** at about 4. A cache pays off because clicks are lopsided: drag the slider up to 95% and nearly every click comes back green. Then drag it back to 80%.
4. Click **APP SERVER 1** and press **Simulate failure**. The load balancer sends everything to **APP SERVER 2**. **Redirects / s** stays at about 5 and **Failed / s** at 0, and **Cache hit rate** is about 80%, because app servers keep no data: the links are in the cache and the database. Press **Bring back online**.
5. Click **DATABASE** and press **Simulate failure**. Links that are in the cache still come back green, so **Redirects / s** stays above 3. Cache misses and every pink **New link** flash red at the database, and **Failed / s** wobbles around 1. The cache hides a database failure for popular links only. Press **Bring back online**.

## Sources

- [Bitly for Small Businesses and Marketers (bitly.com/pages/about)](https://bitly.com/pages/about): over 3 million customers, over 2 billion links and QR codes created and over 100 billion clicks and scans a year, 99.99% uptime (figures read from the page's counter values)
- [Bitly URL shortener (product page FAQ)](https://bitly.com/pages/products/url-shortener/): Bitly issues a 301 redirect and does not reuse or modify shortened links
- [Bitly API reference (Bitly API 4.0.0)](https://dev.bitly.com/api-reference/): POST /v4/shorten on api-ssl.bitly.com, long_url required, default domain bit.ly, 200/201 responses and fields, Bitlink = domain and hash, clicks/summary with total_clicks and units minute to month
- [RFC 9110: HTTP Semantics (June 2022)](https://www.rfc-editor.org/rfc/rfc9110.html): 301 is heuristically cacheable, 302 tells the client to keep using the original URI, 307 and 308 keep the method
- [RabbitMQ: Consumer Acknowledgements and Publisher Confirms](https://www.rabbitmq.com/docs/confirms): unacked deliveries are requeued on channel close, to their original position if possible, flagged as redeliveries; prefetch caps unacked deliveries
- [postgres/src/backend/commands/sequence.c](https://github.com/postgres/postgres/blob/master/src/backend/commands/sequence.c): SEQ_LOG_VALS is 32; a crash can skip that many values
- [PostgreSQL 19: 9.18. Sequence Manipulation Functions](https://www.postgresql.org/docs/current/functions-sequence.html): values from nextval are not reclaimed when a transaction aborts, so sequences have gaps
