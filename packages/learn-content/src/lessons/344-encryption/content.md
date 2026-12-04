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

- [RFC 8446: The Transport Layer Security (TLS) Protocol Version 1.3 (August 2018)](https://www.rfc-editor.org/rfc/rfc8446): only AEAD algorithms remain; static RSA and Diffie-Hellman removed so key exchange gives forward secrecy; handshake messages after ServerHello encrypted; TLS_AES_128_GCM_SHA256 mandatory, X25519 recommended; a server that only supports newer versions aborts with a protocol_version alert
- [common.proto, TLS transport socket (Envoy, main)](https://raw.githubusercontent.com/envoyproxy/envoy/main/api/envoy/extensions/transport_sockets/tls/v3/common.proto): tls_params.tls_minimum_protocol_version, TLSv1_3, tls_certificates with certificate_chain and private_key
- [Transit secrets engine | Vault](https://developer.hashicorp.com/vault/docs/secrets/transit): Vault doesn't store the data; data key generation; key versions and min_decryption_version; aes256-gcm96 default; vault:v1: prefix; rewrap does not reveal plaintext; rotate before about 2^32 AES-GCM encryptions per NIST SP 800-38D
- [Transit - Secrets Engines - HTTP API | Vault](https://developer.hashicorp.com/vault/api-docs/secret/transit): datakey plaintext and wrapped types, 256 bits by default; rotate; rewrap; config with min_decryption_version and auto_rotate_period; exportable; trim with min_available_version
- [path_datakey.go](https://raw.githubusercontent.com/hashicorp/vault/main/builtin/logical/transit/path_datakey.go), [path_rewrap.go](https://raw.githubusercontent.com/hashicorp/vault/main/builtin/logical/transit/path_rewrap.go) and [policy.go](https://raw.githubusercontent.com/hashicorp/vault/main/sdk/helper/keysutil/policy.go) (HashiCorp Vault, main): key_version in responses; "ciphertext or signature version is disallowed by policy (too old)"
- [Transit secrets engine (API) | OpenBao](https://openbao.org/docs/api/secret/transit/): the same /transit/datakey, /transit/rewrap, rotate and config endpoints
- [Rotate AWS KMS keys](https://docs.aws.amazon.com/kms/latest/developerguide/rotate-keys.html): automatic rotation creates new key material, keeps old material for decryption, does not re-encrypt data; default rotation period 365 days, configurable
- [AWS KMS cryptography essentials](https://docs.aws.amazon.com/kms/latest/developerguide/kms-cryptography.html): envelope encryption with data keys; GenerateDataKey
- [Data key caching (AWS Encryption SDK)](https://docs.aws.amazon.com/encryption-sdk/latest/developer-guide/data-key-caching.html): reusing cached data keys to cut KMS calls, with security thresholds
- [NIST SP 800-38D, Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC (November 2007)](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf): section 8.3, at most 2^32 invocations per key with random IVs
- [gcm.go (Go standard library)](https://raw.githubusercontent.com/golang/go/master/src/crypto/cipher/gcm.go): standard 12-byte nonce and 16-byte tag
- [PostgreSQL: Documentation: 19: 32.19. SSL Support](https://www.postgresql.org/docs/current/libpq-ssl.html): sslmode=verify-full checks the certificate chain and the host name
- [pgBackRest - Debian & Ubuntu User Guide](https://pgbackrest.org/user-guide.html): --type=incr backup, "backup command end: completed successfully", S3-compatible repositories
