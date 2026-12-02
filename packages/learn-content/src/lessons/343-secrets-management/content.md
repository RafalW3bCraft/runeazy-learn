## Overview

This lesson starts from a common setup: one database password, kept in a Kubernetes Secret, read by every orders pod and unchanged for years. Nothing forces that shape: a Secret belongs to one namespace, access to it can be narrowed with RBAC, and it can be rotated. But while many pods share one long-lived password, a leak exposes all of them and fixing it means changing it for every pod at once. HashiCorp Vault's database secrets engine works the other way round: each pod proves its identity to Vault, and Vault creates a PostgreSQL login just for that pod, valid for an hour at a time. Here 6 orders pods each hold their own login. When one pod's credentials leak, you revoke that one lease and Vault drops that one role: 1 pod is locked out and gets new credentials. With the shared password, rotating it locks out all 6 until each picks up the new value.

## How it works

- **Fetch secrets at run time, by identity:** A Vault Agent sidecar in each pod logs in with the pod's Kubernetes service account token. Vault's kubernetes auth method checks the token with a TokenReview against the Kubernetes API and maps the shop/orders service account to the orders policy, which may only read database/creds/orders. No password is baked into the image, the manifest or the Git repository, and every read is in Vault's audit log.
- **Dynamic credentials, one per pod:** When the agent reads database/creds/orders, Vault connects to PostgreSQL with its own admin role and runs the role's creation statements: CREATE ROLE with a generated name such as v-kubernetes-orders-..., a random password, VALID UNTIL the lease's expiry, and membership of orders_rw. The agent writes the username and password to a file for the app. 6 pods means 6 logins, so pg_stat_activity shows which pod ran a query.
- **Leases expire unless renewed:** Every credential is a lease, default_ttl 1h and max_ttl 24h here. The agent renews it before it expires; at max_ttl it cannot be renewed, so the agent fetches new credentials and the app must reconnect with them. An expired or revoked lease runs the revocation statements, which drop the role. A crashed pod's login therefore disappears within the hour without anyone cleaning up. Expiry and revocation stop new logins: the next connection fails with 28P01. A connection opened earlier was authenticated when it opened, and PostgreSQL's `VALID UNTIL` is a password expiry only, so to cut off open sessions as well, the revocation statements must end them, for example by calling `pg_terminate_backend` for that role's sessions. Check what yours do.
- **Revoke one lease, not a shared password:** If a pod's credentials leak, vault lease revoke on its lease drops that role: 1 pod is locked out and its agent fetches new credentials, while the other 5 carry on. vault lease revoke -prefix database/creds/orders revokes all of them at once if the whole role is compromised. With a single shared password, rotating it locks out every pod until each picks up the new value, which for an environment variable from a Kubernetes Secret means a restart.

## Try it

1. Press play at the defaults: 6 pods, each with its own database credentials. Each agent logs in, Vault checks the token with Kubernetes and creates a PostgreSQL role, the pods query, and one revoked login is refused. **Locked out** reads 1 and **Leases** reads 6.
2. Set **Database credentials** to Shared and keep **Pods** at 6. **Locked out** climbs to 6 and **Leases** falls to 0: every pod is refused after the rotation.
3. Set **Database credentials** to Per pod and **Pods** to 12. **Leases** rises to 12, and **Locked out** stays at 1.

## Sources

- [HashiCorp Vault: database secrets engine](https://developer.hashicorp.com/vault/docs/secrets/databases)
- [Kubernetes: Good practices for Kubernetes Secrets](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)
- [Kubernetes: Secrets, Using Secrets as files from a Pod (updates are eventually consistent; not for subPath)](https://kubernetes.io/docs/concepts/configuration/secret/)
- [PostgreSQL 19: CREATE ROLE, VALID UNTIL (a password expiry only)](https://www.postgresql.org/docs/current/sql-createrole.html)
- [HashiCorp Vault: PostgreSQL database plugin](https://developer.hashicorp.com/vault/docs/secrets/databases/postgresql)
- [HashiCorp Vault: leases, renewal and revocation](https://developer.hashicorp.com/vault/docs/concepts/lease)
- [HashiCorp Vault: Kubernetes auth method](https://developer.hashicorp.com/vault/docs/auth/kubernetes)
- [HashiCorp Vault Agent](https://developer.hashicorp.com/vault/docs/agent-and-proxy/agent)
- [OpenBao documentation](https://openbao.org/docs/)
- [Kubernetes: good practices for Secrets](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)
