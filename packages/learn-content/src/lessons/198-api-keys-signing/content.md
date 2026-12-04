## Overview

A public API has to answer four questions about every request: who sent it, whether it arrived unchanged, whether it is fresh rather than a recording, and whether the sender may do this. An API key on its own answers only the first, and only until someone copies it. Signing each request with the key’s secret answers the next two. Here a partner places orders through an API gateway that verifies HTTP Message Signatures (RFC 9421) with `hmac-sha256`, keeps keys in PostgreSQL and nonces in Redis.

## How it works

- **An API key is an id and a secret:** the key id (`ak_7Q`) travels with every request; the secret never does. The server needs the raw secret to recompute an HMAC, so it stores it encrypted rather than hashed, next to the key’s status and scopes. Revoking is one `UPDATE` of the status, and every later request with that id gets 401 before any other check.
- **Sign the request, not just the key:** `Signature-Input` names the covered components (`@method`, `@authority`, `@path`, `content-digest`, `content-type`) and parameters (`created`, `keyid`, `nonce`, `alg`). Both sides build the same signature base from them, one `"name": value` line each, and the gateway recomputes HMAC-SHA256 over the request it actually received. Changing the method, path or body (through `Content-Digest`) changes the HMAC, and the request gets 401.
- **Freshness: created and nonce:** a valid signature on a captured request stays valid, so the gateway also checks that `created` is at most 300 seconds old and not in the future, and records the nonce with `SET nonce:<keyid>:<nonce> 1 NX EX 300` in Redis. A replay inside the window finds its nonce and gets 401; a replay after it fails the `created` check, which is why nonces only need keeping for 300 seconds. RFC 9421 leaves the window and nonce policy to the application.
- **Authentication is not authorisation:** a valid signature proves the caller holds `ak_7Q`’s secret. Whether that key may create orders is a separate check against its scopes: a read-only key gets 403 with the missing scope, not 401, and retrying with the same key will not help.

## Try it

1. Press play at the defaults: an active key, a matching signature, a request 120 s old and a new nonce. The gateway looks up the key, verifies the HMAC, records the nonce and forwards to the orders service. **Accepted requests** reads 1 and **Response** 201.
2. Turn on **Nonce seen before**. Key and signature pass, but SET NX in Redis returns nil and the gateway answers 401. **Accepted requests** reads 0 and **Replays blocked** 1.
3. Turn off **Nonce seen before** and set **Request age** to 420 s. The request is refused at the gateway with 401 before the nonce cache is asked. **Accepted requests** reads 0.
4. Set **Request age** to 120 s and turn off **Key may write orders**. Every authentication check passes, then the scope check fails: **Response** reads 403 and **Accepted requests** 0.

## Sources

- [RFC 9421: HTTP Message Signatures (February 2024)](https://www.rfc-editor.org/rfc/rfc9421.html): Signature-Input and Signature fields; derived components such as `@method`, `@authority`, `@path`; parameters `created`, `expires`, `nonce`, `alg`, `keyid`, `tag`; one `"name": value` line per component ending with `@signature-params`; algorithms including `hmac-sha256`, `ed25519`, `ecdsa-p256-sha256`; maximum age and nonce uniqueness are application requirements (3.2.1); verifiers must also check Content-Digest (7.2.8)
- [RFC 9530: Digest Fields (February 2024)](https://www.rfc-editor.org/rfc/rfc9530.html): Content-Digest is a hash of the message content, `sha-256` and `sha-512` active
- [SET (Redis documentation)](https://redis.io/docs/latest/commands/set/): NX sets only if the key does not exist, EX sets an expiry in seconds, a nil reply when NX stops the write
- [RFC 9110: HTTP Semantics (June 2022)](https://www.rfc-editor.org/rfc/rfc9110.txt): 401 for missing or invalid credentials, 403 when credentials are insufficient and the client should not repeat the request with the same credentials
- [hmac package (Go standard library)](https://pkg.go.dev/crypto/hmac): `Equal` compares MACs without leaking timing information
