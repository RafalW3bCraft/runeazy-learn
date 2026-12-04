## Overview

Streaming video over HTTP means sending a film as thousands of small files. With **HLS**, Apple’s HTTP Live Streaming, the video is encoded at several bitrates, each cut into 6-second segments, and a playlist tells the player where they are. The player keeps a few seconds of video buffered and fetches the next segment while it plays the last. If a segment takes longer to download than the buffer lasts, the picture freezes: on a 2 Mbps line a 4 Mbps segment takes 12 seconds and stalls for 6.

## How it works

- **A ladder of renditions in short segments:** An encoder makes the same video at several bitrates (here 0.5, 1, 2, 4 and 8 Mbps), cuts each into 6-second fMP4 segments aligned on keyframes, and writes a master playlist (`master.m3u8`) listing the renditions and a media playlist per rendition listing its segments. Every piece is an ordinary file fetched with HTTP GET.
- **Download time against the buffer:** A segment holds 6 seconds of video, so it is 6 × bitrate megabits and takes that divided by the line speed to arrive. If the download outlasts the buffered video, playback stalls for the difference. 4 Mbps on a 2 Mbps line: 12 s for each 6 s segment, 6 s of stall every time.
- **Adaptive bitrate picks the rung:** The player measures how fast segments arrive and picks, for each next segment, the highest rung that fits in a safety margin of that speed (80% here; hls.js uses factors of 0.95 to stay on a rung and 0.7 to step up). At 2 Mbps it picks 1 Mbps: a 3 s download, no stall, and a growing buffer.
- **Segments come from the CDN:** Segments never change once written, so edge caches near viewers can keep them for a long time. The first request for a segment at an edge misses and fills from the origin; everyone after that is served from the edge, and the origin sees a small fraction of the traffic.

## Try it

1. Press play at the defaults: a 2 Mbps line, the 4 Mbps rendition pinned, 6 s buffered. Each segment crawls from the edge cache to the player and the log reports a stall. **Segment download** reads 12 s and **Rebuffer seconds** 6.
2. Turn on **Adaptive bitrate**. The player drops to the 1 Mbps rung; each segment arrives in 3 s, well before the buffer runs out. **Rebuffer seconds** reads 0 and **Rendition** 1 Mbps.
3. Keep adaptive bitrate on and set **Buffered ahead** to 0 s. Even the right rung needs 3 s to arrive with nothing in the buffer. **Rebuffer seconds** reads 3: the spinner a viewer sees when they start or seek.

## Sources

- [HTTP Live Streaming (HLS) authoring specification for Apple devices (revised 2025-06-26)](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices): 6-second target durations, IDR at the start of each video segment and every two seconds, segment boundaries aligned across variants, fMP4 or MPEG-TS, CODECS, RESOLUTION, BANDWIDTH and AVERAGE-BANDWIDTH on each variant, an example bit rate ladder, TLS recommended
- [RFC 8216: HTTP Live Streaming (August 2017, Informational)](https://www.rfc-editor.org/rfc/rfc8216): edited by R. Pantos (Apple); master playlists list variant streams, media playlists list segments; EXT-X-TARGETDURATION, EXTINF, EXT-X-MAP
- [HTTP Live Streaming 2nd Edition, draft-pantos-hls-rfc8216bis-22](https://datatracker.ietf.org/doc/draft-pantos-hls-rfc8216bis/): Low-Latency Mode combines Partial Segments, Blocking Playlist Reload and preload hints
- [hls.js API documentation](https://github.com/video-dev/hls.js/blob/master/docs/API.md): abrBandWidthFactor 0.95, abrBandWidthUpFactor 0.7, EWMA bandwidth estimates, maxBufferLength 30 s
- [hls.js README](https://github.com/video-dev/hls.js): an HLS client built on HTML5 video and Media Source Extensions; Safari plays HLS natively
- [FFmpeg Formats Documentation, hls muxer](https://ffmpeg.org/ffmpeg-formats.html): hls_time, hls_playlist_type vod, hls_segment_type fmp4, hls_segment_filename, init.mp4 default
