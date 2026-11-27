## Overview

A photo-sharing service takes the original file from a phone, stores it untouched and answers quickly; everything else happens afterwards. A row per photo in PostgreSQL records the owner, the checksum and where each file lives; background jobs in a queue make the smaller sizes; screens then ask for the size they need, never the original.

## How it works

- **Originals kept as uploaded:** The API writes the original bytes to object storage exactly as they arrived and saves a row for the photo. Nothing is resized while the phone waits, so an upload costs one write. Because the original is never changed, every other size can be thrown away and made again from it.
- **Duplicates caught by checksum:** Phones re-send photos after a reinstall or a lost reply. Each upload carries the file's SHA-1 checksum and a unique index on (owner, checksum) refuses the second copy. The API deletes the duplicate bytes and answers with the id of the photo it already has, so a re-send is harmless.
- **Sizes made in the background:** After the row is saved, the API queues jobs in Redis: read the metadata, then make the sizes. One thumbnail job decodes the original once and writes every size, a 360p WebP for the grid and a 1440p JPEG preview, and a full-size JPEG for HEIC originals that browsers cannot show. With 4 photos and 2 sizes the workers write 4 × 2 = 8 files.
- **Serve the size the screen needs:** A timeline shows dozens of photos at once, so it asks for thumbnails: a 480 × 360 image has 172,800 pixels against 12,192,768 in the original, about 70 times fewer. Opening a photo loads the 1440p preview; only a download fetches the original.

## Try it

1. Press play at the defaults: 4 photos uploaded, 2 sizes per photo. Each upload is stored and answered first, one re-send comes back as a duplicate, then workers write the sizes. **Derivatives made** reads 8.
2. Set **Sizes per photo** to 3 and keep **Photos uploaded** at 4. Workers now write three files per photo. **Derivatives made** reads 12 and **Files stored** reads 16.
3. Set **Photos uploaded** to 10 and **Sizes per photo** to 1. **Derivatives made** reads 10 and **Thumbnail waves** reads 4: one worker running 3 jobs at a time needs 4 rounds for 10 photos.

## Sources

- [Immich: architecture (PostgreSQL, Redis job queues, background workers)](https://docs.immich.app/developer/architecture)
- [Immich: system settings for thumbnails, previews and job concurrency](https://docs.immich.app/administration/system-settings)
- [Immich source: upload, checksum and duplicate handling](https://github.com/immich-app/immich/blob/main/server/src/services/asset-media.service.ts)
