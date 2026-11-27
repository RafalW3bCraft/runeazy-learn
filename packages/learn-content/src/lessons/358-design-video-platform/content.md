## Overview

A video platform turns one uploaded original into several renditions that any player on any connection can stream. The hard, slow part is encoding, so it runs away from the web server; the high-volume part is playback, so it is served from cache. PeerTube shows the whole design in open source: a resumable upload, one transcoding job per resolution run by remote runners with ffmpeg, HLS renditions in object storage, and an edge cache in front of the bucket.

## How it works

- **Upload once, resumably:** The browser sends the original to `/api/v1/videos/upload-resumable` in chunks. If the connection drops at 80%, the upload continues from the last chunk the server acknowledged. Only after the last chunk does the server create the video and plan its transcoding.
- **One job per resolution:** Each enabled resolution at or below the source becomes its own HLS transcoding job; PeerTube never upscales. With 3 videos and 4 resolutions (1080p, 720p, 480p, 360p) the server creates 12 jobs. The source resolution runs first, and the lower ones run in parallel once it is done.
- **Runners do the encoding:** With remote runners turned on, the PeerTube server stops transcoding itself. A `peertube-runner` process on another machine hears about new jobs over a WebSocket, runs ffmpeg 2 jobs at a time by default, and posts each finished file back. 12 jobs on one runner take 6 waves.
- **Playlists and the edge cache:** Each resolution is one fragmented MP4 and a playlist; a master playlist lists them all. The player reads the master playlist, picks a resolution from its measured bandwidth and fetches byte ranges. An edge cache in front of the bucket fetches each range from storage once and serves every later viewer itself.

## Try it

1. Press play at the defaults: 3 videos uploaded, 4 resolutions enabled. Each upload fans out into one job per resolution on the runner, and each finished job lands in object storage. **Transcoding jobs** reads 12 and **Renditions stored** reads 12.
2. Set **Resolutions enabled** to 6 and keep **Videos uploaded** at 3. **Transcoding jobs** rises to 18 and **Runner waves** to 9: the runner is busy far longer for the same uploads.
3. Set **Videos uploaded** to 6 and **Resolutions enabled** to 1. **Transcoding jobs** reads 6, one per video, while the viewer side is unchanged: **Edge hits** still reads 3.

## Sources

- [PeerTube: remote runners](https://docs.joinpeertube.org/admin/remote-runners)
- [PeerTube: peertube-runner CLI](https://docs.joinpeertube.org/maintain/tools)
- [PeerTube: production.yaml.example (transcoding, object storage)](https://github.com/Chocobozzz/PeerTube/blob/develop/config/production.yaml.example)
- [RFC 8216: HTTP Live Streaming](https://www.rfc-editor.org/rfc/rfc8216)
