## Overview

OAuth 2.0 lets an application get a token to call APIs on a user’s behalf; OpenID Connect adds an ID token that says who signed in. Here a shop’s web app signs users in with **Keycloak** using the authorization code flow with PKCE: the browser visits Keycloak, comes back with a one-time code, and the app swaps that code for tokens server to server. The app must check the ID token before it trusts it: a wrong issuer, audience or nonce means no session.

## How it works

- **Authorization code flow with PKCE:** The app redirects the browser to Keycloak’s `/realms/shop/protocol/openid-connect/auth` with `client_id`, `redirect_uri`, `state`, `nonce` and `code_challenge` (SHA-256 of a random `code_verifier`). After sign-in Keycloak redirects back with a code that is valid for about a minute and only once. The app POSTs code and verifier to the token endpoint; a stolen code without the verifier gets `invalid_grant`.
- **Validate the ID token:** Before creating a session the app verifies the token’s signature with the realm’s published keys, then checks that `iss` is exactly `https://sso.example.com/realms/shop`, `aud` contains `shop-web`, `exp` is in the future and `nonce` equals the one it sent. Any mismatch is a 401: a token from another realm, minted for another client, or replayed from an older login.
- **ID tokens and access tokens:** The ID token is for the app and says who signed in. The access token is for APIs: the app sends it as `Authorization: Bearer`, and the orders service verifies it locally with keys fetched once from the JWKS (`certs`) endpoint, so it does not call Keycloak per request.
- **Sessions, lifetimes and keys:** The browser gets only a session cookie; tokens stay server side in Redis. Keycloak’s defaults give access tokens 5 minutes and SSO sessions 30 minutes idle and 10 hours in all, so the app refreshes tokens until the session ends. Signing keys rotate: cache them by `kid` and refetch on an unknown one.

## Try it

1. Press play at the defaults: the ID token’s issuer, audience and nonce all match. The browser goes to Keycloak and back with a code, the app swaps it for tokens, stores a session and calls the orders service with the access token. **Accepted sign-ins** reads 1.
2. Turn off **Issuer matches**. The redirects and the token exchange run as before, but the app rejects the ID token with 401 and logs that it was issued by a different provider. **Accepted sign-ins** reads 0.
3. Turn **Issuer matches** back on and turn off **Nonce matches login**. The token is from the right realm and for the right client, yet the app still answers 401 because its nonce belongs to another login. **Accepted sign-ins** reads 0.

## Sources

- [OpenID Connect Core 1.0, section 3.1.3.7: ID Token Validation](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation)
- [RFC 7636: Proof Key for Code Exchange (PKCE)](https://www.rfc-editor.org/rfc/rfc7636)
- [Keycloak Server Administration Guide](https://www.keycloak.org/docs/latest/server_admin/)
- [Keycloak: Securing applications with OpenID Connect](https://www.keycloak.org/securing-apps/oidc-layers)
