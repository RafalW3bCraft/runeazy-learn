/** Shared cloud-building lessons and their bounded execution examples. */
export const CLOUD_BUILD_TOPICS = {
  "cloud-build-regions-zones-and-cells": "domains",
  "cloud-build-what-customers-buy": "products",
  "cloud-build-colocation-or-your-own-data-centre": "colo",
  "cloud-build-power-and-cooling": "power",
  "cloud-build-bare-metal-provisioning": "baremetal",
  "cloud-build-a-host-operating-system": "hostos",
  "cloud-build-firmware-and-hardware-failures": "hardware",
  "cloud-build-hypervisors-kvm-and-qemu": "hypervisor",
  "cloud-build-images-and-boot": "images",
  "cloud-build-leaf-spine-and-bgp": "fabric",
  "cloud-build-overlays-vxlan-open-vswitch-and-ovn": "overlay",
  "cloud-build-public-ips-and-nat": "nat",
  "cloud-build-block-storage-with-ceph-rbd": "rbd",
  "cloud-build-erasure-coding": "erasure",
  "cloud-build-snapshots": "snapshot",
  "cloud-build-the-cloud-api": "api",
  "cloud-build-identity-and-access": "iam",
  "cloud-build-quotas-and-limits": "quota",
  "cloud-build-multi-tenancy-and-isolation": "tenant",
  "cloud-build-upgrades-without-downtime": "upgrade",
  "cloud-build-metering-and-billing": "billing",
  "cloud-build-labs-on-demand": "labs"
} as const
export type CloudBuildTopic = keyof typeof CLOUD_BUILD_TOPICS
