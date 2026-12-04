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

- [Remote Runners (PeerTube documentation)](https://docs.joinpeertube.org/admin/remote-runners): with remote runners enabled PeerTube stops processing those jobs locally; runners request, accept and process jobs and post results back; runner registration tokens; job states include waiting for parent job
- [CLI tools guide (PeerTube documentation)](https://docs.joinpeertube.org/maintain/tools): peertube-runner installed with npm, registered with a ptrrt- token, notified of jobs over a WebSocket; config at ~/.config/peertube-runner-nodejs/default/config.toml with concurrency = 2, ffmpeg threads = 0 (ffmpeg chooses) and nice = 20; job types include vod-hls-transcoding and live-rtmp-hls-transcoding
- [production.yaml.example (PeerTube, develop branch)](https://github.com/Chocobozzz/PeerTube/blob/develop/config/production.yaml.example): resolutions 0p to 2160p all false by default and only created if the original is higher; always_transcode_original_resolution true; remote_runners off by default; HLS on; object storage prefix streaming-playlists/, base_url, max_upload_part 100MB
- [abstract-job-builder.ts and transcoding-runner-job-builder.ts (PeerTube, develop branch)](https://github.com/Chocobozzz/PeerTube/tree/develop/server/core/lib/transcoding/shared/job-builders): a parent job at the source resolution, then lower resolutions (strictly lower than the input) as child jobs
- [keys.ts (PeerTube, develop branch)](https://github.com/Chocobozzz/PeerTube/blob/develop/server/core/lib/object-storage/keys.ts): HLS objects are stored under hls/<video uuid>/
- [support/nginx/peertube (PeerTube, develop branch)](https://github.com/Chocobozzz/PeerTube/blob/develop/support/nginx/peertube): the upload-resumable location has client_max_body_size 0 and proxy_request_buffering off
- [openapi.yaml (PeerTube REST API, develop branch)](https://github.com/Chocobozzz/PeerTube/blob/develop/support/doc/api/openapi.yaml): POST /api/v1/videos/upload-resumable returns an upload_id; PUT sends chunks with Content-Range, 308 with Range while incomplete, 200 with the video on the last chunk
- [Architecture (PeerTube documentation)](https://docs.joinpeertube.org/contribute/architecture): server in TypeScript on Node.js (Express), PostgreSQL and Redis; HLS segments from HTTP or from other viewers over WebRTC (P2P Media Loader)
- [PeerTube README (GitHub)](https://github.com/Chocobozzz/PeerTube): developed by Framasoft; free, decentralized video platform; viewers share load over P2P with WebRTC
- [RFC 8216: HTTP Live Streaming (August 2017)](https://www.rfc-editor.org/rfc/rfc8216): EXT-X-STREAM-INF with RESOLUTION and BANDWIDTH (peak segment bit rate) followed by the media playlist URI; EXT-X-BYTERANGE sub-ranges; fMP4 segments with EXT-X-MAP; clients switch variants to adapt to the network
