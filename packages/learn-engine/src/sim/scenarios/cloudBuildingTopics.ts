/** The two "Build a cloud" lessons that still run the shared cloud-building model. */
export const CLOUD_BUILD_TOPICS = {
  "cloud-build-leaf-spine-and-bgp": "fabric",
  "cloud-build-multi-tenancy-and-isolation": "tenant"
} as const
export type CloudBuildTopic = keyof typeof CLOUD_BUILD_TOPICS
