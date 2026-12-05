## Overview

Azure Blob Storage keeps each block blob in an access tier: Hot, Cool, Cold or Archive. Hot, Cool and Cold are online and return the first byte in milliseconds; Archive is offline, and a blob there must be rehydrated to an online tier before anyone can read it, which can take hours. Cooler tiers also have a minimum retention period. Here an invoice app keeps one scanned invoice per blob, a lifecycle rule moves invoices by days since they were last modified, and an auditor asks for one invoice on the day you choose. You pick the rule, the day and how to rehydrate, and see how long the auditor waits, the early deletion days charged and whether the rule archives the invoice again. This lesson teaches time and availability, not prices.

## How it works

- **Three online tiers and one offline:** Hot, Cool and Cold are online tiers with a time to first byte of milliseconds and the same durability and throughput. Cool and Cold have slightly lower availability, 99% against 99.9% for Hot. Archive is offline, with a latency of hours.
- **Each cooler tier has a minimum:** data should stay in Cool for at least 30 days, Cold 90 and Archive 180. A blob deleted, overwritten or moved to another tier sooner is charged an early deletion fee for the days left: an archived blob moved out after 30 days is charged 150 more days.
- **Archived blobs must be rehydrated:** an archived blob cannot be read or modified, though its metadata can still be listed. To read it you rehydrate it to Hot, Cool or Cold, either by changing its tier with Set Blob Tier or by copying it to a new online blob with Copy Blob, which leaves the source in Archive and so avoids the early deletion fee.
- **Rehydration priority sets the wait:** Standard priority, the default, may take up to 15 hours for a blob under 10 GB; High priority may finish in under an hour and costs more. Priority retrieval is limited to 10 GiB an hour per storage account, so bulk restores take longer.
- **Lifecycle rules move blobs by age:** a lifecycle policy moves blobs to cooler tiers when days since modification, creation or last access pass a threshold, and can delete them. Azure runs it once a day, and a new or changed policy can take up to 24 hours to start. A policy cannot rehydrate an archived blob.
- **A rehydrated blob can be archived again:** rehydrating does not change a blob's last modified time. A tierToArchive rule on days since modification still matches it, so the next run archives it again. Adding daysAfterLastTierChangeGreaterThan to that action, or rehydrating with a copy, prevents it.

## Try it

1. Press play at the defaults: Cool 30, Archive 90, read on day 120, Set Blob Tier with Standard priority. **Rehydration wait** reads 15 h and **Early deletion days** 150.
2. Set **Rehydrate with** to Set Blob Tier, High. **Rehydration wait** reads 1 h; **Early deletion days** is still 150.
3. Set **Rehydrate with** to Copy Blob, High. **Early deletion days** reads 0, **Re-archived** no and **Blobs stored** 2.
4. Set **Lifecycle rule** to Cool 30, Cold 90. **Tier when read** reads Cold and **Rehydration wait** 0 h.

## Sources

- [Access tiers for blob data (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/storage/blobs/access-tiers-overview): Hot, Cool and Cold online with millisecond latency, Archive offline with latency of hours; minimum retention of 30, 90 and 180 days and the prorated early deletion charge; availability 99.9% and 99%; archived blobs cannot be read until rehydrated
- [Blob rehydration from the archive tier (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/storage/blobs/archive-rehydrate-overview): Set Blob Tier or Copy Blob; Standard priority up to 15 hours and High priority under one hour for objects under 10 GB; 10 GiB an hour per account for priority retrieval; a copy avoids early deletion; rehydration keeps the last modified time; the BlobTierChanged event
- [Azure Blob Storage lifecycle management overview (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/storage/blobs/lifecycle-management-overview): rule conditions on creation, last modified and last accessed time; up to 24 hours for policy changes to take effect; policies cannot rehydrate
- [Azure Blob Storage lifecycle management policy structure (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/storage/blobs/lifecycle-management-policy-structure): tierToCool, tierToCold, tierToArchive, enableAutoTierToHotFromCool and delete; run conditions including daysAfterLastTierChangeGreaterThan; access time tracking
- [Lifecycle management policies that transition blobs between tiers (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/storage/blobs/lifecycle-management-policy-access-tiers): the 30-day Cool and 90-day Archive example; moving blobs back to Hot on access, at most once in 30 days
- [Rehydrate an archived blob to an online tier (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/storage/blobs/archive-rehydrate-to-online-tier): az storage blob set-tier and az storage blob copy start with a target tier and --rehydrate-priority
