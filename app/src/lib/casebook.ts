import { systemDesignLessonId } from './plan150'

/**
 * The Real Systems Casebook (plan of 2026-11-18): real cases beyond the ones already in the app, each with its public
 * source and the topic it belongs to. Three kinds: how a system works (a paper or engineering post), an outage with
 * its postmortem, and an India-scale exercise (taught as a design exercise where no design is published). All coming.
 */
export type CaseKind = 'how' | 'outage' | 'india'

export const CASE_KINDS: Record<CaseKind, { label: string; about: string }> = {
  how: { label: 'How it works', about: 'A paper or an engineering post explains the design.' },
  outage: { label: 'Outage', about: 'A famous failure, its cause and the fix that followed.' },
  india: { label: 'India-scale exercise', about: 'Everyday apps to design; taught as an exercise where no design is published.' },
}

/** Topics a case needs that are in neither the course nor the 150 plan yet: [id, title, part]. */
export const CASE_TOPICS: [string, string, string][] = [
  ['internet-routing-bgp', 'Internet routing (BGP)', 'edge'],
  ['realtime-media', 'Real-time voice and video', 'edge'],
  ['cluster-scheduling', 'Cluster scheduling', 'servers'],
  ['blob-storage', 'Blob and photo storage', 'data'],
  ['social-graph', 'Social graph storage', 'data'],
  ['testing-distributed', 'Testing distributed systems', 'agree'],
]

export interface Case {
  kind: CaseKind
  company: string
  system: string
  year: string
  source: string
  /** The topic it belongs to: built, in the 150 plan, or one of CASE_TOPICS. */
  topic: string
  teaches: string
}

type Row = [kind: CaseKind, company: string, system: string, year: string, source: string, topic: string, teaches: string]

const ROWS: Row[] = [
  ['how', 'Google', 'Bigtable', '2006', 'Bigtable: A Distributed Storage System for Structured Data (OSDI 2006)', 'storage-engines', 'Tablets, SSTables and a memtable: the LSM idea at Google scale, and the ancestor of HBase and Cassandra.'],
  ['how', 'Google', 'GFS', '2003', 'The Google File System (SOSP 2003)', 'replication', 'One master for metadata, chunks of 64 MB replicated three times on cheap disks that fail daily.'],
  ['how', 'Google', 'MapReduce', '2004', 'MapReduce: Simplified Data Processing on Large Clusters (OSDI 2004)', 'batch-processing', 'Split work, run it next to the data, shuffle by key, reduce. A slow machine is beaten by a backup task.'],
  ['how', 'Google', 'Spanner', '2012', "Spanner: Google's Globally-Distributed Database (OSDI 2012)", 'multi-region', "Transactions across continents using Paxos groups and TrueTime's uncertainty window."],
  ['how', 'Google', 'Borg', '2015', 'Large-scale cluster management at Google with Borg (EuroSys 2015)', 'cluster-scheduling', 'One scheduler packs production jobs and batch work onto the same machines; the ancestor of Kubernetes.'],
  ['how', 'Google', 'PageRank and the first crawler', '1998', 'The Anatomy of a Large-Scale Hypertextual Web Search Engine (WWW7, 1998)', 'design-web-crawler', 'Crawl, index, rank: a page is important if important pages link to it.'],
  ['how', 'Google', 'Docs collaboration (OT)', '2010', "Google Drive blog: What's different about the new Google Docs (2010)", 'design-collab-editing', "Operational transformation: two people type at once, the server orders edits and each client transforms the other's."],
  ['how', 'Google', 'Monarch', '2020', "Monarch: Google's Planet-Scale In-Memory Time Series Database (VLDB 2020)", 'observability', 'Metrics kept close to where they are made, with queries fanned out across zones.'],
  ['how', 'Amazon', 'Aurora', '2017', 'Amazon Aurora: Design Considerations for High Throughput Cloud-Native Relational Databases (SIGMOD 2017)', 'replication', '"The log is the database": only redo log records cross the network; storage rebuilds pages itself.'],
  ['how', 'Amazon', 'DynamoDB', '2022', 'Amazon DynamoDB: A Scalable, Predictably Performant, and Fully Managed NoSQL Database Service (USENIX ATC 2022)', 'sharding', 'Partitions split as they grow; admission control keeps one hot partition from hurting others.'],
  ['how', 'Amazon', 'S3 ShardStore', '2021', 'Using Lightweight Formal Methods to Validate a Key-Value Storage Node in Amazon S3 (SOSP 2021)', 'testing-distributed', 'How S3 checks a storage node is correct: a reference model and millions of generated tests, including crashes.'],
  ['how', 'Amazon', 'Shuffle sharding', '2019', "Amazon Builders' Library: Workload isolation using shuffle-sharding", 'cell-based-architecture', 'Give each customer a random pair of workers; one bad customer can only break the few who share both.'],
  ['how', 'Facebook', 'TAO', '2013', "TAO: Facebook's Distributed Data Store for the Social Graph (USENIX ATC 2013)", 'social-graph', 'Objects and associations (likes, friends) cached in a graph-aware layer over MySQL.'],
  ['how', 'Facebook', 'Haystack', '2010', "Finding a needle in Haystack: Facebook's photo storage (OSDI 2010)", 'blob-storage', 'Billions of small files packed into big volumes so a read is one disk seek, not three.'],
  ['how', 'Apple / Snowflake', 'FoundationDB', '2021', 'FoundationDB: A Distributed Unbundled Transactional Key Value Store (SIGMOD 2021)', 'testing-distributed', 'Deterministic simulation: the whole cluster runs in one thread with faults injected, so any bug can be replayed.'],
  ['how', 'Twitter', 'Snowflake IDs', '2010', 'Twitter Engineering blog: Announcing Snowflake (2010)', 'unique-ids', '64-bit IDs from time, machine and a counter: sortable by time, made without coordination.'],
  ['how', 'Instagram', 'Sharded IDs in PostgreSQL', '2012', 'Instagram Engineering: Sharding & IDs at Instagram (2012)', 'unique-ids', 'IDs generated inside PostgreSQL per logical shard, with the shard number in the ID.'],
  ['how', 'Twitter', 'Home timeline fan-out', '2013', 'Timelines at Scale (QCon San Francisco 2013)', 'design-news-feed', "Fan-out on write into each follower's cached timeline; accounts with huge followings are merged at read time."],
  ['how', 'Uber', 'H3', '2018', "Uber Engineering: H3, Uber's Hexagonal Hierarchical Spatial Index (2018)", 'design-proximity-service', 'The map cut into hexagons at many sizes, so nearby drivers and surge zones are cheap to find.'],
  ['how', 'Uber', 'Schemaless', '2016', "Uber Engineering: Designing Schemaless, Uber Engineering's Scalable Datastore Using MySQL (2016)", 'sql-nosql', 'An append-only key-value store built on many MySQL shards.'],
  ['how', 'YouTube', 'Vitess', '2010', 'Vitess project history (YouTube, open-sourced; now a CNCF project)', 'sharding', 'A proxy layer that makes many MySQL shards look like one database.'],
  ['how', 'Pinterest', 'MySQL sharding', '2015', 'Pinterest Engineering: Sharding Pinterest: How we scaled our MySQL fleet (2015)', 'sharding', 'IDs that encode the shard, and data that never moves between shards.'],
  ['how', 'Slack', 'Vitess migration', '2020', 'Slack Engineering: Scaling Datastores at Slack with Vitess (2020)', 'sharding', 'Moving from one shard per workspace to sharding by other keys, live.'],
  ['how', 'Figma', 'Horizontal sharding of PostgreSQL', '2024', "Figma Blog: How Figma's databases team lived to tell the scale (2024)", 'sharding', 'Sharding PostgreSQL tables behind a query proxy, with logical sharding before physical.'],
  ['how', 'GitHub', 'Spokes (DGit)', '2016', 'GitHub Engineering: Introducing DGit (2016), later renamed Spokes', 'replication', 'Every Git repository kept on three servers, with writes applied to all three.'],
  ['how', 'Dropbox', 'Magic Pocket', '2016', 'Dropbox Tech Blog: Inside the Magic Pocket (2016)', 'blob-storage', "Dropbox's own exabyte-scale block storage after leaving S3, with erasure coding."],
  ['how', 'Dropbox', 'Nucleus sync engine', '2020', 'Dropbox Tech Blog: Rewriting the heart of our sync engine (2020)', 'design-file-sync', 'Three trees (local, remote, last synced) and a planner that makes them agree.'],
  ['how', 'WhatsApp', 'Two million connections per server', '2012', 'WhatsApp blog: 1 million is so 2011 (2012)', 'realtime-websockets', 'Erlang and FreeBSD tuned to hold over two million open connections on one machine.'],
  ['how', 'Discord', 'Voice for millions', '2018', 'Discord Blog: How Discord Handles Two and Half Million Concurrent Voice Users using WebRTC (2018)', 'realtime-media', 'Selective forwarding units relay voice; nobody mixes audio, servers only forward packets.'],
  ['how', 'LinkedIn', 'Real-time presence', '2018', "LinkedIn Engineering: Now You See Me, Now You Don't: LinkedIn's Real-Time Presence Platform (2018)", 'realtime-websockets', 'Heartbeats every few seconds and delayed "offline" to avoid flapping green dots.'],
  ['how', 'Shopify', 'Pods for flash sales', '2018', 'Shopify engineering talks on pods and flash sales (2017–2018)', 'cell-based-architecture', 'Shops grouped into isolated pods, each with its own databases, so one flash sale cannot sink the rest.'],
  ['how', 'LMAX', 'Exchange matching engine', '2011', 'Martin Fowler: The LMAX Architecture (2011)', 'design-stock-exchange', 'One thread, all in memory, events journaled first: millions of orders a second without locks.'],
  ['how', 'Airbnb', 'Avoiding double payments', '2019', 'Airbnb Engineering: Avoiding Double Payments in a Distributed Payments System (2019)', 'idempotency', 'An idempotency library with pre-RPC, RPC and post-RPC phases.'],
  ['how', 'Niantic + Google Cloud', 'Pokémon GO launch', '2016', 'Google Cloud Blog: Bringing Pokémon GO to life on Google Cloud (2016)', 'capacity-autoscaling', 'Traffic reached about 50 times the planned target; the cluster grew while the game ran.'],
  ['outage', 'Facebook', 'The day Facebook left the internet', '2021', 'Engineering at Meta: More details about the October 4 outage (2021)', 'internet-routing-bgp', "A maintenance command withdrew the routes to Facebook's data centres; its DNS servers then withdrew themselves too."],
  ['outage', 'Cloudflare', 'One regular expression', '2019', 'Cloudflare Blog: Details of the Cloudflare outage on July 2, 2019', 'safe-deploys', 'A firewall rule with a backtracking regex pushed everywhere at once took CPUs to 100%.'],
  ['outage', 'Amazon Web Services', 'Kinesis in us-east-1', '2020', 'AWS: Summary of the Amazon Kinesis Event in the Northern Virginia (US-EAST-1) Region (November 25, 2020)', 'capacity-autoscaling', "Adding servers pushed each front-end server past the operating system's thread limit."],
  ['outage', 'Amazon Web Services', 'DynamoDB DNS in us-east-1', '2025', 'AWS: Summary of the Amazon DynamoDB Service Disruption in the Northern Virginia (US-EAST-1) Region (October 2025)', 'dns', "A race between two DNS automation workers left DynamoDB's endpoint with an empty record, and much of the region followed."],
  ['outage', 'GitHub', '43 seconds of partition', '2018', 'GitHub Blog: October 21 post-incident analysis (2018)', 'health-checks-failover', 'A 43-second network break made MySQL fail over across the country; recovering took about a day.'],
  ['outage', 'Slack', 'The first workday of 2021', '2021', "Slack Engineering: Slack's Outage on January 4th 2021", 'capacity-autoscaling', "Everyone came back at once; a network gateway between Slack's systems did not scale fast enough."],
  ['outage', 'Google Cloud', 'A policy without a flag', '2025', 'Google Cloud: Service disruption incident report (June 12, 2025)', 'safe-deploys', 'New code shipped without a feature flag crashed on a blank policy field everywhere; restarts then stampeded.'],
  ['outage', 'Knight Capital', '45 minutes of old code', '2012', 'SEC order on Knight Capital Americas (2013)', 'safe-deploys', 'A deploy missed one of eight servers; a reused flag woke old code that traded about $440 million away.'],
  ['outage', 'CrowdStrike', 'One content update', '2024', 'CrowdStrike: Preliminary Post Incident Review (July 19, 2024)', 'safe-deploys', 'A content file sent to every machine at once crashed about 8.5 million Windows computers.'],
  ['outage', 'Ticketmaster', 'Eras Tour presale', '2022', 'Ticketmaster statement on the Taylor Swift presale (November 2022)', 'design-flash-sale', 'About 3.5 billion system requests, four times the previous peak, many from bots.'],
  ['india', 'NPCI', 'UPI payment', 'today', 'NPCI UPI procedural guidelines and technical specifications (public)', 'design-payment-system', 'Pay a VPA in two seconds: your app, its bank (PSP), the NPCI switch, the payer bank and the payee bank, with reversals when a leg times out.'],
  ['india', 'UIDAI', 'Aadhaar authentication', 'today', 'UIDAI: Aadhaar Technology and Architecture (public document, 2014)', 'authn-authz', 'Verify one person among over a billion in about a second, with biometrics and one-time passwords.'],
  ['india', 'IRCTC', 'Tatkal booking at 10 AM', 'exercise', 'Design exercise: no public architecture document', 'design-flash-sale', 'Millions arrive in the same minute for few seats: waiting rooms, seat locks, fairness and bots.'],
  ['india', 'Disney+ Hotstar / JioCinema', 'IPL live streaming', 'exercise', "Engineers' public talks on cricket-scale streaming (Hotstar, 2019 onward)", 'capacity-autoscaling', 'Tens of millions watch one match; servers are scaled before the toss because autoscaling is too slow.'],
  ['india', 'Flipkart / Amazon India', 'Festival sale at midnight', 'exercise', 'Design exercise based on the publicly visible sale', 'design-flash-sale', 'Inventory that must never oversell, while traffic is many times normal for a few hours.'],
  ['india', 'Swiggy / Zomato', 'Assign a delivery partner', 'exercise', 'Design exercise; both publish engineering blogs worth reading first', 'design-proximity-service', 'Match orders to riders by distance and time to prepare, and update the ETA live.'],
  ['india', 'BookMyShow', 'Pick your seats', 'exercise', 'Design exercise based on the publicly visible app', 'transactions-locks', 'Two people tap the same seat: hold it for a few minutes, release it if unpaid.'],
  ['india', 'Zerodha / NSE', 'Market opens at 9:15', 'exercise', 'Design exercise; read the LMAX case for the matching engine', 'design-stock-exchange', 'Orders queue before the open, then the exchange matches them in strict order.'],
  ['india', 'Paytm / PhonePe', 'Send a notification to everyone', 'exercise', 'Design exercise', 'design-notifications', 'Push a cashback offer to 100 million phones without melting the push providers or annoying users.'],
  ['india', 'Ola / Uber India', 'Surge pricing', 'exercise', "Design exercise; read Uber's H3 case first", 'stream-processing', 'Count riders and drivers per area every minute and price the gap.'],
]

export const CASES: Case[] = ROWS.map(([kind, company, system, year, source, topic, teaches]) => ({ kind, company, system, year, source, topic: systemDesignLessonId(topic), teaches }))
