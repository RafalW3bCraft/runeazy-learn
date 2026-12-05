## Overview

Cloud Storage keeps objects in buckets, and every object has a storage class: Standard, Nearline, Coldline or Archive. All four answer in milliseconds through the same API; they differ in the price at rest, a minimum storage duration and a fee for reading. Here a backup job writes 1,000 GiB a month to a bucket in Iowa (us-central1), and a lifecycle rule deletes each object at an age you set. You choose the storage class, how long objects are kept and how often they are read back, and see one month's bill. The prices are those on the Cloud Storage pricing page on 5 December 2026; they change and vary by location. The model takes a month as 30 days and leaves out operation charges, network charges and soft delete.

## How it works

- **Four classes behind one API:** Standard, Nearline, Coldline and Archive storage all have low latency with no offline retrieval, and the same tools and APIs. The colder classes have a slightly lower availability: typically 99.9% a month in a region, against 99.99% for Standard.
- **Colder classes cost less at rest:** in Iowa a GiB costs 0.02 USD a month in Standard, 0.01 in Nearline, 0.004 in Coldline and 0.0012 in Archive. 1,000 GiB stored for a month is 20, 10, 4 or 1.20 USD.
- **A minimum storage duration:** Nearline has a minimum of 30 days, Coldline 90 and Archive 365. Delete, replace or rewrite an object sooner and you are charged as if it had stayed. Coldline backups deleted at 30 days pay 4 USD of storage plus 8 USD for the other 60 days.
- **Reading cold data costs a fee:** reading Nearline, Coldline or Archive data costs a retrieval fee of 0.01, 0.02 or 0.05 USD per GiB. 1,000 GiB of Nearline read in full once a month pays 10 USD on top of 10 USD of storage, the same 20 USD as Standard.
- **Lifecycle rules move objects by age:** a SetStorageClass rule moves objects to a colder class at a set age, and a Delete rule removes them. The move is not a rewrite: it costs no early deletion or retrieval fee, and the time already stored counts towards the new minimum.
- **Autoclass moves objects by access:** with Autoclass on, an object starts in Standard, moves to Nearline after 30 days without access and returns to Standard when it is read, with no retrieval or early deletion fees. Nearline is the default terminal class; Archive can be chosen.

## Try it

1. Press play at the defaults: Coldline, deleted at 30 days, never read. **Early deletion charge** reads 8.00 USD and **Monthly bill** 12.00 USD.
2. Set **Storage class** to Nearline. **Early deletion charge** reads 0.00 USD and **Monthly bill** 10.00 USD.
3. Set **Read back** to Once a month. **Retrieval fees** reads 10.00 USD and **Monthly bill** 20.00 USD.
4. Set **Kept for** to 365 days, **Read back** to Weekly while new and **Storage class** to By age. **Monthly bill** reads 76.67 USD.

## Sources

- [Storage classes (Cloud Storage docs)](https://docs.cloud.google.com/storage/docs/storage-classes): the four classes, their minimum storage durations of none, 30, 90 and 365 days, retrieval fees, typical availability, low latency with no offline retrieval, and which access pattern suits each
- [Cloud Storage pricing (Google Cloud)](https://cloud.google.com/storage/pricing): Iowa (us-central1) prices per GiB a month and retrieval fees per GiB, read on 5 December 2026; an object removed before its minimum is charged as if stored for the minimum; when early deletion and retrieval fees do not apply
- [Pricing examples (Cloud Storage docs)](https://cloud.google.com/storage/pricing-examples): the early deletion example, storage for the days stored plus a fee for the days remaining, with a month of 30 days
- [Object Lifecycle Management (Cloud Storage docs)](https://docs.cloud.google.com/storage/docs/lifecycle): rules of one action and conditions; SetStorageClass only to colder classes, not a rewrite, time counts towards the new minimum, one Class A operation per object; Delete; changes take up to 24 hours
- [Autoclass (Cloud Storage docs)](https://docs.cloud.google.com/storage/docs/autoclass): transitions after 30, 90 and 365 days without access, back to Standard on a read, Nearline as the default terminal class, no retrieval or early deletion fees, a management fee, objects under 128 KiB stay in Standard
- [Soft delete overview (Cloud Storage docs)](https://docs.cloud.google.com/storage/docs/soft-delete): soft delete is on by default with a 7-day retention, during which deleted objects still accrue storage charges; this model's bucket has it disabled
