## Overview

A video call needs every voice and face to arrive within a few hundred milliseconds, so it cannot buffer like streaming video. WebRTC carries the media; a selective forwarding unit (SFU) such as LiveKit, an open-source server written in Go, receives each participant’s tracks once and forwards them to everyone else without decoding them. Signalling runs over a WebSocket, media over UDP, and a TURN relay rescues the participants whose network blocks UDP.

## How it works

- **Signal over a WebSocket, media over UDP:** Your app server signs a short-lived access token naming the room and the user. The browser opens a WebSocket to LiveKit on port 7880, presents the token and exchanges SDP offers and ICE candidates. Media then flows as RTP over UDP, ports 50000 to 60000 by default, because a late packet is worth less than a lost one.
- **Upload once, the SFU forwards:** Every participant uploads each track once. The SFU forwards every published track to the other participants: 5 people with 3 cameras publish 5 + 3 = 8 tracks, each sent to 4 others, 32 tracks forwarded. In a mesh, Alice’s camera would leave her laptop 4 times instead of once.
- **Simulcast: each viewer gets its layer:** A camera is published as up to three encodings of the same picture, for example 720p, 360p and 180p. The SFU picks one layer for each viewer from the size of its video tile and its bandwidth, so a thumbnail never costs a full-resolution stream, and switches layers without asking the sender.
- **When UDP is blocked, relay through TURN:** ICE tries direct UDP first, then TCP. A network that allows only HTTPS defeats both, so the client connects to LiveKit’s embedded TURN server over TLS on 443 and the media is relayed inside it. It works everywhere, at the cost of extra latency and server bandwidth.

## Try it

1. Press play at the defaults: 5 participants, 3 cameras on. Alice gets a token, joins, uploads once, and the SFU forwards her tracks to the room; the office laptop’s UDP is dropped and its media goes through TURN. **Tracks forwarded** reads 32 and **Copies up** reads 1.
2. Set **Participants** to 10 and keep **Cameras on** at 3. **Tracks forwarded** jumps to 117, while **Copies up** stays at 1.
3. Set **Cameras on** to 10 and keep **Participants** at 10. **Published** reads 20 and **Tracks forwarded** reads 180.

## Sources

- [LiveKit SFU (LiveKit docs, internals)](https://docs.livekit.io/reference/internals/livekit-sfu.md): each publisher sends one copy; the SFU forwards to each subscriber without decoding or re-encoding, picking the quality layer that fits; each self-hosted room fits on one node and Redis records which node hosts it
- [Codecs and more (LiveKit docs)](https://docs.livekit.io/transport/media/advanced.md): simulcast enabled by default in all LiveKit SDKs; dynacast pauses layers no subscriber consumes
- [LiveKit client-sdk-js: track options (source)](https://github.com/livekit/client-sdk-js/blob/main/src/room/track/options.ts): simulcast defaults to true and publishes up to three versions of a stream (h180, h360 plus the original)
- [Ports and firewall (LiveKit docs)](https://docs.livekit.io/home/self-hosting/ports-firewall/): 7880 API/WebSocket behind a TLS load balancer, 7881 ICE/TCP fallback, UDP 50000-60000 by default, TURN/TLS 5349 by default or 443 without a load balancer
- [LiveKit config-sample.yaml (source)](https://github.com/livekit/livekit/blob/master/config-sample.yaml): port, rtc.tcp_port, port range, use_external_ip, Redis for distributed mode, embedded TURN with TLS, API key/secret pairs
- [Distributed multi-region (LiveKit docs)](https://docs.livekit.io/transport/self-hosting/distributed.md): Redis required in distributed mode; a room must fit on a single node
- [Access tokens & grants (LiveKit docs)](https://docs.livekit.io/frontends/reference/tokens-grants.md): JWTs signed with the API secret; identity, room, roomJoin and canPublish grants; expiry
- [LiveKit server (GitHub README)](https://github.com/livekit/livekit): written in Go on Pion WebRTC, Apache License 2.0, simulcast, JWT authentication, UDP/TCP/TURN connectivity
- [RFC 8656: Traversal Using Relays around NAT (TURN) (February 2020)](https://www.rfc-editor.org/rfc/rfc8656): a TURN server relays packets for a client behind NAT, over UDP, TCP, TLS over TCP or DTLS
- [RFC 8827: WebRTC Security Architecture (January 2021)](https://www.rfc-editor.org/rfc/rfc8827): media secured with SRTP, keyed with DTLS-SRTP
- [How Discord Handles Two and Half Million Concurrent Voice Users using WebRTC (September 10, 2018)](https://discord.com/blog/how-discord-handles-two-and-half-million-concurrent-voice-users-using-webrtc): another production WebRTC SFU, Discord's own written in C++
