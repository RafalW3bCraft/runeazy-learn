## Overview

Encryption protects data in two places that fail differently. On the wire, TLS 1.3 stops anyone between two parts from reading or changing what they send. At rest, envelope encryption keeps each record encrypted under its own data key, and keeps the key that protects those data keys inside a key management service: here HashiCorp Vault’s Transit engine, whose API OpenBao shares. A database dump, a stolen disk or a leaked backup then holds only ciphertext and wrapped keys.

## How it works

- **TLS 1.3 on every hop:** The browser and Envoy agree keys in one round trip with an ephemeral X25519 exchange, so every session has forward secrecy, and only AEAD ciphers such as TLS_AES_128_GCM_SHA256 remain. Envoy is set to TLSv1_3 minimum, so a client offering only TLS 1.2 is refused with a protocol_version alert, and the hops behind Envoy, to the records API and to PostgreSQL with sslmode=verify-full, are encrypted too.
- **A data key per record:** The records API asks Transit for a data key, gets back a 256-bit plaintext key and the same key wrapped by Vault, encrypts the record locally with AES-256-GCM and stores ciphertext and wrapped key together. GCM adds a 12-byte nonce and a 16-byte tag, so a 33-byte record becomes 61 bytes. With one key per record, 12 records need 12 data keys; sharing one key across 3 records needs a third of the calls to Vault and puts 3 records behind each key.
- **The key encryption key stays in Vault:** The key that wraps data keys never leaves Vault. To read a record, the API sends the wrapped key to Transit’s decrypt endpoint and gets the data key back. Only callers whose Vault policy allows decrypt on that key can do so, and every call can be audited.
- **Rotate by rewrapping:** Rotating the Transit key adds version 4; new data keys are wrapped with it and version 3 still decrypts. A background job sends each old wrapped key to the rewrap endpoint, which returns it wrapped with version 4 without revealing it. 12 data keys mean 12 rewrap calls and not one record re-encrypted. Raising min_decryption_version to 4 afterwards retires version 3.

## Try it

1. Press play at the defaults: 12 records written, one record per data key. Each record goes through TLS to the records API, which gets a data key from Vault and stores ciphertext in PostgreSQL; a TLS 1.2 client is refused at Envoy. **Data keys** reads 12 and **Key version** reads 4.
2. Set **Records per data key** to 4 and keep **Records written** at 12. **Data keys** drops to 3 while **Rows** stays at 12: Vault is called a third as often.
3. Set **Records written** to 24 and **Records per data key** to 1. **Data keys** reads 24, one datakey call per write, and **Readable rows** in the backup stays at 0.

## Sources

- [RFC 8446: The Transport Layer Security (TLS) Protocol Version 1.3](https://www.rfc-editor.org/rfc/rfc8446)
- [Vault: Transit secrets engine](https://developer.hashicorp.com/vault/docs/secrets/transit)
- [Vault API: Transit (datakey, rewrap, rotate, min_decryption_version)](https://developer.hashicorp.com/vault/api-docs/secret/transit)
- [AWS KMS: envelope encryption and data keys](https://docs.aws.amazon.com/kms/latest/developerguide/kms-cryptography.html)
- [NIST SP 800-38D: Galois/Counter Mode](https://csrc.nist.gov/pubs/sp/800/38/d/final)
