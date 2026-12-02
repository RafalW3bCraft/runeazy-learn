## Overview

TLS gives a connection three things: the client knows it reached the real server, nobody on the path can read the bytes, and nobody can change them unnoticed. It pays for them in round trips before the first request can leave. This lesson follows one HTTPS request to shop.example over a new TCP connection and counts those round trips for TLS 1.2 and TLS 1.3. Then it breaks the certificate in three ways, reconnects with a key from an earlier connection, sends the request in the very first flight, and asks the client to prove who it is. Times here are round trips x the round trip time; computation is left out.

## How it works

- **Round trips before the first byte:** TCP needs one round trip before any TLS message. A full TLS 1.2 handshake then needs two more before the client may send its request (RFC 5246, Figure 1); TLS 1.3 needs one, because the client sends its key share in the very first message (RFC 8446, Figure 1). The response takes one more round trip. At 80 ms that is 320 ms for TLS 1.2 and 240 ms for TLS 1.3.
- **The certificate chain:** on a full handshake the server sends its certificate and the intermediate certificates that link it to a root. The client checks that each certificate is signed by the next, that the last is signed by a root in its trust store, that none is outside its validity dates, and that the requested name is one of the certificate's subjectAltName DNS names; the Common Name is not used (RFC 9525). A failure ends the handshake with an alert such as certificate_expired or unknown_ca (RFC 8446, 6.2).
- **Resumption with a pre-shared key:** after a handshake the server can give the client a ticket for a pre-shared key (PSK). On the next connection the client offers it, and the server authenticates with the PSK instead of a certificate, so no certificate is sent or checked (RFC 8446, 2.2 and 4.1.1). The round trips stay the same; the certificate's bytes and checks go.
- **0-RTT and replay:** with a PSK, a TLS 1.3 client may send its request with the first flight as early data, saving a round trip. RFC 8446 warns that early data is not forward secret and has no guarantee of non-replay between connections: someone who records it can send it again. Only requests that are safe to repeat should go in 0-RTT; at a minimum that means idempotent.
- **Mutual TLS:** the server can ask for a client certificate with a CertificateRequest. In TLS 1.3 the client answers in its second flight, with no extra round trip. A client with no certificate sends an empty one, and a server that requires one ends the handshake with certificate_required (RFC 8446, 6.2); a TLS 1.2 server may continue without client authentication or send handshake_failure (RFC 5246, 7.4.6).

## Try it

1. Press play at the defaults: TLS 1.3, a full handshake, 80 ms round trips, a valid certificate, no mutual TLS. **Time to first byte** reads 240 ms and **Round trips before the GET** reads 2.
2. Set **Version** to TLS 1.2. **Time to first byte** reads 320 ms and **Round trips before the GET** reads 3.
3. Set **Version** back to TLS 1.3 and **Resumption** to Resumed with a PSK. **Time to first byte** still reads 240 ms and **Certificate sent** reads no.
4. Set **Resumption** to 0-RTT early data. **Time to first byte** reads 160 ms and **Replay risk** reads early data replayable.
5. Set **Resumption** back to Full handshake and **Certificate** to Missing intermediate. **Handshake** reads unknown_ca and **Time to first byte** reads failed.
6. Set **Certificate** back to Valid and **Mutual TLS** to On, client has none. **Handshake** reads certificate_required.

## Model limits

This is a teaching model. It counts round trips as the RFCs' message flows draw them and ignores computation, certificate size and packet loss. TLS 1.2's False Start and other shortcuts, HelloRetryRequest and QUIC are left out. Chain validation is simplified: real path validation (RFC 5280) also checks key usage, constraints and revocation. When the name does not match, clients differ in which alert they send, if any, so the model shows "name mismatch". A resumed connection here checks no certificate because none is sent; how long a ticket stays valid is up to the server.

## Sources

- [RFC 8446: TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446.html): 2 Protocol Overview (Figure 1); 2.2 Resumption and PSK; 2.3 0-RTT Data; 4.1.1 (a PSK or a certificate, not both); 4.4.2 Certificate; 6.2 Error Alerts; 8 0-RTT and Anti-Replay; E.5 Replay Attacks on 0-RTT
- [RFC 5246: TLS 1.2](https://www.rfc-editor.org/rfc/rfc5246.html): 7.3 Handshake Protocol Overview (Figures 1 and 2); 7.4.6 Client Certificate
- [RFC 9525: Service Identity in TLS](https://www.rfc-editor.org/rfc/rfc9525.html): 1.3 (check dNSName in subjectAltName); 2 (the Common Name must not be used); 6 Verifying Service Identity
