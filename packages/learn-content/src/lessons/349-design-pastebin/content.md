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

- [PrivateBin, an open-source zero-knowledge pastebin](https://github.com/PrivateBin/PrivateBin)
- [PrivateBin sample configuration: expiry, size limit and purge](https://github.com/PrivateBin/PrivateBin/blob/master/cfg/conf.sample.php)
- [Redis: SET with EX, a key that expires](https://redis.io/docs/latest/commands/set/)
