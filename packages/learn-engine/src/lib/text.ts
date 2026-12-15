/** Words that stay in capitals when a label is written in ordinary case. */
const KEEP = new Set(['API', 'DNS', 'CDN', 'US', 'EU', 'DB', 'LB', 'TTL', 'IP', 'AWS', 'ISP', 'HTTP', 'REST', 'TV', 'ID', 'GLB', 'KV', 'OCA', 'SQL', 'ACME', 'CT', 'S3', 'SSE', 'TCP', 'TLS', 'VIP', 'ACK', 'UI', 'OK', 'SLO', 'SLI', 'CDC', 'JWT', 'OIDC', 'SSO', 'PSP', 'CPU', 'LSM', 'WAL', 'SST', 'RPC', 'P99', 'P50', 'HPA', 'CRDT', 'NTP', 'GPS', 'PID', 'CTO', 'EC2', 'FCM', 'XMPP', 'TAO', 'UDB', 'KVM', 'GPU', 'VMM', 'VM', 'AZ', 'NAT', 'RDS', 'VXLAN', 'MTU', 'ICMP', 'BGP', 'ECMP', 'ISRG', 'DST', 'CA', 'MSS', 'SNI', 'HBM', 'IT', 'PUE', 'DGX', 'TTM', 'EBS', 'OS', 'LTS', 'GKE', 'CRE', 'PB', 'TB', 'ML', 'FC', 'GTX', 'GPT-3', 'CBOW', 'MNLI', 'MB', 'GSM8K', 'DPR', 'MMLU', 'NLI', 'BERT', 'LVM', 'ECS', 'EKS', 'VPC', 'CNI', 'XID', 'CLI', 'GIN', 'SNAT', 'VTEP', 'OOM', 'RAM', 'QEMU', 'GRUB', 'BMC', 'PDU', 'UPS', 'HEY', 'ACL', 'OSS', 'RDB', 'DMS', 'KEDA', 'PDB', 'AKS', 'NIC', 'NSG', 'IAM', 'IOPS', 'SQS', 'SNS', 'AOF', 'RESP', 'LZF', 'SDS'])
/** Names that are not written like ordinary words. */
const NAMES: Record<string, string> = {
  APPENDONLYDIR: 'appendonlydir',
  FSYNC: 'fsync',
  JEMALLOC: 'jemalloc',
  QUICKLIST: 'quicklist',
  HASHTABLE: 'hashtable',
  LISTPACK: 'listpack',
  INTSET: 'intset',
  '@IOREDIS/COMMANDS': '@ioredis/commands',
  IOREDIS: 'ioredis',
  LITELLM: 'LiteLLM',
  PGOUTPUT: 'pgoutput',
  WALSENDER: 'walsender',
  PG_RECEIVEWAL: 'pg_receivewal',
  MACHINESET: 'MachineSet',
  MACHINEHEALTHCHECK: 'MachineHealthCheck',
  GARDENLET: 'gardenlet',
  'BACKUP-RESTORE': 'backup-restore',
  'ETCD-EVENTS': 'etcd-events',
  'ETCD-DRUID': 'etcd-druid',
  'ETCD-MAIN-2': 'etcd-main-2',
  'ETCD-MAIN-1': 'etcd-main-1',
  'ETCD-MAIN-0': 'etcd-main-0',
  'ETCD-MAIN': 'etcd-main',
  'KUBE-APISERVER': 'kube-apiserver',
  'OVN-CHASSIS': 'ovn-chassis',
  'OVN-CENTRAL': 'ovn-central',
  'NEUTRON-API': 'neutron-api',
  'OVN-NORTHD': 'ovn-northd',
  PVESTATD: 'pvestatd',
  'USR-B': 'USR-B',
  'USR-A': 'USR-A',
  ELASTICACHE: 'ElastiCache',
  PG_STAT_STATEMENTS: 'pg_stat_statements',
  PGBACKREST: 'pgBackRest',
  PG3: 'pg3',
  PG2: 'pg2',
  PG1: 'pg1',
  CLOUDNATIVEPG: 'CloudNativePG',
  BIGQUERY: 'BigQuery',
  CLOUDFORMATION: 'CloudFormation',
  EVENTBRIDGE: 'EventBridge',
  TIKTOKEN: 'tiktoken',
  'CH/TOKEN': 'ch/token',
  LORA: 'LoRA',
  WIKISQL: 'WikiSQL',
  SAMSUM: 'SAMSum',
  PALM: 'PaLM',
  'BART-LARGE': 'BART-large',
  'PALM-540B': 'PaLM-540B',
  ALFWORLD: 'ALFWorld',
  WEBSHOP: 'WebShop',
  UNIFIEDQA: 'UnifiedQA',
  '40GB': '40GB',
  SHAREGPT: 'ShareGPT',
  VLLM: 'vLLM',
  GPUS: 'GPUs',
  VMS: 'VMs',
  GIB: 'GiB',
  'I/O': 'I/O',
  'HTTP(S)': 'HTTP(S)',
  DCS: 'DCs',
  '1.2M': '1.2M',
  NICS: 'NICs',
  NVLINK: 'NVLink',
  NVSWITCH: 'NVSwitch',
  INFINIBAND: 'InfiniBand',
  'TB/S': 'TB/s',
  CAS: 'CAs',
  OPENSSL: 'OpenSSL',
  CLOUDWATCH: 'CloudWatch',
  IPV4: 'IPv4',
  IPV6: 'IPv6',
  MYSQL: 'MySQL',
  MICROVMS: 'MicroVMs',
  MICROVM: 'MicroVM',
  MICROMANAGER: 'MicroManager',
  RELEASEBOT: 'ReleaseBot',
  SOUNDCLOUD: 'SoundCloud',
  DBLOG: 'DBLog',
  ETCD: 'etcd',
  KUBECTL: 'kubectl',
  MYROCKS: 'MyRocks',
  CHAP: 'ChAP',
  INNODB: 'InnoDB',
  BIGTABLE: 'Bigtable',
  GENSTAGE: 'GenStage',
  OPENTELEMETRY: 'OpenTelemetry',
  OPENSEARCH: 'OpenSearch',
  COCKROACHDB: 'CockroachDB',
  ROCKSDB: 'RocksDB',
  LEVELDB: 'LevelDB',
  PAYPAL: 'PayPal',
  YOUTUBE: 'YouTube',
  FOUNDATIONDB: 'FoundationDB',
  ZOOKEEPER: 'ZooKeeper',
  PG_DUMP: 'pg_dump',
  KEYCLOAK: 'Keycloak',
  TRUETIME: 'TrueTime',
  OAUTH: 'OAuth',
  GRPC: 'gRPC',
  SCYLLADB: 'ScyllaDB',
  GITHUB: 'GitHub',
  LINKEDIN: 'LinkedIn',
  MCROUTER: 'mcrouter',
  HAPROXY: 'HAProxy',
  '(MW-WEB)': '(mw-web)',
  MEDIAWIKI: 'MediaWiki',
  DYNAMODB: 'DynamoDB',
  POSTGRESQL: 'PostgreSQL',
  WEBSOCKET: 'WebSocket',
  WEBSOCKETS: 'WebSockets',
  RABBITMQ: 'RabbitMQ',
  'PUB/SUB': 'Pub/Sub',
  PGBOUNCER: 'PgBouncer',
  PROXYSQL: 'ProxySQL',
  WHATSAPP: 'WhatsApp',
  GITLAB: 'GitLab',
  MONGODB: 'MongoDB',
  MESSAGESTORE: 'MessageStore',
  'WI-FI': 'Wi-Fi',
  CURL: 'curl',
}

/**
 * A part's label in ordinary case: "LOAD BALANCER" → "Load Balancer", "DNS RESOLVER" → "DNS Resolver", "BIT.LY" → "bit.ly".
 * Scene files keep labels in capitals; running text in capitals is tiring to read, so the screen shows this.
 */
/** Whole labels that are a product's own name, written as its makers write it (GitHub's MySQL tool "orchestrator"). */
const WHOLE: Record<string, string> = { ORCHESTRATOR: 'orchestrator' }

export function plain(label: string): string {
  if (WHOLE[label]) return WHOLE[label]
  return label
    .split(' ')
    .map((word) => {
      if (word.length <= 1 || KEEP.has(word)) return word
      if (NAMES[word]) return NAMES[word]
      // The same, inside brackets or before a comma: "(BGP)" stays "(BGP)", "CAS)" becomes "CAs)".
      const [, pre, core, post] = /^(\W*)(.*?)(\W*)$/u.exec(word)!
      if (core !== word && core.length > 1 && KEEP.has(core)) return word
      if (core !== word && NAMES[core]) return pre + NAMES[core] + post
      // A host name is written small: "API.STRIPE.COM" → "api.stripe.com".
      if (/^[A-Z0-9-]+(\.[A-Z0-9-]+)+$/.test(word)) return word.toLowerCase()
      // A name ending such as ".ORG" is written small: ".org".
      if (word.startsWith('.')) return word.toLowerCase()
      // Keep a leading bracket or symbol, capitalise the first letter after it.
      const at = word.search(/\p{L}/u)
      if (at < 0) return word
      return word.slice(0, at) + word[at].toUpperCase() + word.slice(at + 1).toLowerCase()
    })
    .join(' ')
}
