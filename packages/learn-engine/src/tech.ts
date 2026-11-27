import {
  siMinio,
  siCeph,
  siApacheairflow,
  siSnowflake,
  siApachehadoop,
  siGooglebigquery,
  siLinkerd,
  siApacheparquet,
  siDuckdb,
  siClickhouse,
  siTrino,
  siEventstore,
  siDatabricks,
  siBackblaze,
  siOpenstreetmap,
  siLyft,
  siYelp,
  siGooglemaps,
  siDoordash,
  siTiktok,
  siFoursquare,
  siApachepulsar,
  siNatsdotio,
  siApachedruid,
  siHashicorp,
  siAirbnb,
  siAndroid,
  siApple,
  siApachecassandra,
  siApachekafka,
  siBitly,
  siCelery,
  siCloudflare,
  siCurl,
  siDiscord,
  siDropbox,
  siElasticsearch,
  siEnvoyproxy,
  siEtcd,
  siFigma,
  siFirefox,
  siGitlab,
  siGithub,
  siGo,
  siGoogle,
  siGooglechrome,
  siHaproxy,
  siInstagram,
  siIos,
  siKong,
  siLetsencrypt,
  siMariadb,
  siMeta,
  siMongodb,
  siMysql,
  siNetflix,
  siNginx,
  siNodedotjs,
  siNotion,
  siPinterest,
  siPostgresql,
  siPython,
  siQuad9,
  siRabbitmq,
  siRedis,
  siReddit,
  siSafari,
  siScylladb,
  siShopify,
  siSignal,
  siSpotify,
  siSpring,
  siSqlite,
  siStackoverflow,
  siStripe,
  siTelegram,
  siTwitch,
  siUber,
  siWhatsapp,
  siWikipedia,
  siX,
  siPrometheus,
  siGrafana,
  siOpentelemetry,
  siJaeger,
  siDatadog,
  siKubernetes,
  siDocker,
  siArgo,
  siIstio,
  siConsul,
  siTerraform,
  siGooglecloud,
  siAuth0,
  siOkta,
  siKeycloak,
  siAdyen,
  siPaypal,
  siSquare,
  siOpensearch,
  siAlgolia,
  siCockroachlabs,
  siRocksdb,
  siApacheflink,
  siApachespark,
  siYoutube,
  siSoundcloud,
  siAtlassian,
  siMastodon,
  siRubyonrails,
  siSidekiq,
  siLivekit,
  siDjango,
  siLinux,
} from 'simple-icons'

/**
 * Real products the parts in a scene run. A node in scene.json points here
 * with `"tech": "<id>"`; its label, inspector and 3D logo plate come from this.
 *
 * Logos are the brand glyphs from the `simple-icons` package (CC0 data). The
 * marks themselves belong to their owners and are used only to name the product.
 */
export interface Tech {
  /** Product name as its makers write it. */
  name: string
  /** What the product is, in a few words. */
  about: string
  /** Logo as a 24×24 SVG path. */
  path: string
  /** Brand colour, e.g. "#009639". */
  color: string
  /** Colour to draw the logo in on top of the brand colour. */
  ink: string
  /** Colour to draw the logo in on a white tile: the brand colour, or a dark ink when the brand colour is near white. */
  mark: string
}

/** Light brand colours (JavaScript yellow, Android green) need a dark glyph to stay readable. */
function luminanceOf(hex: string) {
  const n = parseInt(hex, 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function inkFor(hex: string) {
  return luminanceOf(hex) > 0.45 ? '#16202e' : '#ffffff'
}

const t = (icon: { path: string; hex: string }, name: string, about: string): Tech => ({
  name,
  about,
  path: icon.path,
  color: `#${icon.hex}`,
  ink: inkFor(icon.hex),
  mark: luminanceOf(icon.hex) > 0.85 ? '#16202e' : `#${icon.hex}`,
})

export const TECH = {
  // Clients
  chrome: t(siGooglechrome, 'Chrome', 'Web browser'),
  ios: t(siIos, 'iOS app', 'Mobile app'),
  android: t(siAndroid, 'Android app', 'Mobile app'),
  curl: t(siCurl, 'curl', 'Command-line HTTP client'),
  pythonbot: t(siPython, 'Python script', 'Automated client'),
  // The maker's mark on the back of a phone (see Phone in engine/models): not a part's product by itself.
  apple: t(siApple, 'Apple', 'Maker of the iPhone'),
  firefox: t(siFirefox, 'Firefox', 'Web browser'),
  safari: t(siSafari, 'Safari', 'Web browser'),

  // Edge and network
  cloudflare: t(siCloudflare, 'Cloudflare', 'CDN, DNS and edge network'),
  nginx: t(siNginx, 'NGINX', 'Web server, reverse proxy and load balancer'),
  haproxy: t(siHaproxy, 'HAProxy', 'Load balancer and proxy'),
  envoy: t(siEnvoyproxy, 'Envoy', 'Service proxy'),
  kong: t(siKong, 'Kong', 'API gateway'),

  // Application runtimes
  nodejs: t(siNodedotjs, 'Node.js', 'JavaScript runtime for servers'),
  python: t(siPython, 'Python', 'Application runtime'),
  go: t(siGo, 'Go', 'Application runtime'),
  spring: t(siSpring, 'Spring Boot', 'Java application framework'),
  celery: t(siCelery, 'Celery', 'Background job workers'),

  // Data
  redis: t(siRedis, 'Redis', 'In-memory data store, used as a cache'),
  postgresql: t(siPostgresql, 'PostgreSQL', 'Relational database'),
  mysql: t(siMysql, 'MySQL', 'Relational database'),
  mongodb: t(siMongodb, 'MongoDB', 'Document database'),
  cassandra: t(siApachecassandra, 'Cassandra', 'Distributed wide-column database'),
  etcd: t(siEtcd, 'etcd', 'Strongly consistent key-value store'),

  scylladb: t(siScylladb, 'ScyllaDB', 'Distributed wide-column database'),
  sqlite: t(siSqlite, 'SQLite', 'Relational database in a single file'),
  mariadb: t(siMariadb, 'MariaDB', 'Relational database'),

  // Real companies and services, for the Real world step
  google: t(siGoogle, 'Google', 'Google'),
  quad9: t(siQuad9, 'Quad9', 'Public DNS resolver'),
  wikipedia: t(siWikipedia, 'Wikipedia', 'Wikimedia Foundation'),
  netflix: t(siNetflix, 'Netflix', 'Video streaming'),
  github: t(siGithub, 'GitHub', 'Code hosting'),
  discord: t(siDiscord, 'Discord', 'Chat'),
  uber: t(siUber, 'Uber', 'Rides and delivery'),
  meta: t(siMeta, 'Meta', 'Facebook, Instagram, WhatsApp'),
  letsencrypt: t(siLetsencrypt, "Let's Encrypt", 'Free certificate authority'),
  stripe: t(siStripe, 'Stripe', 'Online payments'),
  stackoverflow: t(siStackoverflow, 'Stack Overflow', 'Questions and answers for programmers'),
  bitly: t(siBitly, 'Bitly', 'Link shortener'),
  shopify: t(siShopify, 'Shopify', 'Online shops'),
  instagram: t(siInstagram, 'Instagram', 'Photo sharing'),
  pinterest: t(siPinterest, 'Pinterest', 'Image boards'),
  notion: t(siNotion, 'Notion', 'Notes and documents'),
  reddit: t(siReddit, 'Reddit', 'Discussion boards'),
  figma: t(siFigma, 'Figma', 'Design tool'),
  airbnb: t(siAirbnb, 'Airbnb', 'Home rentals'),
  whatsapp: t(siWhatsapp, 'WhatsApp', 'Messaging'),
  telegram: t(siTelegram, 'Telegram', 'Messaging'),
  signal: t(siSignal, 'Signal', 'Messaging'),
  x: t(siX, 'X', 'Formerly Twitter'),
  dropbox: t(siDropbox, 'Dropbox', 'File storage'),
  spotify: t(siSpotify, 'Spotify', 'Music streaming'),
  twitch: t(siTwitch, 'Twitch', 'Live video'),
  gitlab: t(siGitlab, 'GitLab', 'Code hosting'),
  elasticsearch: t(siElasticsearch, 'Elasticsearch', 'Search engine'),

  // Messaging
  rabbitmq: t(siRabbitmq, 'RabbitMQ', 'Message broker'),
  kafka: t(siApachekafka, 'Kafka', 'Distributed event log'),

  // Operating, security, data at scale
  prometheus: t(siPrometheus, 'Prometheus', 'Metrics database'),
  grafana: t(siGrafana, 'Grafana', 'Dashboards'),
  opentelemetry: t(siOpentelemetry, 'OpenTelemetry', 'Traces, metrics and logs'),
  jaeger: t(siJaeger, 'Jaeger', 'Trace viewer'),
  datadog: t(siDatadog, 'Datadog', 'Monitoring service'),
  kubernetes: t(siKubernetes, 'Kubernetes', 'Container orchestration'),
  docker: t(siDocker, 'Docker', 'Containers'),
  argo: t(siArgo, 'Argo', 'Deploys on Kubernetes'),
  istio: t(siIstio, 'Istio', 'Service mesh'),
  consul: t(siConsul, 'Consul', 'Service discovery'),
  terraform: t(siTerraform, 'Terraform', 'Infrastructure as code'),
  googlecloud: t(siGooglecloud, 'Google Cloud', 'Cloud platform'),
  auth0: t(siAuth0, 'Auth0', 'Login service'),
  okta: t(siOkta, 'Okta', 'Identity provider'),
  keycloak: t(siKeycloak, 'Keycloak', 'Identity server'),
  adyen: t(siAdyen, 'Adyen', 'Payments'),
  paypal: t(siPaypal, 'PayPal', 'Payments'),
  square: t(siSquare, 'Square', 'Payments'),
  opensearch: t(siOpensearch, 'OpenSearch', 'Search engine'),
  algolia: t(siAlgolia, 'Algolia', 'Search service'),
  cockroachdb: t(siCockroachlabs, 'CockroachDB', 'Distributed SQL database'),
  rocksdb: t(siRocksdb, 'RocksDB', 'Embedded key-value store'),
  flink: t(siApacheflink, 'Flink', 'Stream processing'),
  spark: t(siApachespark, 'Spark', 'Batch and stream processing'),
  youtube: t(siYoutube, 'YouTube', 'Video'),
  atlassian: t(siAtlassian, 'Atlassian', 'Team software'),
  soundcloud: t(siSoundcloud, 'SoundCloud', 'Audio sharing'),

  // Added with the eight new topics (storage, data platforms, mesh, places)
  minio: t(siMinio, 'MinIO', 'S3-compatible object storage'),
  ceph: t(siCeph, 'Ceph', 'Distributed object and block storage'),
  airflow: t(siApacheairflow, 'Airflow', 'Workflow scheduler for batch jobs'),
  snowflake: t(siSnowflake, 'Snowflake', 'Cloud data warehouse'),
  hadoop: t(siApachehadoop, 'Hadoop', 'Distributed batch processing (HDFS, MapReduce)'),
  bigquery: t(siGooglebigquery, 'BigQuery', 'Serverless data warehouse'),
  linkerd: t(siLinkerd, 'Linkerd', 'Service mesh'),
  parquet: t(siApacheparquet, 'Parquet', 'Columnar file format'),
  duckdb: t(siDuckdb, 'DuckDB', 'In-process analytical database'),
  clickhouse: t(siClickhouse, 'ClickHouse', 'Columnar analytical database'),
  trino: t(siTrino, 'Trino', 'Distributed SQL query engine'),
  eventstore: t(siEventstore, 'EventStoreDB', 'Database for event sourcing'),
  databricks: t(siDatabricks, 'Databricks', 'Data and AI platform'),
  backblaze: t(siBackblaze, 'Backblaze', 'Cloud object storage'),
  openstreetmap: t(siOpenstreetmap, 'OpenStreetMap', 'Open map data'),
  lyft: t(siLyft, 'Lyft', 'Rides'),
  yelp: t(siYelp, 'Yelp', 'Local business reviews'),
  googlemaps: t(siGooglemaps, 'Google Maps', 'Maps and places'),
  doordash: t(siDoordash, 'DoorDash', 'Food delivery'),
  tiktok: t(siTiktok, 'TikTok', 'Short video'),
  foursquare: t(siFoursquare, 'Foursquare', 'Places data'),
  pulsar: t(siApachepulsar, 'Pulsar', 'Distributed messaging and streaming'),
  nats: t(siNatsdotio, 'NATS', 'Messaging system'),
  druid: t(siApachedruid, 'Druid', 'Real-time analytics database'),
  hashicorp: t(siHashicorp, 'HashiCorp', 'Infrastructure tools'),
  mastodon: t(siMastodon, 'Mastodon', 'Federated social network server'),
  rails: t(siRubyonrails, 'Ruby on Rails', 'Ruby web framework'),
  sidekiq: t(siSidekiq, 'Sidekiq', 'Ruby background job workers'),
  livekit: t(siLivekit, 'LiveKit', 'Open-source WebRTC media server'),
  django: t(siDjango, 'Django', 'Python web framework'),
  linux: t(siLinux, 'Linux', 'Operating system kernel'),
} satisfies Record<string, Tech>

export type TechId = keyof typeof TECH

export const getTech = (id: string | undefined): Tech | undefined =>
  id ? (TECH as Record<string, Tech>)[id] : undefined
