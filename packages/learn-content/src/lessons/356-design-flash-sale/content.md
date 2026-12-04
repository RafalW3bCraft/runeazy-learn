## Overview

A flash sale puts a few units in front of a crowd at one announced moment. Almost everyone loses, so the design is about losing cheaply and fairly: hold the crowd in a waiting room at the edge, let in only as many buyers as checkout can serve, decide who gets each unit with one atomic counter, and record every sale as an order that can be undone if payment fails.

## How it works

- **A waiting room in front:** A waiting room at the CDN edge sits in front of the sale page. Once the shop holds its limit of active users, new arrivals get a queue page instead and are let in first in, first out as sessions end. The surge is absorbed by the edge network; the shop only sees the admitted few.
- **Admit what checkout can take:** The limit is sized from what checkout, the stock counter and payments handle comfortably, not from the stock. With 16 buyers and a limit of 6, 6 are inside and 10 wait. An admitted buyer's session lasts a few minutes of inactivity (5 by default on Cloudflare), after which their place goes to the next in line.
- **One atomic stock counter:** The units left live in one Redis key. A Lua script checks that the count is above zero and decrements it in a single step that nothing can interleave with, so the last unit can never be sold twice. With 8 units, at most 8 reservations succeed; an admitted buyer after that is told sold out at once.
- **The order is the record:** Each reservation becomes a row in the orders table, the durable record that finance and support use. If payment fails or times out, the order is cancelled and the unit is added back to the counter. A nightly check compares the counter with the orders so any drift between them is caught.

## Try it

1. Press play at the defaults: 16 buyers arriving, 6 admitted at once. Most buyers come back from the waiting room as queued; the admitted ones each reserve a unit and get an order. **Confirmed sales** reads 6 and **Buyers queued** reads 10.
2. Set **Admitted at once** to 10 and keep **Buyers arriving** at 16. **Confirmed sales** stops at 8, and **Sold out answers** reads 2: two admitted buyers reach checkout only to hear sold out.
3. Set **Buyers arriving** to 5 and keep **Admitted at once** at 10. Nobody queues: **Buyers queued** reads 0 and **Confirmed sales** reads 5, with 3 units still on the counter.

## Sources

- [About (Cloudflare Waiting Room docs)](https://developers.cloudflare.com/waiting-room/about/): thresholds of total active users and new users per minute; queued users get a cookie, the page refreshes every 20 seconds with an updated estimated wait, and users are admitted first in, first out
- [Configuration settings (Cloudflare Waiting Room docs)](https://developers.cloudflare.com/waiting-room/reference/configuration-settings/): total active users and new users per minute are required and must be greater than 200; session duration 1 to 30 minutes, 5 by default; session cookie renewed on every request unless renewal is disabled; applied to a host and path
- [Queueing method (Cloudflare Waiting Room docs)](https://developers.cloudflare.com/waiting-room/reference/queueing-methods/): FIFO by a timestamp in the cookie, random, passthrough and reject
- [Scripting with Lua (Redis docs)](https://redis.io/docs/latest/develop/programmability/eval-intro/): Redis guarantees a script's atomic execution; all server activity is blocked while it runs
