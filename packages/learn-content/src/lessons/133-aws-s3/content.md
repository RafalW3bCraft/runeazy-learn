## Overview

Amazon S3 stores objects in buckets under keys, and serves them at high request rates by partitioning the key space as traffic grows. That scaling follows prefixes, the leading characters of keys, and it is gradual: requests that arrive faster than S3 has scaled for get 503 Slow Down. Here an event pipeline writes or reads objects in one bucket at the first minute of a new day. You choose the key scheme, the request rate and whether the requests are writes or reads.

## How it works

- **A prefix is just leading characters:** a prefix is any string at the start of a key. S3 does not treat the slash as special, so folder-like names such as events/2026-12-05/ do not spread requests by themselves.
- **Each partitioned prefix has a rate:** S3 supports at least 3,500 PUT, COPY, POST or DELETE requests, or 11,000 GET or HEAD requests, per second per partitioned prefix, and scales to higher rates as traffic grows.
- **A new prefix starts cold:** with date-first keys every write of a day lands on a prefix that had no traffic the day before. S3 has not scaled for it, so at 8,000 writes a second this model accepts 3,500 and 4,500 a second get 503 Slow Down until S3 scales.
- **Slow Down means back off:** 503 Slow Down is temporary. The AWS SDKs retry it with exponential backoff, 3 attempts per request by default; without an SDK you must add the retries yourself.
- **Hash-first keys spread the load:** putting a character from a hash of the key first spreads keys over 16 prefixes, 0 to 9 and a to f, that carry traffic every day, so S3 scales for them once. 8,000 writes become 500 a second on each.
- **Reads get more headroom than writes:** a partitioned prefix supports 11,000 reads a second, over three times its write rate, so the same 8,000 a second as reads fits even on a cold prefix in this model.

## Try it

1. Press play at the defaults: date-first keys, 8,000 PUT a second. **Slow Down per second** reads 4500 and **Error rate** 56%.
2. Set **Request type** to GET. **Slow Down per second** reads 0.
3. Set **Request type** back to PUT and **Key scheme** to Hash first. **Per prefix** reads 500/s and **Slow Down per second** 0.
4. Set **Requests** to 20,000. **Per prefix** reads 1250/s, still well under 3,500.

## Sources

- [Best practices design patterns: optimizing Amazon S3 performance (Amazon S3 docs)](https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance.html): at least 3,500 PUT/COPY/POST/DELETE or 11,000 GET/HEAD requests per second per partitioned prefix; scaling is gradual and may return 503 Slow Down; a prefix that received little or no traffic is not yet scaled; the slash is not special
- [Performance design patterns for Amazon S3 (Amazon S3 docs)](https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance-design-patterns.html): add a character from a hash of the key name to spread keys over 16 stable prefixes; implement exponential backoff for 503 errors, built into the AWS SDKs with 3 attempts by default; watch 5xx metrics; ramp up gradually
- [Organizing objects using prefixes (Amazon S3 docs)](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-prefixes.html): a prefix is a string at the beginning of the key; prefixes are not directories
- [Performance guidelines for Amazon S3 (Amazon S3 docs)](https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance-guidelines.html): measure performance, scale horizontally, and use retries for latency-sensitive applications
- [What is Amazon S3? (Amazon S3 docs)](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html): buckets, objects and keys; strong read-after-write consistency for PUT and DELETE
