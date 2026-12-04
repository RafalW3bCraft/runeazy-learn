## Overview

GDPR gives people the right to have their personal data erased (Article 17), and the controller must respond to a request without undue delay and within one month (Article 12(3)). The hard part is not the DELETE statement: it is finding every copy, including replicas, event logs and backups that cannot be edited, and being able to show afterwards that each one was dealt with. This topic follows one erasure request through a privacy service, a Kafka fan-out, PostgreSQL and per-user keys in Vault, the technique called crypto-shredding.

## How it works

- **Know where every copy lives:** Article 30 already requires a record of processing; engineering turns it into a list of stores holding each kind of personal data. For user 48213: the customers row, 14 orders, two read replicas, 3 profile events in Kafka and one copy in each of 30 daily backups. A store missing from the list is a store that never deletes.
- **Erase by fan-out, prove it in the audit log:** The privacy service publishes user.erased to a Kafka topic, and a consumer beside every store deletes or anonymises its rows and confirms. Orders are kept for tax law, an Article 17(3)(b) exemption, with name and address removed. Each step is appended to an audit log that holds the request ID and a pseudonymous user ID, never the erased data itself, which helps show compliance, as Articles 5(2) and 24(1) expect.
- **Crypto-shred what you cannot edit:** Backups and Kafka segments are immutable. If everything about a user is encrypted with that user’s own key, deleting the key in Vault turns every remaining copy into unreadable ciphertext at once. With 30 daily backups and no per-user key, 30 copies stay readable until the last one expires; with the key shredded, none do. The UK ICO asks only that backup data awaiting overwrite be put beyond use; shredding goes further.
- **Collect less, keep it for less:** Data minimisation (Article 5(1)(c)) and storage limitation (Article 5(1)(e)) shrink the problem before any request arrives. Fields that are never stored need no erasure, and a backup kept 7 days instead of 30 holds a deleted user for at most 7 days.

## Try it

1. Press play at the defaults: 30 daily backups kept, per-user key on. The request reaches the privacy service, user.erased fans out through Kafka, PostgreSQL deletes and confirms, the user’s key is deleted and a restore test gets only ciphertext. **Readable backups** reads 0 and **Rows erased** reads 15.
2. Set **Per-user key** to Off and keep **Daily backups kept** at 30. **Readable backups** jumps to 30: the restore test finds the user’s rows readable. **Rows erased** is still 15.
3. Set **Daily backups kept** to 7 and keep **Per-user key** Off. **Readable backups** falls to 7, and the oldest copy expires within a week.

## Sources

- [Regulation (EU) 2016/679 of the European Parliament and of the Council of 27 April 2016 (General Data Protection Regulation), EUR-Lex](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679): Article 5(1)(c) data minimisation, 5(1)(e) storage limitation, 5(2) accountability; Article 12(3) information on action taken within one month of receipt, extendable by two further months with the person told within the first month; Article 17(1) erasure without undue delay and its grounds, 17(3)(b) legal-obligation exemption; Article 24(1) measures to ensure and demonstrate compliance; Article 30 records of processing activities; Recital 26 pseudonymised data is still personal data
- [Right to erasure (ICO, UK GDPR guidance, no date shown)](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/individual-rights/right-to-erasure/): respond without undue delay and within one month; erasure covers backups too; backup data that cannot be overwritten at once must be put beyond use and not used for any other purpose
- [Transit - Secrets Engines - HTTP API | Vault](https://developer.hashicorp.com/vault/api-docs/secret/transit): deleting a key makes data encrypted with it undecryptable and requires deletion_allowed in the key's config
- [path_decrypt.go (HashiCorp Vault, main)](https://raw.githubusercontent.com/hashicorp/vault/main/builtin/logical/transit/path_decrypt.go): "encryption key not found" when the key is gone
- [delete.go, Vault CLI (HashiCorp Vault, main)](https://raw.githubusercontent.com/hashicorp/vault/main/command/client/delete.go): "Success! Data deleted (if it existed)" output
- [LogConfig.java (Apache Kafka, trunk)](https://raw.githubusercontent.com/apache/kafka/trunk/storage/src/main/java/org/apache/kafka/storage/internals/log/LogConfig.java): default retention 7 days (log.retention.hours 168)
