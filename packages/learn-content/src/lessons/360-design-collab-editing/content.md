## Overview

Collaborative editing lets several people type into the same document at once, including while offline, and guarantees every copy ends up identical without a lock or a central decision per keystroke. Yjs does it with a CRDT: every character is an item with a unique ID, concurrent inserts are ordered by a rule every replica applies the same way, and replicas catch up by exchanging only what the other lacks. Hocuspocus, a Yjs server, relays updates between editors, shares them across servers through Redis and stores the document.

## How it works

- **Every character has an ID:** Each inserted character is an item with the ID (client, clock): the editor’s random client ID and a counter that goes up by one per character. An insert names the item it was typed after, not an index, so it means the same thing on every replica however the text around it has shifted. Consecutive characters from one client are stored as one item to save memory.
- **Concurrent inserts, one order:** Ann (client 1874) types "ABC" after "Plan:" while Bo (client 3021), offline, types "uv" at the same place. Both items have the same left neighbour, so Yjs orders them by client ID, lower first, and keeps each person’s run together. Every replica ends with "Plan:ABCuv", 10 characters, whatever order the updates arrive in.
- **Catch up by state vector:** A state vector maps each client ID to the next clock a replica expects. When Bo reconnects he sends his (1874: 5, 3021: 2); the server replies with exactly the items he lacks, Ann’s 3, in one message, and Bo sends his 2 the other way. A week offline costs one exchange, not a replay of every keystroke.
- **Relay between servers, store once:** Each Hocuspocus server applies updates to its in-memory document and publishes them on a Redis channel, so editors connected to different servers see each other’s changes. The document is stored 2 seconds after the last change (and at least every 10 seconds while edits continue), by one server at a time under a Redis lock.

## Try it

1. Press play at the defaults: Ann types 3, Bo types 2 offline. Ann’s keystrokes go to server 1 and through Redis to server 2; Bo’s state vector gets one reply with Ann’s items, and his edit travels back to Ann. **Doc length** and **Copy at Bo** both read 10.
2. Set **Bo types offline** to 6. **Doc length** rises to 14 on every copy, but **Items Bo lacked** stays at 3.
3. Set **Bo types offline** to 0. **Doc length** reads 8: only Ann’s letters. **Copy at Ann** reads the same; nothing comes back from Bo.

## Sources

- [Document Updates (Yjs docs)](https://docs.yjs.dev/api/document-updates): encodeStateVector describes what a client has; encodeStateAsUpdate with a target state vector writes only the missing differences; updates are commutative, associative and idempotent
- [INTERNALS.md (Yjs, GitHub main)](https://github.com/yjs/yjs/blob/main/INTERNALS.md): every insert gets an ID (clientID, clock); random client ID; the clock counts up by one per inserted character; runs from one client are stored as one Item; the algorithm is from the YATA paper with improvements
- [Item.js (Yjs, GitHub main)](https://github.com/yjs/yjs/blob/main/src/structs/Item.js): origin and rightOrigin are the items originally left and right; in integrate, among conflicting items with the same origin the lower client ID goes left
- [StructStore.js (Yjs, GitHub main)](https://github.com/yjs/yjs/blob/main/src/utils/StructStore.js): the state vector maps each client to the next expected clock
- [Yjs README (GitHub)](https://github.com/yjs/yjs): a CRDT implementation, MIT licensed, with bindings for ProseMirror, Tiptap, CodeMirror, Monaco and others; implements a modified YATA algorithm
- [PROTOCOL.md (y-protocols, GitHub)](https://github.com/yjs/y-protocols/blob/master/PROTOCOL.md): SyncStep1 carries the local state vector, SyncStep2 the updates the peer is missing, later changes go as Update messages
- [Hocuspocus (Tiptap docs)](https://tiptap.dev/docs/hocuspocus/introduction): open-source WebSocket backend built on Yjs; scales with Redis
- [Configure Hocuspocus Server (Tiptap docs)](https://tiptap.dev/docs/hocuspocus/server/configuration): debounce 2000 ms and maxDebounce 10000 ms for onStoreDocument
- [Redis (Hocuspocus extension docs)](https://tiptap.dev/docs/hocuspocus/server/extensions/redis) and [Redis.ts (Hocuspocus, GitHub main)](https://github.com/ueberdosis/hocuspocus/blob/main/packages/extension-redis/src/Redis.ts): updates propagated to all other instances through Redis pub/sub; Redlock lock before storing; default key prefix "hocuspocus"
- [Database (Hocuspocus extension docs)](https://tiptap.dev/docs/hocuspocus/server/extensions/database) and [Database.ts (Hocuspocus, GitHub main)](https://github.com/ueberdosis/hocuspocus/blob/main/packages/extension-database/src/Database.ts): fetch returns a Yjs Uint8Array; store receives Y.encodeStateAsUpdate of the document
- [Near Real-Time Peer-to-Peer Shared Editing on Extensible Data Types (Nicolaescu, Jahns, Derntl, Klamma; GROUP '16, November 13, 2016)](https://doi.org/10.1145/2957276.2957310): the YATA paper (bibliographic record checked via Crossref; full text not opened)
