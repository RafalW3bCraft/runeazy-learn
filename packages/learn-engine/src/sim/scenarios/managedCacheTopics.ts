/** Managed Redis and Valkey cloud lessons. */
export const MANAGED_CACHE_TOPICS = {
  "redis-cloud-provisioning-valkey-on-demand": "provision",
  "redis-cloud-multi-tenancy": "tenant",
  "redis-cloud-settings-customers-may-change": "settings",
  "redis-cloud-automatic-failover": "sentinel",
  "redis-cloud-resharding-live": "reshard",
  "redis-cloud-backups-and-restore": "backup",
  "redis-cloud-upgrades-without-downtime": "upgrade",
  "redis-cloud-memory-limits-that-hold": "memory",
  "redis-cloud-noisy-neighbours": "noisy",
  "redis-cloud-tls-acls-and-private-networks": "protections",
  "redis-cloud-monitoring-every-cache": "monitor",
  "redis-cloud-metering-memory-and-requests": "billing",
  "redis-cloud-labs-on-demand": "labs"
} as const
export type ManagedCacheTopic = keyof typeof MANAGED_CACHE_TOPICS
