## Overview

A social graph is who follows whom, and its hardest job is turning one post into the right timeline for every follower. Mastodon, the open-source federated network, stores each follow as a row in PostgreSQL and fans posts out on write: Sidekiq workers put the new status ID into the Redis home feed of every local follower and send one ActivityPub delivery to each other server that has followers. Reading a home timeline is then one Redis call.

## How it works

- **A follow is one row, indexed both ways:** The follows table holds one row per edge, (account_id, target_account_id). A unique index on the pair answers “who do I follow” and stops duplicate follows; a second index on target_account_id answers “who follows me”, which is the query fan-out runs on every post.
- **Fan out on write to home feeds:** Posting saves the status once, then a background job reads the author’s followers and adds the status ID to each local follower’s feed:home sorted set in Redis, plus the author’s own. Only followers who have signed in recently get the push. 8 local followers cost 9 feed writes; reading a timeline is one ZREVRANGE of 20 IDs.
- **One delivery per server, not per follower:** Followers on other servers are reached through ActivityPub. Mastodon groups them by shared inbox, so 3 servers get 3 signed POSTs however many followers each holds; each server then fans out to its own users. In all, 8 + 1 + 3 = 12 fan-out writes for one post.
- **Feeds are a capped cache:** Each home feed keeps the newest 800 IDs (400 before Mastodon 4.1) and trims the rest. Redis is not the source of truth: a user who has not signed in for a while has no feed kept, and the API answers 206 while a regeneration job rebuilds it from PostgreSQL.

## Try it

1. Press play at the defaults: 8 local followers, 3 remote servers. The status is saved once, Sidekiq reads the followers and writes their home feeds, and 3 deliveries leave for other servers. One returning user gets 206 while their feed is rebuilt. **Fan-out writes** reads 12 and **Feed writes** reads 9.
2. Set **Local followers** to 40 and keep **Remote servers** at 3. **Feed writes** rises to 41 and **Fan-out writes** to 44, while each timeline read stays one call.
3. Set **Remote servers** to 10 and keep **Local followers** at 40. **Inboxes** reads 10 and **Fan-out writes** reads 51.

## Sources

- [Mastodon db/schema.rb (source)](https://github.com/mastodon/mastodon/blob/main/db/schema.rb): follows table with a unique index on (account_id, target_account_id) and an index on (target_account_id, account_id)
- [Mastodon FanOutOnWriteService and PostStatusService (source)](https://github.com/mastodon/mastodon/blob/main/app/services/fan_out_on_write_service.rb): posting queues DistributionWorker and ActivityPub::DistributionWorker; fan-out pushes the author's own feed and FeedInsertWorker jobs in bulk for followers who signed in recently (7 days by default, User::Activity)
- [Mastodon FeedManager (source)](https://github.com/mastodon/mastodon/blob/main/app/lib/feed_manager.rb): feed:home:<id> sorted sets scored by status ID, MAX_ITEMS = 800 (400 up to v4.0), trimmed with ZREMRANGEBYRANK, rebuilt by populate_home
- [Mastodon home timeline controller and Feed model (source)](https://github.com/mastodon/mastodon/blob/main/app/controllers/api/v1/timelines/home_controller.rb): 206 while the feed regenerates; home pages are read only from Redis
- [Mastodon ActivityPub::DeliveryWorker and Account.inboxes (source)](https://github.com/mastodon/mastodon/blob/main/app/workers/activitypub/delivery_worker.rb): deliveries on the push queue with retries; followers grouped by shared inbox URL
- [timelines API methods - Mastodon documentation (last updated October 19, 2026)](https://docs.joinmastodon.org/methods/timelines/): home limit defaults to 20, max 40; 206 Partial Content while the home feed is regenerating
- [Scaling up your server - Mastodon documentation](https://docs.joinmastodon.org/admin/scaling/): Sidekiq queues default and push; home feeds and queues backed by Redis
- [ActivityPub, W3C Recommendation (23 January 2018)](https://www.w3.org/TR/activitypub/#shared-inbox-delivery): shared inbox delivery reduces deliveries to servers hosting many followers
