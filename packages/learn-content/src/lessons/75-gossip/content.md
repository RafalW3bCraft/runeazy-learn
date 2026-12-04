## Overview

Gossip spreads information through a cluster the way rumours spread: each node that knows something tells a few random others, who tell a few more. No node needs to talk to every other, yet everyone hears quickly. HashiCorp's memberlist library, used by Consul, Serf and Nomad, works this way: every 200 ms each agent sends its queued updates to GossipNodes random members, and repeats each update a limited number of times. Here one agent learns that a new member joined and gossips the alive message. You change the cluster size, the fanout and the packet loss; four agents are drawn, the rest are counted.

## How it works

- **Rounds and fanout:** each gossip round (200 ms) every agent that knows the update sends it to GossipNodes random agents. With 5 agents and fanout 3, everyone knows after 2 rounds.
- **Logarithmic spread:** the number who know roughly multiplies each round, so 50 agents need 5 rounds and 500 need 7. Ten times the cluster adds only a couple of rounds.
- **Retransmit limit:** each agent sends an update RetransmitMult x ceil(log10(n + 1)) times, 8 for 50 agents, then drops it. The default update costs 288 messages.
- **Loss and redundancy:** random targets mean duplicates, and duplicates survive loss: at 30% loss fanout 3 still reaches all 50 in 7 rounds. At 60% loss with fanout 1 the budget runs out and 1 agent never hears it.
- **Push/pull and failure detection:** a periodic full state exchange with one random agent repairs what gossip missed, and SWIM probing detects failed members, whose suspect and dead messages are gossiped the same way.

## Try it

1. Press play at the defaults: 50 members, fanout 3, no packet loss. Member n1 gossips first, then the agents it told join in and the update floods the cluster. **Rounds to all** reads 5 and **Messages** 288.
2. Set **Members** to 500. Ten times the agents, only 2 more rounds. **Rounds to all** reads 7 and **Retransmits** 12.
3. Set **Members** to 50 and **GossipNodes (fanout)** to 1. The update spreads more slowly, one target per agent per round. **Rounds to all** reads 8 and **Messages** 137.
4. Set **GossipNodes (fanout)** to 3 and **Packet loss** to 30. Some gossip messages are lost, yet every agent still hears the update. **Rounds to all** reads 7 with **Lost msgs** at 79.
5. Set **GossipNodes (fanout)** to 1 and **Packet loss** to 60. Gossip dies out before the whole cluster hears it. **Informed** reads 49 and **Rounds to all** never.

## Sources

- [hashicorp/memberlist README (GitHub)](https://github.com/hashicorp/memberlist): Go library for membership and failure detection by gossip, based on SWIM, with Lifeguard extensions
- [memberlist config.go: DefaultLANConfig (GitHub)](https://github.com/hashicorp/memberlist/blob/master/config.go): GossipInterval 200 ms, GossipNodes 3, RetransmitMult 4, PushPullInterval 30 s over TCP, ProbeInterval 1 s, ProbeTimeout 500 ms, IndirectChecks 3
- [memberlist util.go and state.go (GitHub)](https://github.com/hashicorp/memberlist/blob/master/util.go): retransmit limit RetransmitMult x ceil(log10(n + 1)); gossip packs queued broadcasts into UDP packets for GossipNodes random members
- [go.mod files of hashicorp/serf, hashicorp/consul and hashicorp/nomad (GitHub)](https://github.com/hashicorp/nomad/blob/main/go.mod): Serf, Consul and Nomad depend on memberlist
- [Gossip | Consul | HashiCorp Developer](https://developer.hashicorp.com/consul/docs/architecture/gossip): Consul gossips through Serf, LAN pool per datacenter, WAN pool between datacenters, Lifeguard enhancements
- [Das, Gupta and Motivala, SWIM: Scalable Weakly-consistent Infection-style Process Group Membership Protocol](https://www.cs.cornell.edu/projects/Quicksilver/public_pdfs/SWIM.pdf): randomized probing, suspicion before declaring failure, membership updates piggybacked infection-style
- [Dadgar, Phillips and Currey, Lifeguard: Local Health Awareness for More Accurate Failure Detection (arXiv, 2017)](https://arxiv.org/abs/1707.00788): extensions to SWIM that reduce false failure detections
