## Overview

A VM image supplies the starting disk contents for a new guest. A cloud needs reliable image distribution, integrity checks, compatible metadata and tenant-safe caching. Fast boot depends on both getting usable bytes and starting the guest correctly.

## How it works

- **Mechanism:** Select an authorized image, obtain its bytes from a cache or download path, verify it, attach the resulting disk and begin guest boot. A local cache can remove download work but cannot justify accepting an invalid artifact. The example permits startup only when verified bytes are available.
- **Worked example:** A VM starts only with valid image bytes that are already cached or can be downloaded. Downloading twelve GiB at an assumed two GiB per second plus four seconds of boot gives ten seconds; a valid cache removes only the six-second download in this example.
- **Operational decisions:** Version images and preserve provenance, architecture and virtual-device compatibility. Keep secrets out of reusable base images and define how images receive security updates. Measure download, disk preparation and guest initialization separately; an image being cached does not make application readiness instantaneous.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
image-id: immutable-image-42
steps: authorize -> fetch-or-cache -> verify -> prepare-disk -> boot
assumed-download: 12 GiB / 2 GiB per second = 6 seconds
assumed-guest-boot: 4 seconds
```

## Try it

1. Press play at the defaults. With Verified image bytes are cached = Off, Image passes verification = On, Image download path works = On, the Bootable VMs reading is 1.
2. Reject the image during verification. With Verified image bytes are cached = Off, Image passes verification = Off, Image download path works = On, the Bootable VMs reading is 0.
3. Use a verified cache during an image-network outage. With Verified image bytes are cached = On, Image passes verification = On, Image download path works = Off, the Bootable VMs reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [OpenStack Glance docs: Glance User Guide](https://docs.openstack.org/glance/latest/user/index.html)
