## Overview

A server has to handle many requests at once, and most of a typical request is spent waiting: for the database, another service or the disk. How the server waits decides how many it can hold. Here the same orders API runs on a 1-vCPU container two ways: Python under Gunicorn with sync workers, one process per request in progress, and Node.js on a single event loop. Four requests arrive together; each needs 2 ms of CPU, an 8 ms PostgreSQL query and 2 ms more.

## How it works

- **One request per worker:** a Gunicorn sync worker is a process that handles one request from start to finish, including the time it sits blocked waiting for PostgreSQL. With one worker the four requests are served one after another and the last answer comes at 48 ms, while the CPU is busy only 33% of the time. Four workers overlap the waits and finish in 18 ms, at the cost of four copies of the application in memory. Gunicorn’s documentation suggests (2 x cores) + 1 workers as a starting point.
- **An event loop overlaps the waits:** Node.js runs every handler on one thread. At `await pool.query(...)` the query goes out on a socket and the thread moves on to the next ready callback; when the socket becomes readable, the handler resumes. All four queries are in PostgreSQL at once and the batch takes 18 ms, with no thread or process per request.
- **One core is still one core:** neither model makes CPU work faster. At 10 ms of CPU per step the eight steps need 80 ms of one core, so the batch takes 80 ms either way. On the event loop it is worse for latency: a running callback is never pre-empted, so the first response waits until 50 ms. Node.js’s guide calls this blocking the event loop; move heavy work to `worker_threads`, another process or more cores, and watch `monitorEventLoopDelay`.
- **Processes, threads and isolation:** processes have separate memory, so a crash or leak stays in one worker and the master forks a replacement. Threads share one heap: cheaper, but shared data needs locks, and in the default CPython build the GIL lets only one thread run Python code at a time. An event loop shares one thread with no locks between callbacks, but one bad callback affects every connection. Real deployments mix them, for example one Node.js process per core.

## Try it

1. Press play at the defaults: Gunicorn with one sync worker, 2 ms of CPU per step and an 8 ms query. The requests come back one at a time at 12, 24, 36 and 48 ms, and only one query is ever in PostgreSQL. **Batch completion** reads 48 ms.
2. Set **Gunicorn workers** to 4. All four requests start at once, four queries overlap in PostgreSQL and the answers arrive at 12, 14, 16 and 18 ms. **Batch completion** reads 18 ms.
3. Turn on **Node.js event loop**. Node.js starts all four handlers, sends four queries and renders each result as it arrives. **Batch completion** reads 18 ms.
4. Keep the event loop on and set **CPU per step** to 10 ms. The first answer leaves at 50 ms and the queries no longer overlap. **Batch completion** reads 80 ms and **CPU busy** 100%.

## Sources

- [Don't Block the Event Loop (or the Worker Pool) (Node.js)](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop): one Event Loop thread and a Worker Pool; network I/O stays on the loop; fs, dns.lookup, some crypto and zlib use libuv's threadpool; fast when each client's work is small; REDOS and JSON.parse block the loop; partition or offload
- [Thread pool work scheduling (libuv documentation)](https://docs.libuv.org/en/v1.x/threadpool.html): default size 4, set with `UV_THREADPOOL_SIZE`, maximum 1024
- [Design overview (libuv documentation)](https://docs.libuv.org/en/v1.x/design.html): non-blocking sockets polled with epoll, kqueue, event ports or IOCP; file I/O on a thread pool
- [Design (Gunicorn)](https://gunicorn.org/design/): pre-fork model with an arbiter managing worker processes; sync workers handle one request at a time; (2 x cores) + 1 workers as a starting point
- [Settings (Gunicorn)](https://gunicorn.org/reference/settings/): `worker_class` default `sync`, `workers` default 1, `backlog` default 2048, `timeout` default 30 s (silent workers are killed and restarted)
- [perf_hooks.monitorEventLoopDelay (Node.js API)](https://nodejs.org/api/perf_hooks.html#perf_hooksmonitoreventloopdelayoptions): a histogram that samples event loop delay
- [Worker threads (Node.js API)](https://nodejs.org/api/worker_threads.html): threads for CPU-intensive JavaScript, not much help for I/O
- [Glossary: global interpreter lock (Python 3.15 documentation)](https://docs.python.org/3/glossary.html#term-global-interpreter-lock): only one thread executes Python bytecode at a time; can be disabled with the `--disable-gil` build since 3.13
