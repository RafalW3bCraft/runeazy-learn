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

- [LiveKit docs: SFU internals and simulcast](https://docs.livekit.io/home/get-started/intro-to-livekit/)
- [LiveKit docs: self-hosting, ports and firewall](https://docs.livekit.io/home/self-hosting/ports-firewall/)
- [LiveKit docs: access tokens](https://docs.livekit.io/home/get-started/authentication/)
- [RFC 8656: TURN](https://www.rfc-editor.org/rfc/rfc8656)
- [Discord engineering: how Discord handles voice with WebRTC (2018)](https://discord.com/blog/how-discord-handles-two-and-half-million-concurrent-voice-users-using-webrtc)
