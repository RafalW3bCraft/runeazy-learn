## Overview

HTTP/2 and HTTP/3 carry independent HTTP streams on one connection. This lesson isolates transport delivery: HTTP/2 uses TCP, while HTTP/3 maps HTTP semantics onto QUIC over UDP. The same request methods and status codes still apply.

## How it works

- **Multiplexing:** HTTP/2 splits messages into frames identified by stream numbers. Frames from different requests can be interleaved on the same TCP connection. This removes the need to wait for one HTTP response before sending another request on that connection.
- **Transport blocking:** TCP delivers an ordered byte stream. A missing segment prevents later bytes from reaching HTTP/2, even if those bytes belong to an unrelated HTTP stream. In the lab one loss event stalls all active HTTP/2 streams for one modeled recovery RTT.
- **QUIC streams:** QUIC tracks ordered delivery separately for each stream. Missing data on one stream does not require unrelated streams to wait for retransmission. Shared congestion control, connection flow control and HTTP header dependencies can still slow other work.
- **Fallback:** A client that cannot establish QUIC may use HTTP/2 over TLS and TCP when offered by the server. The lab models immediate fallback, not real discovery or timeout delays. HTTP/3 is not guaranteed to outperform HTTP/2 on every network.

## Try it

1. Press play at the defaults. Observe the healthy system before changing it.
2. Enable loss with HTTP/2. All four streams stall until TCP recovers the missing data.
3. Switch to HTTP/3 with loss enabled. Only the affected stream waits for recovery in this model.
4. Block UDP while HTTP/3 is selected. The active protocol falls back to HTTP/2 and all streams stall.

## Model limits

Equal-sized streams; one selected loss per batch; one RTT recovery; no handshake, bandwidth, header compression or congestion simulation. The displayed average is a calculated delivery estimate, not a browser benchmark.

## Sources

- [RFC 9114: HTTP/3 (June 2022)](https://www.rfc-editor.org/rfc/rfc9114.html): same HTTP semantics over QUIC, a TCP loss stalls all HTTP/2 transactions, Alt-Svc discovery, fall back to TCP-based HTTP if QUIC fails, QPACK can still cause some head-of-line blocking
- [RFC 9000: QUIC: A UDP-Based Multiplexed and Secure Transport (May 2021)](https://www.rfc-editor.org/rfc/rfc9000.html): ordered delivery within a stream, no ordering between streams
- [RFC 9113: HTTP/2 (June 2022)](https://www.rfc-editor.org/rfc/rfc9113.html): frames carry a stream identifier and streams are interleaved on one TCP connection
- [The QUIC Transport Protocol: Design and Internet-Scale Deployment (Langley et al., SIGCOMM 2017)](https://storage.googleapis.com/gweb-research2023-media/pubtools/4102.pdf): Google's deployment, 8.0% and 3.6% lower Search Latency, 18.0% and 15.3% fewer rebuffers, over 30% of Google's egress and about 7% of the internet, 4.4% of clients unable to use QUIC, the 300 ms head start, Chrome in June 2013
