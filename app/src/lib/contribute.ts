/** RunEazy Learn is open source: where a learner can read the code, fix a lesson or help write a coming topic. */
export const REPO_URL = 'https://github.com/runeazy/runeazy-learn'

/** A new "Write a topic" issue on GitHub, filled in with the topic's name and, where there is one, where it lives. */
export function writeTopicHref(topic: string, where?: string): string {
  const params = new URLSearchParams({ template: 'write-topic.yml', title: `Write: ${topic}`, topic })
  if (where) params.set('where', where)
  return `${REPO_URL}/issues/new?${params}`
}
