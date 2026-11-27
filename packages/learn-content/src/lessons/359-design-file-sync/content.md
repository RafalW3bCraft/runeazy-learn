## Overview

File sync keeps one folder the same on every device while sending as few bytes as possible and never losing an edit. Dropbox has described its design publicly: files are split into 4 MiB blocks named by their SHA-256 hash, a metadata server records each file as a list of block hashes, a separate block server stores the blocks, and a file journal orders every change so other devices can catch up.

## How it works

- **Fixed blocks named by hash:** The client splits each file into 4 MiB blocks (4,194,304 bytes; the last one may be shorter) and hashes each with SHA-256. A file is its ordered list of hashes, its blocklist. Identical bytes always get the same name, so a block is stored once however many files or versions contain it.
- **Only changed blocks travel:** The client commits the new blocklist; the metadata server checks which hashes it already has and answers with the ones it needs. Edit 3 blocks of a 12-block file (48 MiB) and 3 blocks, 12 MiB, are uploaded; the other 9 are reused.
- **Commit after the blocks:** The client uploads the needed blocks to the block server, then commits again. Only when every block is stored does the metadata server write the new revision to the journal, so no device ever sees a version whose bytes are missing.
- **Pull the change, keep both on conflict:** Other devices hold a long poll open and are told the folder changed. They list the journal rows since their cursor and download only the blocks they lack. If two devices changed the same file from the same parent revision, the second commit does not overwrite the first: it is kept as a conflicted copy next to it.

## Try it

1. Press play at the defaults: 12 blocks in the file, 3 blocks edited. The laptop commits the blocklist and is told what is needed; only those blocks go to the block store, and the phone pulls the same ones. **Blocks uploaded** reads 3 and **Blocks reused** reads 9.
2. Set **Blocks edited** to 12, as when one byte is inserted at the start, and keep **Blocks in file** at 12. **Blocks uploaded** rises to 12 and **MiB uploaded** to 48: the whole file travels again.
3. Set **Blocks edited** to 0. **Blocks uploaded** reads 0 and **Blocks reused** reads 12: the commit succeeds at once with nothing to send.

## Sources

- [Dropbox Tech Blog: Streaming File Synchronization (2014)](https://dropbox.tech/infrastructure/streaming-file-synchronization)
- [Dropbox API: content hash](https://www.dropbox.com/developers/reference/content-hash)
- [Dropbox Tech Blog: Rewriting the heart of our sync engine (2020)](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine)
