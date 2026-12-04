## Overview

A pastebin stores a piece of text under a short random id and serves it to anyone with the link until it expires. Writes are rare and small; reads are many. The design keeps a small row per paste in a database, the text in object storage, recent pastes in a cache, and treats expiry as a check on every read rather than a deletion that must happen on time.

## How it works

- **Short random ids:** Each paste gets 8 random characters from the 62 letters and digits, about 218 trillion possible ids. Random ids cannot be guessed by counting, which matters for unlisted pastes. The id is the table's primary key, so in the rare case two pastes draw the same id the second insert is refused and the API draws again.
- **Rows and bodies apart:** The database row is small and fixed: id, owner, visibility, created_at, expires_at and the key of the body. The text goes to S3-compatible object storage, written before the row, so a row never points at a missing body. The API enforces a size limit before storing anything.
- **Reads from the cache:** Reads far outnumber writes, so the API asks a Redis cache first. On a miss it reads the row and the body, then caches the text with a TTL equal to the time the paste has left, capped at an hour. A cache entry therefore can never outlive its paste.
- **Expiry on every read:** A paste is gone the moment `expires_at` passes: the API answers 404 even if the row still exists. A sweeper deletes expired rows and bodies in batches later, which only frees space. With steady writes, the number of live pastes is the write rate times the expiry: one paste a minute with a 5-minute expiry keeps 5 alive.

## Try it

1. Press play at the defaults: 7 pastes opened, expiry 5 minutes. Most reads come back as paste text from the cache; the two oldest come back as 404. **Pastes expired** reads 2 and the sweeper deletes 2 rows.
2. Set **Expiry minutes** to 2 and keep **Pastes opened** at 7. Most reads now end in 404 and the sweeper is busy. **Pastes served** drops to 2 and **Pastes expired** reads 5.
3. Set **Pastes opened** to 12 and **Expiry minutes** to 5. **Pastes served** stays at 5 and **Pastes expired** climbs to 7.

## Sources

- [PrivateBin README (GitHub)](https://github.com/PrivateBin/PrivateBin): open-source pastebin where the server has zero knowledge of stored data; 256-bit AES in Galois/Counter mode in the browser; key in the URL fragment after #; expiry including "forever" and burn after reading
- [PrivateBin cfg/conf.sample.php (GitHub)](https://github.com/PrivateBin/PrivateBin/blob/master/cfg/conf.sample.php): sizelimit 10485760 bytes; expiry options 5min to never, default 1week; traffic limit 10 s per IP; purge at most every 300 s, checked on creation, batchsize 10, raise it for a large site; Filesystem model by default, Database (MySQL, SQLite, PostgreSQL), GoogleCloudStorage and S3Storage
- [RFC 3986: Uniform Resource Identifier (URI): Generic Syntax (January 2005)](https://www.rfc-editor.org/rfc/rfc3986#section-3.5): the fragment is separated before a dereference and handled solely by the user agent
- [SET (Redis docs)](https://redis.io/docs/latest/commands/set/): EX sets the expire time in seconds
- [Appendix A. PostgreSQL Error Codes (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/errcodes-appendix.html): 23505 is unique_violation
