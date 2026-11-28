import type { LucideIcon } from 'lucide-react'
import { siAirbnb, siAndroid, siAnsible, siApacheairflow, siApachecassandra, siApachecloudstack, siApachekafka, siApachelucene, siApachepulsar, siApachespark, siApple, siArgo, siBookmyshow, siCaddy, siCeph, siCilium, siClickhouse, siCloudflare, siCockroachlabs, siContainerd, siDiscord, siDocker, siDropbox, siDuckdb, siElasticsearch, siEnvoyproxy, siEtcd, siFigma, siFlux, siGit, siGitea, siGithub, siGoogle, siGooglecloud, siGrafana, siHaproxy, siHarbor, siHomeassistant, siInstagram, siIos, siIstio, siJaeger, siJenkins, siK3s, siKeycloak, siKubernetes, siLetsencrypt, siLinux, siMariadb, siMeta, siMicropython, siMinio, siMongodb, siMysql, siNatsdotio, siNginx, siNodered, siNomad, siOpenbao, siOpencontainersinitiative, siOpensearch, siOpenstack, siOpentelemetry, siOpentofu, siOpenzfs, siPaytm, siPinterest, siPodman, siPostgresql, siPrometheus, siPulumi, siPytorch, siQemu, siRabbitmq, siRay, siRedis, siRiscv, siRocksdb, siShopify, siSqlite, siSwiggy, siTekton, siTemporal, siTerraform, siTicketmaster, siTidb, siTraefikproxy, siUber, siWhatsapp, siWireguard, siX, siYoutube, siZerodha } from 'simple-icons'

/**
 * A logo tile in the same style as the stage's product icons (TechIcon, .tech-icon): the brand's colour behind its
 * glyph. Where a project or company has no logo in simple-icons, a quiet tile with a plain icon, or its initial.
 */
type Icon = { path: string; hex: string; title: string }

const S: Record<string, Icon> = { siAirbnb, siAndroid, siAnsible, siApacheairflow, siApachecassandra, siApachecloudstack, siApachekafka, siApachelucene, siApachepulsar, siApachespark, siApple, siArgo, siBookmyshow, siCaddy, siCeph, siCilium, siClickhouse, siCloudflare, siCockroachlabs, siContainerd, siDiscord, siDocker, siDropbox, siDuckdb, siElasticsearch, siEnvoyproxy, siEtcd, siFigma, siFlux, siGit, siGitea, siGithub, siGoogle, siGooglecloud, siGrafana, siHaproxy, siHarbor, siHomeassistant, siInstagram, siIos, siIstio, siJaeger, siJenkins, siK3s, siKeycloak, siKubernetes, siLetsencrypt, siLinux, siMariadb, siMeta, siMicropython, siMinio, siMongodb, siMysql, siNatsdotio, siNginx, siNodered, siNomad, siOpenbao, siOpencontainersinitiative, siOpensearch, siOpenstack, siOpentelemetry, siOpentofu, siOpenzfs, siPaytm, siPinterest, siPodman, siPostgresql, siPrometheus, siPulumi, siPytorch, siQemu, siRabbitmq, siRay, siRedis, siRiscv, siRocksdb, siShopify, siSqlite, siSwiggy, siTekton, siTemporal, siTerraform, siTicketmaster, siTidb, siTraefikproxy, siUber, siWhatsapp, siWireguard, siX, siYoutube, siZerodha }
const pick = (key: string): Icon | undefined => S[key] ?? OLD[key]

/**
 * Logos simple-icons no longer ships (removed at the owners' request in v8): taken from simple-icons 7.21.0 (CC0),
 * used only to name the provider's subject. Check each owner's brand guidelines before using them anywhere else.
 */
const OLD: Record<string, Icon> = {
  siAmazonaws: { title: 'Amazon AWS', hex: '232F3E', path: 'M6.763 10.036c0 .296.032.535.088.71.064.176.144.368.256.576.04.063.056.127.056.183 0 .08-.048.16-.152.24l-.503.335a.383.383 0 0 1-.208.072c-.08 0-.16-.04-.239-.112a2.47 2.47 0 0 1-.287-.375 6.18 6.18 0 0 1-.248-.471c-.622.734-1.405 1.101-2.347 1.101-.67 0-1.205-.191-1.596-.574-.391-.384-.59-.894-.59-1.533 0-.678.239-1.23.726-1.644.487-.415 1.133-.623 1.955-.623.272 0 .551.024.846.064.296.04.6.104.918.176v-.583c0-.607-.127-1.03-.375-1.277-.255-.248-.686-.367-1.3-.367-.28 0-.568.031-.863.103-.295.072-.583.16-.862.272a2.287 2.287 0 0 1-.28.104.488.488 0 0 1-.127.023c-.112 0-.168-.08-.168-.247v-.391c0-.128.016-.224.056-.28a.597.597 0 0 1 .224-.167c.279-.144.614-.264 1.005-.36a4.84 4.84 0 0 1 1.246-.151c.95 0 1.644.216 2.091.647.439.43.662 1.085.662 1.963v2.586zm-3.24 1.214c.263 0 .534-.048.822-.144.287-.096.543-.271.758-.51.128-.152.224-.32.272-.512.047-.191.08-.423.08-.694v-.335a6.66 6.66 0 0 0-.735-.136 6.02 6.02 0 0 0-.75-.048c-.535 0-.926.104-1.19.32-.263.215-.39.518-.39.917 0 .375.095.655.295.846.191.2.47.296.838.296zm6.41.862c-.144 0-.24-.024-.304-.08-.064-.048-.12-.16-.168-.311L7.586 5.55a1.398 1.398 0 0 1-.072-.32c0-.128.064-.2.191-.2h.783c.151 0 .255.025.31.08.065.048.113.16.16.312l1.342 5.284 1.245-5.284c.04-.16.088-.264.151-.312a.549.549 0 0 1 .32-.08h.638c.152 0 .256.025.32.08.063.048.12.16.151.312l1.261 5.348 1.381-5.348c.048-.16.104-.264.16-.312a.52.52 0 0 1 .311-.08h.743c.127 0 .2.065.2.2 0 .04-.009.08-.017.128a1.137 1.137 0 0 1-.056.2l-1.923 6.17c-.048.16-.104.263-.168.311a.51.51 0 0 1-.303.08h-.687c-.151 0-.255-.024-.32-.08-.063-.056-.119-.16-.15-.32l-1.238-5.148-1.23 5.14c-.04.16-.087.264-.15.32-.065.056-.177.08-.32.08zm10.256.215c-.415 0-.83-.048-1.229-.143-.399-.096-.71-.2-.918-.32-.128-.071-.215-.151-.247-.223a.563.563 0 0 1-.048-.224v-.407c0-.167.064-.247.183-.247.048 0 .096.008.144.024.048.016.12.048.2.08.271.12.566.215.878.279.319.064.63.096.95.096.502 0 .894-.088 1.165-.264a.86.86 0 0 0 .415-.758.777.777 0 0 0-.215-.559c-.144-.151-.416-.287-.807-.415l-1.157-.36c-.583-.183-1.014-.454-1.277-.813a1.902 1.902 0 0 1-.4-1.158c0-.335.073-.63.216-.886.144-.255.335-.479.575-.654.24-.184.51-.32.83-.415.32-.096.655-.136 1.006-.136.175 0 .359.008.535.032.183.024.35.056.518.088.16.04.312.08.455.127.144.048.256.096.336.144a.69.69 0 0 1 .24.2.43.43 0 0 1 .071.263v.375c0 .168-.064.256-.184.256a.83.83 0 0 1-.303-.096 3.652 3.652 0 0 0-1.532-.311c-.455 0-.815.071-1.062.223-.248.152-.375.383-.375.71 0 .224.08.416.24.567.159.152.454.304.877.44l1.134.358c.574.184.99.44 1.237.767.247.327.367.702.367 1.117 0 .343-.072.655-.207.926-.144.272-.336.511-.583.703-.248.2-.543.343-.886.447-.36.111-.734.167-1.142.167zM21.698 16.207c-2.626 1.94-6.442 2.969-9.722 2.969-4.598 0-8.74-1.7-11.87-4.526-.247-.223-.024-.527.272-.351 3.384 1.963 7.559 3.153 11.877 3.153 2.914 0 6.114-.607 9.06-1.852.439-.2.814.287.383.607zM22.792 14.961c-.336-.43-2.22-.207-3.074-.103-.255.032-.295-.192-.063-.36 1.5-1.053 3.967-.75 4.254-.399.287.36-.08 2.826-1.485 4.007-.215.184-.423.088-.327-.151.32-.79 1.03-2.57.695-2.994z' },
  siMicrosoftazure: { title: 'Microsoft Azure', hex: '0078D4', path: 'M22.379 23.343a1.62 1.62 0 0 0 1.536-2.14v.002L17.35 1.76A1.62 1.62 0 0 0 15.816.657H8.184A1.62 1.62 0 0 0 6.65 1.76L.086 21.204a1.62 1.62 0 0 0 1.536 2.139h4.741a1.62 1.62 0 0 0 1.535-1.103l.977-2.892 4.947 3.675c.28.208.618.32.966.32m-3.084-12.531 3.624 10.739a.54.54 0 0 1-.51.713v-.001h-.03a.54.54 0 0 1-.322-.106l-9.287-6.9h4.853m6.313 7.006c.116-.326.13-.694.007-1.058L9.79 1.76a1.722 1.722 0 0 0-.007-.02h6.034a.54.54 0 0 1 .512.366l6.562 19.445a.54.54 0 0 1-.338.684' },
}

/** Projects, subjects and companies by name, to the simple-icons key of their logo. */
const LOGOS: Record<string, string> = {
  // Subjects
  git: 'siGit', linux: 'siLinux', containers: 'siDocker', postgresql: 'siPostgresql', redis: 'siRedis', kubernetes: 'siKubernetes',
  terraform: 'siOpentofu', gcp: 'siGooglecloud', aws: 'siAmazonaws', azure: 'siMicrosoftazure', 'aws-lab': 'siAmazonaws', 'Amazon Web Services': 'siAmazonaws', ansible: 'siAnsible', kafka: 'siApachekafka', android: 'siAndroid', nginx: 'siNginx', argocd: 'siArgo', prometheus: 'siPrometheus', opentelemetry: 'siOpentelemetry', envoy: 'siEnvoyproxy', opensearch: 'siOpensearch', identity: 'siKeycloak', sqlite: 'siSqlite', rocksdb: 'siRocksdb', cassandra: 'siApachecassandra', mysql: 'siMysql', analytics: 'siClickhouse', ceph: 'siCeph', virtualisation: 'siQemu', ebpf: 'siCilium', dataproc: 'siApachespark', temporal: 'siTemporal', openstack: 'siOpenstack', pytorch: 'siPytorch', ray: 'siRay',
  // Projects on the shelf
  PicoRV32: 'siRiscv', MicroPython: 'siMicropython', 'Home Assistant': 'siHomeassistant', 'Node-RED': 'siNodered', 'Linux kernel': 'siLinux',
  'QEMU + KVM': 'siQemu', OpenZFS: 'siOpenzfs', Git: 'siGit', Gitea: 'siGitea', NATS: 'siNatsdotio', Traefik: 'siTraefikproxy', OpenBao: 'siOpenbao', runc: 'siOpencontainersinitiative', 'ios-app': 'siIos', 'android-app': 'siAndroid', docker: 'siDocker', 'gcp-lab': 'siGooglecloud', SQLite: 'siSqlite', PostgreSQL: 'siPostgresql', MySQL: 'siMysql',
  MariaDB: 'siMariadb', RocksDB: 'siRocksdb', DuckDB: 'siDuckdb', ClickHouse: 'siClickhouse', 'Apache Cassandra': 'siApachecassandra',
  'TiDB + TiKV': 'siTidb', etcd: 'siEtcd', MongoDB: 'siMongodb', CockroachDB: 'siCockroachlabs', 'Redis 8': 'siRedis', 'Apache Kafka': 'siApachekafka',
  RabbitMQ: 'siRabbitmq', 'Apache Pulsar': 'siApachepulsar', 'Apache Lucene': 'siApachelucene', OpenSearch: 'siOpensearch',
  Elasticsearch: 'siElasticsearch', Ceph: 'siCeph', MinIO: 'siMinio', containerd: 'siContainerd', 'Moby (Docker Engine)': 'siDocker', Podman: 'siPodman',
  Harbor: 'siHarbor', Kubernetes: 'siKubernetes', k3s: 'siK3s', Nomad: 'siNomad', NGINX: 'siNginx', HAProxy: 'siHaproxy', Envoy: 'siEnvoyproxy',
  Caddy: 'siCaddy', Cilium: 'siCilium', WireGuard: 'siWireguard', Istio: 'siIstio', OpenTofu: 'siOpentofu', Terraform: 'siTerraform', Ansible: 'siAnsible',
  Pulumi: 'siPulumi', 'Argo CD': 'siArgo', Flux: 'siFlux', Jenkins: 'siJenkins', Tekton: 'siTekton', Prometheus: 'siPrometheus',
  OpenTelemetry: 'siOpentelemetry', Jaeger: 'siJaeger', Grafana: 'siGrafana', Keycloak: 'siKeycloak', Boulder: 'siLetsencrypt', Temporal: 'siTemporal',
  'Apache Airflow': 'siApacheairflow', OpenStack: 'siOpenstack', 'Apache CloudStack': 'siApachecloudstack',
  // Companies in the casebook
  Google: 'siGoogle', Facebook: 'siMeta', 'Apple / Snowflake': 'siApple', Twitter: 'siX', Instagram: 'siInstagram', Uber: 'siUber', YouTube: 'siYoutube',
  Pinterest: 'siPinterest', Figma: 'siFigma', GitHub: 'siGithub', Dropbox: 'siDropbox', WhatsApp: 'siWhatsapp', Discord: 'siDiscord', Shopify: 'siShopify',
  Airbnb: 'siAirbnb', 'Niantic + Google Cloud': 'siGooglecloud', Cloudflare: 'siCloudflare', 'Google Cloud': 'siGooglecloud', Ticketmaster: 'siTicketmaster',
  'Swiggy / Zomato': 'siSwiggy', BookMyShow: 'siBookmyshow', 'Zerodha / NSE': 'siZerodha', 'Paytm / PhonePe': 'siPaytm', 'Ola / Uber India': 'siUber',
}

/** Light brand colours need a dark glyph to stay readable (the same rule as engine/tech.ts). */
function inkFor(hex: string) {
  const n = parseInt(hex, 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#16202e' : '#ffffff'
}

export const hasLogo = (name: string) => !!(LOGOS[name] && pick(LOGOS[name]!))

export function Logo({ name, fallback: Fallback, size = 32 }: { name: string; fallback?: LucideIcon; size?: number }) {
  const icon = LOGOS[name] ? pick(LOGOS[name]!) : undefined
  if (icon)
    return (
      <span className="tech-icon bts-logo" style={{ width: size, height: size, background: `#${icon.hex}`, borderRadius: size * 0.26 }} role="img" aria-label={name} title={name}>
        <svg viewBox="0 0 24 24" width={size * 0.6} height={size * 0.6} aria-hidden>
          <path d={icon.path} fill={inkFor(icon.hex)} />
        </svg>
      </span>
    )
  return (
    <span className="bts-logo is-plain" style={{ width: size, height: size, borderRadius: size * 0.26 }} aria-hidden>
      {Fallback ? <Fallback size={size * 0.55} strokeWidth={1.7} /> : <b style={{ fontSize: size * 0.45 }}>{name.replace(/^[^A-Za-z0-9]+/, '').charAt(0).toUpperCase()}</b>}
    </span>
  )
}
