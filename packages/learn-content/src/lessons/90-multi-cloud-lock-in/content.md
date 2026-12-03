## Overview

Every cloud makes it easy to arrive. **Lock-in** is the cost of leaving: the data has to be copied out over a network, and any code written against one provider's own services has to be rewritten. This lesson moves three sizes of data, from 50 TB to Dropbox's 500 PB, over links from 10 to 500 Gb/s, and adds provider-specific services, to show which part of an exit takes the time and which part you can plan away from the start.

## How it works

- **Data gravity:** data takes time to move. At a sustained rate, transfer time is size times eight, divided by the link speed: 8 PB over 10 Gb/s takes about 74 days of continuous transfer, 500 PB about 12.7 years.
- **Transfer charges:** clouds charge for data sent out to the internet. AWS gives 100 GB a month free, and since March 2024 waives the charge, as credits on request through support, for customers moving data off AWS.
- **Provider-only services:** services with no equivalent elsewhere tie code to one provider. Every one used must be rewritten or replaced before leaving; this model assumes four engineer-weeks each.
- **Open interfaces:** software built on interfaces many places offer, such as PostgreSQL, the S3 API or Kubernetes, can move with little or no change. Choosing them is the cheapest exit insurance.
- **Hybrid as a step:** leaving need not be all or nothing. Dropbox always ran metadata and web servers in its own data centres and file content on Amazon S3, then moved 90% of the content in-house while keeping AWS where it made sense.
- **An exit is a project:** Dropbox's move took two and a half years, a network that peaked above half a terabit per second, and racks arriving faster than its loading dock could take.

## Try it

1. Press play at the defaults: 8 PB over 10 Gb/s, no provider-only services. **Transfer time** reads 74 days.
2. Set **Sustained link** to 100 Gb/s. **Transfer time** falls to 7.4 days.
3. Set **Data to move** to 500 PB (Dropbox). **Transfer time** reads 463 days and **In years** 1.3.
4. Set **Sustained link** to 500 Gb/s. **Transfer time** falls to 93 days.
5. Set **Provider-only services used** to 5. **Services to rewrite** reads 5 and **Rewrite effort** 20 weeks.
6. Set **Data to move** to 50 TB. **Transfer time** reads 0.2 hours: small data moves in minutes; the rewrite does not shrink.

## Model limits

Transfer runs flat out at the link's full sustained speed, with no protocol overhead, throttling, verification or retries; real migrations also have to keep copying changes made while the bulk transfer runs. Four engineer-weeks per provider-specific service is an illustration, not a measurement. Transfer charges are not priced, and cost, staff and contracts, often the real obstacles, are not modelled.

## Sources

- [Dropbox Tech: Scaling to exabytes and beyond (2016)](https://dropbox.tech/infrastructure/magic-pocket-infrastructure): 500 million signups and 500 PB of user data; hybrid architecture with metadata in Dropbox's data centres and file content on Amazon S3; Magic Pocket, two and a half years; over 90% of user data served in-house; 500 PB goal in six months; peak transfer over half a terabit per second; loading-dock limits; AWS kept for European storage
- [AWS News Blog: Free data transfer out to internet when moving out of AWS (2024)](https://aws.amazon.com/blogs/aws/free-data-transfer-out-to-internet-when-moving-out-of-aws/): 100 GB a month free; free data transfer out for customers moving off AWS, via support, as credits; follows the European Data Act
- [David Heinemeier Hansson: We stand to save $7m over five years from our cloud exit (2023)](https://world.hey.com/dhh/we-stand-to-save-7m-over-five-years-from-our-cloud-exit-53996caa): 8 PB of files in S3, replicated across regions; storage exit planned for 2024
