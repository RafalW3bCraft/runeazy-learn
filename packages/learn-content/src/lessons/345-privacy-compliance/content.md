## Overview

GDPR gives people the right to have their personal data erased (Article 17), and the controller must act on a request without undue delay and within one month (Article 12(3)). The hard part is not the DELETE statement: it is finding every copy, including replicas, event logs and backups that cannot be edited, and being able to show afterwards that each one was dealt with. This topic follows one erasure request through a privacy service, a Kafka fan-out, PostgreSQL and per-user keys in Vault, the technique called crypto-shredding.

## How it works

- **Know where every copy lives:** Article 30 already requires a record of processing; engineering turns it into a list of stores holding each kind of personal data. For user 48213: the customers row, 14 orders, two read replicas, 3 profile events in Kafka and one copy in each of 30 daily backups. A store missing from the list is a store that never deletes.
- **Erase by fan-out, prove it in the audit log:** The privacy service publishes user.erased to a Kafka topic, and a consumer beside every store deletes or anonymises its rows and confirms. Orders are kept for tax law, an Article 17(3)(b) exemption, with name and address removed. Each step is appended to an audit log that holds the request ID and a pseudonymous user ID, never the erased data itself, which is what Article 5(2) accountability needs.
- **Crypto-shred what you cannot edit:** Backups and Kafka segments are immutable. If everything about a user is encrypted with that user’s own key, deleting the key in Vault turns every remaining copy into unreadable ciphertext at once. With 30 daily backups and no per-user key, 30 copies stay readable until the last one expires; with the key shredded, none do. The ICO’s guidance calls this putting backup data beyond use.
- **Collect less, keep it for less:** Data minimisation (Article 5(1)(c)) and storage limitation (Article 5(1)(e)) shrink the problem before any request arrives. Fields that are never stored need no erasure, and a backup kept 7 days instead of 30 holds a deleted user for at most 7 days.

## Try it

1. Press play at the defaults: 30 daily backups kept, per-user key on. The request reaches the privacy service, user.erased fans out through Kafka, PostgreSQL deletes and confirms, the user’s key is deleted and a restore test gets only ciphertext. **Readable backups** reads 0 and **Rows erased** reads 15.
2. Set **Per-user key** to Off and keep **Daily backups kept** at 30. **Readable backups** jumps to 30: the restore test finds the user’s rows readable. **Rows erased** is still 15.
3. Set **Daily backups kept** to 7 and keep **Per-user key** Off. **Readable backups** falls to 7, and the oldest copy expires within a week.

## Sources

- [Regulation (EU) 2016/679 (GDPR): Articles 5, 12, 17 and 30](https://eur-lex.europa.eu/eli/reg/2016/679/oj)
- [ICO: Right to erasure (including backups)](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/individual-rights/right-to-erasure/)
- [Vault API: Transit (delete key, deletion_allowed)](https://developer.hashicorp.com/vault/api-docs/secret/transit)
- [Apache Kafka: broker configuration (log.retention.hours)](https://kafka.apache.org/documentation/#brokerconfigs_log.retention.hours)
