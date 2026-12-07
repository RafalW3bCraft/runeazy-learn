## Overview

Every call to a cloud's API carries a token, and the service that receives it has to know who is calling and in which project. In OpenStack, Keystone issues the tokens and Nova, Cinder and the other services send each one back to Keystone to be checked. Keystone's default token format, Fernet, is not stored anywhere: the token is the project, roles and expiry time, encrypted with a key from a small key repository on each Keystone node. So the keys decide which tokens can be read. You choose how long tokens must stay valid, how often the keys are rotated and how many keys are kept, and watch which valid tokens fail early and how long a stolen key would work.

## How it works

- **Staged primary and secondary keys:** the repository in `/etc/keystone/fernet-keys/` holds one staged key, named 0, one primary key, the highest number, and any secondary keys. Only the primary key encrypts new tokens; all of them decrypt. A staged key has never encrypted anything: it is the next primary. Each key is a 128-bit AES key plus a 128-bit SHA256 HMAC key.
- **Rotation prunes the oldest key:** `keystone-manage fernet_rotate` renames key 0 to the next number, so it becomes the primary, writes a new key 0 and deletes the lowest numbered keys until `max_active_keys` remain, 3 by default. A token whose key was deleted can no longer be decrypted, so it is rejected even if it has not expired.
- **Enough keys for the token lifetime:** Keystone's rule is max_active_keys = token lifetime / rotation interval + 2, the 2 being the staged key and a buffer key. Its example: 24 hour tokens and a rotation every 6 hours need 6 keys. In this model a key is kept for (keys - 2) x interval hours after it stops being primary; a token that needs longer fails early. The model assumes tokens are issued evenly and rotations run exactly on time.
- **Service tokens need the expired window:** a long job, such as Nova creating a volume in Cinder for a user, can outlive the user's token. Nova then also sends its own service token, and Keystone accepts the expired user token for up to `allow_expired_window`, 172800 s (two days) by default. That window counts too: (lifetime + window) / interval + 2 keys, 11 for 1 hour tokens rotated every 6 hours.
- **A stolen key mints tokens:** a Fernet token is a bearer token: whoever holds it can do what its user may, in its project, until it expires or is revoked. A stolen key is worse: with it an attacker can build tokens for any user, an administrator included, until that key is deleted from the repository. A key lives for max_active_keys x interval hours at most, so more keys or slower rotation keep a stolen one usable for longer.
- **Distribute before the next rotation:** with several Keystone nodes, each needs the same repository. Rotate on one node, copy the repository to the others, and only then rotate again: the new primary is already a staged key everywhere, so tokens from any node decrypt on every node. Rotating twice without copying leaves tokens that some nodes cannot read. This model takes copying to be done before every rotation.

## Try it

1. Press play at the defaults: 1 hour tokens, rotation every 6 hours, 3 keys. **Tokens failing early** reads 0% and **Stolen key usable (h)** 18.
2. Set **Tokens must validate** to 24 h tokens, as OVHcloud issues. Every token now outlives its key: **Tokens failing early** reads 100%.
3. Set **max_active_keys** to 6, Keystone's own example. **Tokens failing early** is 0% again, but **Stolen key usable (h)** rises to 36.
4. Set **Tokens must validate** to the 48 h expired window that service tokens use. **Keys needed** reads 11 and **Tokens failing early** 100%.

## Sources

- [Fernet - Frequently Asked Questions (Keystone 2025.2)](https://docs.openstack.org/keystone/2025.2/admin/fernet-token-faq.html): staged, primary and secondary keys; rotation and distribution; max_active_keys = token_expiration / rotation_frequency + 2, with allow_expired_window added for service tokens; the 24 h and 6 h example; what a stolen key allows
- [Keystone Configuration Options (Keystone 2025.2)](https://docs.openstack.org/keystone/2025.2/configuration/config-options.html): [token] expiration 3600, allow_expired_window 172800, provider fernet; [fernet_tokens] max_active_keys 3 and key_repository
- [keystone/common/fernet_utils.py (stable/2025.2)](https://opendev.org/openstack/keystone/src/branch/stable/2025.2/keystone/common/fernet_utils.py): rotate_keys promotes key 0 and purges the lowest keys beyond max_active_keys
- [Using service tokens (Cinder 2025.2)](https://docs.openstack.org/cinder/2025.2/configuration/block-storage/service-token.html): Keystone validates an expired user token when a valid service token comes with it
- [Keystone tokens (Keystone 2025.2)](https://docs.openstack.org/keystone/2025.2/admin/tokens-overview.html): project, domain and system scopes; Fernet tokens are not persisted and are validated by the Identity service
- [Managing tokens (OVHcloud)](https://docs.ovhcloud.com/en/guides/public-cloud/cross-functional/managing-tokens): OVHcloud Public Cloud's Keystone v3 tokens are valid for 24 hours
