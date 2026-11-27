## Overview

Many web apps keep a logged-in user’s session in the memory of the server that handled the login. Behind a load balancer the next request may land on another server, which has never heard of that session, and the user appears logged out. There are two fixes: make the load balancer send each user back to the same server (session affinity, or sticky sessions), or keep sessions somewhere every server can read. Here HAProxy balances three Node.js servers running express-session, and Redis can hold the sessions.

## How it works

- **Where the session lives:** express-session stores sessions in its MemoryStore unless given another store: a map inside one Node.js process, which its own documentation says is not designed for production. The browser holds only the id, in the connect.sid cookie. Six cart reads spread by roundrobin after a login on web1 find the session 2 times and are sent to /login 4 times.
- **Cookie persistence in HAProxy:** `cookie SERVERID insert indirect nocache` makes HAProxy add a cookie naming the server that answered, and `cookie web1` on each `server` line says which value means which server. Later requests carrying SERVERID=web1 skip roundrobin and go back to web1, so all six reads find the session. `nocache` marks responses carrying the cookie as private so a shared cache does not store them.
- **When the server goes:** persistence only moves requests; the session still lives in one process. When web1 fails its health check, `option redispatch` lets HAProxy send the shopper to web2 instead of failing, and the log flags read `--DI` (cookie for a down server, new cookie inserted), but web2 has no session: all 6 reads go to /login. Persistence also leaves load uneven and makes draining a server slow.
- **A shared session store:** with connect-redis, each session is a Redis key `sess:<id>` with a TTL, and any server can load it, with or without persistence. The same failure of web1 now costs 0 reads. The price is a Redis round trip per request and a new critical dependency, so Redis needs replication or the team must accept losing sessions when it restarts.

## Try it

1. Press play at the defaults: no persistence, sessions in each server’s memory. After the login on web1, roundrobin sends the cart reads to web2, web3 and web1 in turn; only those on web1 find the session. **Failed session reads** reads 4.
2. Turn on **Cookie persistence**. HAProxy adds SERVERID=web1 to the login response and every read follows it to web1. **Failed session reads** reads 0 and **Reads on web1** 6.
3. Keep persistence on and turn on **web1 is down**. HAProxy redispatches the reads to web2, which has no session, so each is sent to /login. **Failed session reads** reads 6.
4. Leave web1 down and turn on **Sessions in Redis**. web2 still gets the reads, but now loads sess:<id> from Redis on each one. **Failed session reads** reads 0.

## Sources

- [HAProxy configuration manual: cookie](https://docs.haproxy.org/3.2/configuration.html#4.2-cookie)
- [HAProxy configuration manual: option redispatch](https://docs.haproxy.org/3.2/configuration.html#4.2-option%20redispatch)
- [express-session README](https://github.com/expressjs/session#readme)
- [connect-redis](https://github.com/tj/connect-redis)
