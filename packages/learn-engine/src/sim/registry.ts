import { systemDesignScenario } from './scenarios/systemDesign'
import { SYSTEM_DESIGN_MODELS, type SystemDesignTopic } from './scenarios/systemDesignModels'
import { cacheLearningScenario } from './scenarios/cacheLearning'
import { CACHE_LEARNING_TOPICS } from './scenarios/cacheLearningTopics'
import { cloudBuildingScenario } from './scenarios/cloudBuilding'
import { CLOUD_BUILD_TOPICS } from './scenarios/cloudBuildingTopics'
import { postgresScenario } from './scenarios/postgres'
import { POSTGRES_TOPICS } from './scenarios/postgresTopics'
import { cacheMechanismScenario } from './scenarios/cacheMechanisms'
import { serverOperationScenario } from './scenarios/serverOperations'
import { serverFoundationScenario } from './scenarios/serverFoundations'
import { frontDoorScenario } from './scenarios/frontDoor'
import { webDeliveryScenario } from './scenarios/webDelivery'
import { cloudAIScenario } from './scenarios/cloudAI'
import { computingScenario } from './scenarios/computing'
import { httpMultiplexing, internetRouting } from './scenarios/networkingAdvanced'
import type { Scenario } from './types'
import { clientServer } from './scenarios/clientServer'
import { dns } from './scenarios/dns'
import { loadBalancer } from './scenarios/loadBalancer'
import { caching } from './scenarios/caching'
import { cdn } from './scenarios/cdn'
import { replication } from './scenarios/replication'
import { sharding } from './scenarios/sharding'
import { cap } from './scenarios/cap'
import { messageQueue } from './scenarios/messageQueue'
import { rateLimiting } from './scenarios/rateLimiting'
import { apiGateway } from './scenarios/apiGateway'
import { httpHttps } from './scenarios/httpHttps'
import { apisRest } from './scenarios/apisRest'
import { scaling } from './scenarios/scaling'
import { sqlNosql } from './scenarios/sqlNosql'
import { urlShortener } from './scenarios/urlShortener'
import { indexes } from './scenarios/indexes'
import { transactions } from './scenarios/transactions'
import { timeoutsRetries } from './scenarios/timeoutsRetries'
import { pubSub } from './scenarios/pubSub'
import { realtime } from './scenarios/realtime'
import { healthChecks } from './scenarios/healthChecks'
import { idempotency } from './scenarios/idempotency'
import { chatSystem } from './scenarios/chatSystem'
import { newsFeed } from './scenarios/newsFeed'
import { circuitBreakers } from './scenarios/circuitBreakers'
import { loadShedding } from './scenarios/loadShedding'
import { safeDeploys } from './scenarios/safeDeploys'
import { isolationLevels } from './scenarios/isolationLevels'
import { sagas } from './scenarios/sagas'
import { outboxCdc } from './scenarios/outboxCdc'
import { searchIndexing } from './scenarios/searchIndexing'
import { observability } from './scenarios/observability'
import { slos } from './scenarios/slos'
import { autoscaling } from './scenarios/autoscaling'
import { auth } from './scenarios/auth'
import { paymentSystem } from './scenarios/paymentSystem'
import { consensus } from './scenarios/consensus'
import { clocks } from './scenarios/clocks'
import { leaderElection } from './scenarios/leaderElection'
import { crdts } from './scenarios/crdts'
import { storageEngines } from './scenarios/storageEngines'
import { multiRegion } from './scenarios/multiRegion'
import { backpressure } from './scenarios/backpressure'
import { tailLatency } from './scenarios/tailLatency'
import { streamProcessing } from './scenarios/streamProcessing'
import { chaosEngineering } from './scenarios/chaosEngineering'
import { kvStore } from './scenarios/kvStore'
import { estimation } from './scenarios/estimation'
import { dataModelling } from './scenarios/dataModelling'
import { uniqueIds } from './scenarios/uniqueIds'
import { objectStorage } from './scenarios/objectStorage'
import { eventSourcing } from './scenarios/eventSourcing'
import { batchProcessing } from './scenarios/batchProcessing'
import { cacheInvalidation } from './scenarios/cacheInvalidation'
import { cacheStampede } from './scenarios/cacheStampede'
import { distributedCache } from './scenarios/distributedCache'
import { multiLevelCache } from './scenarios/multiLevelCache'
import { networkingBasics } from './scenarios/networkingBasics'
import { pageLoad } from './scenarios/pageLoad'
import { cookiesSessions } from './scenarios/cookiesSessions'
import { ddosWaf } from './scenarios/ddosWaf'
import { anycastGslb } from './scenarios/anycastGslb'
import { ciCd } from './scenarios/ciCd'
import { infrastructureAsCode } from './scenarios/infrastructureAsCode'
import { alertingOnCall } from './scenarios/alertingOnCall'
import { incidentsPostmortems } from './scenarios/incidentsPostmortems'
import { disasterRecovery } from './scenarios/disasterRecovery'
import { serviceMesh } from './scenarios/serviceMesh'
import { proximity } from './scenarios/proximity'
import { leaderboard } from './scenarios/leaderboard'
import { tcpInternals } from './scenarios/tcp'
import { natScenario } from './scenarios/nat'
import { tlsScenario } from './scenarios/tls'
import { mtuScenario } from './scenarios/mtu'
import { debugScenario } from './scenarios/netdebug'
import { amdahlScenario } from './scenarios/amdahl'
import { cycledScenario } from './scenarios/cycled'
import { ecCycle, ecStats, ecConfig } from './scenarios/ecvault'
import { bqCycle, bqStats, bqConfig } from './scenarios/borgquota'
import { pitrCycle, pitrStats, pitrConfig } from './scenarios/pitr'
import { mvccCycle, mvccStats, mvccConfig } from './scenarios/mvcc'
import { zonesCycle, zonesStats, zonesConfig } from './scenarios/awsZones'
import { iamCycle, iamStats, iamConfig } from './scenarios/awsIam'
import { vpcCycle, vpcStats, vpcConfig } from './scenarios/awsVpc'
import { ec2Cycle, ec2Stats, ec2Config } from './scenarios/awsEc2'
import { asgCycle, asgStats, asgConfig } from './scenarios/awsAsg'
import { lambdaCycle as awsLambdaCycle, lambdaStats as awsLambdaStats, lambdaConfig as awsLambdaConfig } from './scenarios/awsLambda'
import { ecsCycle, ecsStats, ecsConfig } from './scenarios/awsEcs'
import { eksCycle, eksStats, eksConfig } from './scenarios/awsEks'
import { s3Cycle, s3Stats, s3Config } from './scenarios/awsS3'
import { cfrontCycle, cfrontStats, cfrontConfig } from './scenarios/awsCloudfront'
import { kinesisCycle, kinesisStats, kinesisConfig } from './scenarios/awsKinesis'
import { apigwCycle, apigwStats, apigwConfig } from './scenarios/awsApiGateway'
import { cwalarmCycle, cwalarmStats, cwalarmConfig } from './scenarios/awsCloudwatch'
import { sqsCycle, sqsStats, sqsConfig } from './scenarios/awsSqs'
import { rdsCycle, rdsStats, rdsConfig } from './scenarios/awsRds'
import { r53Cycle, r53Stats, r53Config } from './scenarios/awsRoute53'
import { ecacheCycle, ecacheStats, ecacheConfig } from './scenarios/awsElasticache'
import { ebsCycle, ebsStats, ebsConfig } from './scenarios/awsEbs'
import { dynamoCycle, dynamoStats, dynamoConfig } from './scenarios/awsDynamo'
import { cfnCycle, cfnStats, cfnConfig } from './scenarios/awsCloudformation'
import { elbCycle, elbStats, elbConfig } from './scenarios/awsElb'
import { gorgCycle, gorgStats, gorgConfig } from './scenarios/gcpOrg'
import { gzoneCycle, gzoneStats, gzoneConfig } from './scenarios/gcpZones'
import { giamCycle, giamStats, giamConfig } from './scenarios/gcpIam'
import { gvpcCycle, gvpcStats, gvpcConfig } from './scenarios/gcpVpc'
import { gceCycle, gceStats, gceConfig } from './scenarios/gcpCompute'
import { gkeCycle, gkeStats, gkeConfig } from './scenarios/gcpGke'
import { grunCycle, grunStats, grunConfig } from './scenarios/gcpCloudRun'
import { gfnCycle, gfnStats, gfnConfig } from './scenarios/gcpFunctions'
import { gcsCycle, gcsStats, gcsConfig } from './scenarios/gcpStorage'
import { gpdCycle, gpdStats, gpdConfig } from './scenarios/gcpDisk'
import { gsqlCycle, gsqlStats, gsqlConfig } from './scenarios/gcpSqlPool'
import { gspanCycle, gspanStats, gspanConfig } from './scenarios/gcpSpanner'
import { gfireCycle, gfireStats, gfireConfig } from './scenarios/gcpFirestore'
import { gmemCycle, gmemStats, gmemConfig } from './scenarios/gcpMemorystore'
import { glbCycle, glbStats, glbConfig } from './scenarios/gcpLoadBalancing'
import { gdnsCycle, gdnsStats, gdnsConfig } from './scenarios/gcpDns'
import { gcdnCycle, gcdnStats, gcdnConfig } from './scenarios/gcpCdn'
import { gtopicCycle, gtopicStats, gtopicConfig } from './scenarios/gcpTopics'
import { gbqCycle, gbqStats, gbqConfig } from './scenarios/gcpBigQuery'
import { gmonCycle, gmonStats, gmonConfig } from './scenarios/gcpMonitoring'
import { azsubCycle, azsubStats, azsubConfig } from './scenarios/azureSub'
import { azzoneCycle, azzoneStats, azzoneConfig } from './scenarios/azureZones'
import { azvnetCycle, azvnetStats, azvnetConfig } from './scenarios/azureVnet'
import { azvmCycle, azvmStats, azvmConfig } from './scenarios/azureVmss'
import { azappCycle, azappStats, azappConfig } from './scenarios/azureAppService'
import { azfnCycle, azfnStats, azfnConfig } from './scenarios/azureFunctions'
import { aksCycle, aksStats, aksConfig } from './scenarios/azureAks'
import { acaCycle, acaStats, acaConfig } from './scenarios/azureContainerApps'
import { azblobCycle, azblobStats, azblobConfig } from './scenarios/azureBlob'
import { azsqlCycle, azsqlStats, azsqlConfig } from './scenarios/azureSql'
import { cosmosCycle, cosmosStats, cosmosConfig } from './scenarios/azureCosmos'
import { azredisCycle, azredisStats, azredisConfig } from './scenarios/azureRedis'
import { azconsCycle, azconsStats, azconsConfig } from './scenarios/azureConsistency'
import { azlbCycle, azlbStats, azlbConfig } from './scenarios/azureLb'
import { afdCycle, afdStats, afdConfig } from './scenarios/azureFrontDoor'
import { azdnsCycle, azdnsStats, azdnsConfig } from './scenarios/azureDns'
import { azsbCycle, azsbStats, azsbConfig } from './scenarios/azureServiceBus'
import { azehCycle, azehStats, azehConfig } from './scenarios/azureEventHubs'
import { azmonCycle, azmonStats, azmonConfig } from './scenarios/azureMonitor'
import { bicepCycle, bicepStats, bicepConfig } from './scenarios/azureBicep'
import { azdiskCycle, azdiskStats, azdiskConfig } from './scenarios/azureDisk'
import { azrbacCycle, azrbacStats, azrbacConfig } from './scenarios/azureRbac'
import { pgprovCycle, pgprovStats, pgprovConfig } from './scenarios/pgcProvision'
import { pgpoolCycle, pgpoolStats, pgpoolConfig } from './scenarios/pgcPooling'
import { pghaCycle, pghaStats, pghaConfig } from './scenarios/pgcPatroni'
import { pgbackupCycle, pgbackupStats, pgbackupConfig } from './scenarios/pgcBackup'
import { pgupgradeCycle, pgupgradeStats, pgupgradeConfig } from './scenarios/pgcUpgrade'
import { pgnoisyCycle, pgnoisyStats, pgnoisyConfig } from './scenarios/pgcNoisy'
import { pgstorageCycle, pgstorageStats, pgstorageConfig } from './scenarios/pgcStorage'
import { pgsecCycle, pgsecStats, pgsecConfig } from './scenarios/pgcSecurity'
import { pgmonCycle, pgmonStats, pgmonConfig } from './scenarios/pgcMonitor'
import { pgmeterCycle, pgmeterStats, pgmeterConfig } from './scenarios/pgcMetering'
import { pglabCycle, pglabStats, pglabConfig } from './scenarios/pgcLabs'
import { pgtenantCycle, pgtenantStats, pgtenantConfig } from './scenarios/pgcTenancy'
import { vklabCycle, vklabStats, vklabConfig } from './scenarios/vkcLabs'
import { vkbackupCycle, vkbackupStats, vkbackupConfig } from './scenarios/vkcBackup'
import { vkmemoryCycle, vkmemoryStats, vkmemoryConfig } from './scenarios/vkcMemory'
import { vkupgradeCycle, vkupgradeStats, vkupgradeConfig } from './scenarios/vkcUpgrade'
import { vksecCycle, vksecStats, vksecConfig } from './scenarios/vkcSecurity'
import { vktenantCycle, vktenantStats, vktenantConfig } from './scenarios/vkcTenancy'
import { vkmeterCycle, vkmeterStats, vkmeterConfig } from './scenarios/vkcMetering'
import { vkprovCycle, vkprovStats, vkprovConfig } from './scenarios/vkcProvision'
import { vkmonCycle, vkmonStats, vkmonConfig } from './scenarios/vkcMonitor'
import { vknoisyCycle, vknoisyStats, vknoisyConfig } from './scenarios/vkcNoisy'
import { vkfailCycle, vkfailStats, vkfailConfig } from './scenarios/vkcFailover'
import { vksettingsCycle, vksettingsStats, vksettingsConfig } from './scenarios/vkcSettings'
import { vkreshardCycle, vkreshardStats, vkreshardConfig } from './scenarios/vkcReshard'
import { vkgossipCycle, vkgossipStats, vkgossipConfig } from './scenarios/vkiGossip'
import { vkslotCycle, vkslotStats, vkslotConfig } from './scenarios/vkiSlots'
import { vksentinCycle, vksentinStats, vksentinConfig } from './scenarios/vkiSentinel'
import { vkbacklogCycle, vkbacklogStats, vkbacklogConfig } from './scenarios/vkiBacklog'
import { vkmaofCycle, vkmaofStats, vkmaofConfig } from './scenarios/vkiManifest'
import { vkaofCycle, vkaofStats, vkaofConfig } from './scenarios/vkiAof'
import { vkforkCycle, vkforkStats, vkforkConfig } from './scenarios/vkiFork'
import { vkarenaCycle, vkarenaStats, vkarenaConfig } from './scenarios/vkiFragmentation'
import { vksampCycle, vksampStats, vksampConfig } from './scenarios/vkiSampling'
import { vksdsCycle, vksdsStats, vksdsConfig } from './scenarios/vkiSds'
import { vkqlistCycle, vkqlistStats, vkqlistConfig } from './scenarios/vkiQuicklist'
import { vkexpCycle, vkexpStats, vkexpConfig } from './scenarios/vkiExpiry'
import { vkskipCycle, vkskipStats, vkskipConfig } from './scenarios/vkiSkiplist'
import { vkpackCycle, vkpackStats, vkpackConfig } from './scenarios/vkiPacked'
import { vkdictCycle, vkdictStats, vkdictConfig } from './scenarios/vkiRehash'
import { vkcmdCycle, vkcmdStats, vkcmdConfig } from './scenarios/vkiCommands'
import { vkioCycle, vkioStats, vkioConfig } from './scenarios/vkiIoThreads'
import { vkaeCycle, vkaeStats, vkaeConfig } from './scenarios/vkiEventLoop'
import { vkrespCycle, vkrespStats, vkrespConfig } from './scenarios/vkiResp'
import { vkaclCycle, vkaclStats, vkaclConfig } from './scenarios/vkuAcl'
import { vkclusCycle, vkclusStats, vkclusConfig } from './scenarios/vkuCluster'
import { vksentCycle, vksentStats, vksentConfig } from './scenarios/vkuSentinel'
import { vkpersistCycle, vkpersistStats, vkpersistConfig } from './scenarios/vkuPersistence'
import { vkevictCycle, vkevictStats, vkevictConfig } from './scenarios/vkuEviction'
import { vkscanCycle, vkscanStats, vkscanConfig } from './scenarios/vkuScan'
import { vkbigCycle, vkbigStats, vkbigConfig } from './scenarios/vkuBigKeys'
import { vkluaCycle, vkluaStats, vkluaConfig } from './scenarios/vkuLua'
import { vkwatchCycle, vkwatchStats, vkwatchConfig } from './scenarios/vkuWatch'
import { vkpipeCycle, vkpipeStats, vkpipeConfig } from './scenarios/vkuPipeline'
import { vklockCycle, vklockStats, vklockConfig } from './scenarios/vkuLocks'
import { vksessCycle, vksessStats, vksessConfig } from './scenarios/vkuSessions'
import { vkmsgCycle, vkmsgStats, vkmsgConfig } from './scenarios/vkuMessaging'
import { vkcollCycle, vkcollStats, vkcollConfig } from './scenarios/vkuCollections'
import { vkstrCycle, vkstrStats, vkstrConfig } from './scenarios/vkuStrings'
import { vkstreamCycle, vkstreamStats, vkstreamConfig } from './scenarios/vkuStreams'
import { vkzsetCycle, vkzsetStats, vkzsetConfig } from './scenarios/vkuSorted'
import { cbregionCycle, cbregionStats, cbregionConfig } from './scenarios/cbdRegions'
import { cbbuyCycle, cbbuyStats, cbbuyConfig } from './scenarios/cbdBuy'
import { cbcoloCycle, cbcoloStats, cbcoloConfig } from './scenarios/cbdColo'
import { cbpowerCycle, cbpowerStats, cbpowerConfig } from './scenarios/cbdPower'
import { cbmetalCycle, cbmetalStats, cbmetalConfig } from './scenarios/cbdMetal'
import { cbhostosCycle, cbhostosStats, cbhostosConfig } from './scenarios/cbdHostOs'
import { cbfirmCycle, cbfirmStats, cbfirmConfig } from './scenarios/cbdFirmware'
import { cbhyperCycle, cbhyperStats, cbhyperConfig } from './scenarios/cbdHyper'
import { cbimageCycle, cbimageStats, cbimageConfig } from './scenarios/cbdImage'
import { cboverlayCycle, cboverlayStats, cboverlayConfig } from './scenarios/cbdOverlay'
import { cbnatCycle, cbnatStats, cbnatConfig } from './scenarios/cbdNat'
import { cbcephCycle, cbcephStats, cbcephConfig } from './scenarios/cbdCeph'
import { cbsnapCycle, cbsnapStats, cbsnapConfig } from './scenarios/cbdSnap'
import { cbiamCycle, cbiamStats, cbiamConfig } from './scenarios/cbdIam'
import { cbupgradeCycle, cbupgradeStats, cbupgradeConfig } from './scenarios/cbdUpgrade'
import { cbmeterCycle, cbmeterStats, cbmeterConfig } from './scenarios/cbdMeter'
import { cblabsCycle, cblabsStats, cblabsConfig } from './scenarios/cbdLabs'
import { cbapiCycle, cbapiStats, cbapiConfig } from './scenarios/cbdApi'
import { k8sctlCycle, k8sctlStats, k8sctlConfig } from './scenarios/k8cControl'
import { k8shostCycle, k8shostStats, k8shostConfig } from './scenarios/k8cHosted'
import { k8spoolCycle, k8spoolStats, k8spoolConfig } from './scenarios/k8cPools'
import { k8scapiCycle, k8scapiStats, k8scapiConfig } from './scenarios/k8cCapi'
import { pgtypesCycle, pgtypesStats, pgtypesConfig } from './scenarios/pguTypes'
import { pgstatCycle, pgstatStats, pgstatConfig } from './scenarios/pguStatements'
import { pgbouncerCycle, pgbouncerStats, pgbouncerConfig } from './scenarios/pguBouncer'
import { pgexplainCycle, pgexplainStats, pgexplainConfig } from './scenarios/pguExplain'
import { pgreplicaCycle, pgreplicaStats, pgreplicaConfig } from './scenarios/pguReplica'
import { pgprocCycle, pgprocStats, pgprocConfig } from './scenarios/pgiProcess'
import { pgpartitionCycle, pgpartitionStats, pgpartitionConfig } from './scenarios/pguPartition'
import { pgbuffersCycle, pgbuffersStats, pgbuffersConfig } from './scenarios/pgiBuffers'
import { pgbtreeCycle, pgbtreeStats, pgbtreeConfig } from './scenarios/pgiBtree'
import { pgtupleCycle, pgtupleStats, pgtupleConfig } from './scenarios/pgiTuple'
import { pgwalCycle, pgwalStats, pgwalConfig } from './scenarios/pgiWal'
import { pgvacuumCycle, pgvacuumStats, pgvacuumConfig } from './scenarios/pgiVacuum'
import { pglocksCycle, pglocksStats, pglocksConfig } from './scenarios/pgiLocks'
import { pgplannerCycle, pgplannerStats, pgplannerConfig } from './scenarios/pgiPlanner'
import { pgstatsCycle, pgstatsStats, pgstatsConfig } from './scenarios/pgiStats'
import { pgexecCycle, pgexecStats, pgexecConfig } from './scenarios/pgiExecutor'
import { pgstreamCycle, pgstreamStats, pgstreamConfig } from './scenarios/pgiStream'
import { pglogicalCycle, pglogicalStats, pglogicalConfig } from './scenarios/pgiLogical'
import { pgrecoveryCycle, pgrecoveryStats, pgrecoveryConfig } from './scenarios/pgiRecovery'

/** scene.json `sim.kind` → scenario. Add a new lesson's behaviour here. */
const SCENARIOS: Record<string, Scenario<any>> = {
  ...Object.fromEntries((Object.keys(SYSTEM_DESIGN_MODELS) as SystemDesignTopic[]).map((id) => [id, systemDesignScenario(id)])),
  ...Object.fromEntries((Object.keys(CACHE_LEARNING_TOPICS) as (keyof typeof CACHE_LEARNING_TOPICS)[]).map((id) => [id, cacheLearningScenario(id)])),
  'redis-cloud-resharding-live': cycledScenario({ cycle: vkreshardCycle, stats: vkreshardStats, config: vkreshardConfig }),
  'redis-cloud-settings-customers-may-change': cycledScenario({ cycle: vksettingsCycle, stats: vksettingsStats, config: vksettingsConfig }),
  'redis-cloud-automatic-failover': cycledScenario({ cycle: vkfailCycle, stats: vkfailStats, config: vkfailConfig }),
  'redis-cloud-noisy-neighbours': cycledScenario({ cycle: vknoisyCycle, stats: vknoisyStats, config: vknoisyConfig }),
  'redis-cloud-monitoring-every-cache': cycledScenario({ cycle: vkmonCycle, stats: vkmonStats, config: vkmonConfig }),
  'redis-cloud-provisioning-valkey-on-demand': cycledScenario({ cycle: vkprovCycle, stats: vkprovStats, config: vkprovConfig }),
  'redis-cloud-metering-memory-and-requests': cycledScenario({ cycle: vkmeterCycle, stats: vkmeterStats, config: vkmeterConfig }),
  'redis-cloud-multi-tenancy': cycledScenario({ cycle: vktenantCycle, stats: vktenantStats, config: vktenantConfig }),
  'redis-cloud-tls-acls-and-private-networks': cycledScenario({ cycle: vksecCycle, stats: vksecStats, config: vksecConfig }),
  'redis-cloud-upgrades-without-downtime': cycledScenario({ cycle: vkupgradeCycle, stats: vkupgradeStats, config: vkupgradeConfig }),
  'redis-cloud-memory-limits-that-hold': cycledScenario({ cycle: vkmemoryCycle, stats: vkmemoryStats, config: vkmemoryConfig }),
  'redis-cloud-backups-and-restore': cycledScenario({ cycle: vkbackupCycle, stats: vkbackupStats, config: vkbackupConfig }),
  'redis-cloud-labs-on-demand': cycledScenario({ cycle: vklabCycle, stats: vklabStats, config: vklabConfig }),
  'redis-inside-the-cluster-bus-and-gossip': cycledScenario({ cycle: vkgossipCycle, stats: vkgossipStats, config: vkgossipConfig }),
  'redis-inside-cluster-16-384-hash-slots': cycledScenario({ cycle: vkslotCycle, stats: vkslotStats, config: vkslotConfig }),
  'redis-inside-how-sentinel-fails-over': cycledScenario({ cycle: vksentinCycle, stats: vksentinStats, config: vksentinConfig }),
  'redis-inside-replication-and-the-backlog': cycledScenario({ cycle: vkbacklogCycle, stats: vkbacklogStats, config: vkbacklogConfig }),
  'redis-inside-multi-part-aof': cycledScenario({ cycle: vkmaofCycle, stats: vkmaofStats, config: vkmaofConfig }),
  'redis-inside-aof-and-rewrite': cycledScenario({ cycle: vkaofCycle, stats: vkaofStats, config: vkaofConfig }),
  'redis-inside-rdb-snapshots-and-fork': cycledScenario({ cycle: vkforkCycle, stats: vkforkStats, config: vkforkConfig }),
  'redis-inside-jemalloc-and-fragmentation': cycledScenario({ cycle: vkarenaCycle, stats: vkarenaStats, config: vkarenaConfig }),
  'redis-inside-eviction-by-sampling': cycledScenario({ cycle: vksampCycle, stats: vksampStats, config: vksampConfig }),
  'redis-inside-sds-strings': cycledScenario({ cycle: vksdsCycle, stats: vksdsStats, config: vksdsConfig }),
  'redis-inside-quicklist': cycledScenario({ cycle: vkqlistCycle, stats: vkqlistStats, config: vkqlistConfig }),
  'redis-inside-expiry-lazy-and-active': cycledScenario({ cycle: vkexpCycle, stats: vkexpStats, config: vkexpConfig }),
  'redis-inside-skiplists-for-sorted-sets': cycledScenario({ cycle: vkskipCycle, stats: vkskipStats, config: vkskipConfig }),
  'redis-inside-listpack-and-intset': cycledScenario({ cycle: vkpackCycle, stats: vkpackStats, config: vkpackConfig }),
  'redis-inside-the-dict-and-incremental-rehashing': cycledScenario({ cycle: vkdictCycle, stats: vkdictStats, config: vkdictConfig }),
  'redis-inside-the-command-table': cycledScenario({ cycle: vkcmdCycle, stats: vkcmdStats, config: vkcmdConfig }),
  'redis-inside-i-o-threads': cycledScenario({ cycle: vkioCycle, stats: vkioStats, config: vkioConfig }),
  'redis-inside-ae-the-event-loop': cycledScenario({ cycle: vkaeCycle, stats: vkaeStats, config: vkaeConfig }),
  'redis-inside-resp-and-the-query-buffer': cycledScenario({ cycle: vkrespCycle, stats: vkrespStats, config: vkrespConfig }),
  'redis-use-acls-and-tls': cycledScenario({ cycle: vkaclCycle, stats: vkaclStats, config: vkaclConfig }),
  'redis-use-cluster-mode-for-clients': cycledScenario({ cycle: vkclusCycle, stats: vkclusStats, config: vkclusConfig }),
  'redis-use-replicas-and-sentinel': cycledScenario({ cycle: vksentCycle, stats: vksentStats, config: vksentConfig }),
  'redis-use-choosing-rdb-aof-or-both': cycledScenario({ cycle: vkpersistCycle, stats: vkpersistStats, config: vkpersistConfig }),
  'redis-use-maxmemory-and-eviction-policies': cycledScenario({ cycle: vkevictCycle, stats: vkevictStats, config: vkevictConfig }),
  'redis-use-keys-ttls-and-scan': cycledScenario({ cycle: vkscanCycle, stats: vkscanStats, config: vkscanConfig }),
  'redis-use-big-keys-and-slow-commands': cycledScenario({ cycle: vkbigCycle, stats: vkbigStats, config: vkbigConfig }),
  'redis-use-lua-scripts-and-functions': cycledScenario({ cycle: vkluaCycle, stats: vkluaStats, config: vkluaConfig }),
  'redis-use-multi-exec-and-watch': cycledScenario({ cycle: vkwatchCycle, stats: vkwatchStats, config: vkwatchConfig }),
  'redis-use-pipelining': cycledScenario({ cycle: vkpipeCycle, stats: vkpipeStats, config: vkpipeConfig }),
  'redis-use-distributed-locks': cycledScenario({ cycle: vklockCycle, stats: vklockStats, config: vklockConfig }),
  'redis-use-sessions-in-redis': cycledScenario({ cycle: vksessCycle, stats: vksessStats, config: vksessConfig }),
  'redis-use-pub-sub-and-simple-queues': cycledScenario({ cycle: vkmsgCycle, stats: vkmsgStats, config: vkmsgConfig }),
  'redis-use-hashes-lists-and-sets': cycledScenario({ cycle: vkcollCycle, stats: vkcollStats, config: vkcollConfig }),
  'redis-use-strings-and-counters': cycledScenario({ cycle: vkstrCycle, stats: vkstrStats, config: vkstrConfig }),
  'redis-use-streams': cycledScenario({ cycle: vkstreamCycle, stats: vkstreamStats, config: vkstreamConfig }),
  'redis-use-sorted-sets': cycledScenario({ cycle: vkzsetCycle, stats: vkzsetStats, config: vkzsetConfig }),
  ...Object.fromEntries((Object.keys(CLOUD_BUILD_TOPICS) as (keyof typeof CLOUD_BUILD_TOPICS)[]).map((id) => [id, cloudBuildingScenario(id)])),
  // Rebuilt from their sources: these two override the shared cloud-building model.
  'cloud-build-erasure-coding': cycledScenario({ cycle: ecCycle, stats: ecStats, config: ecConfig }),
  'cloud-build-quotas-and-limits': cycledScenario({ cycle: bqCycle, stats: bqStats, config: bqConfig }),
  'k8s-cloud-cluster-api': cycledScenario({ cycle: k8scapiCycle, stats: k8scapiStats, config: k8scapiConfig }),
  'k8s-cloud-node-pools': cycledScenario({ cycle: k8spoolCycle, stats: k8spoolStats, config: k8spoolConfig }),
  'k8s-cloud-hosted-control-planes': cycledScenario({ cycle: k8shostCycle, stats: k8shostStats, config: k8shostConfig }),
  'k8s-cloud-a-control-plane-per-customer': cycledScenario({ cycle: k8sctlCycle, stats: k8sctlStats, config: k8sctlConfig }),
  'cloud-build-the-cloud-api': cycledScenario({ cycle: cbapiCycle, stats: cbapiStats, config: cbapiConfig }),
  'cloud-build-labs-on-demand': cycledScenario({ cycle: cblabsCycle, stats: cblabsStats, config: cblabsConfig }),
  'cloud-build-metering-and-billing': cycledScenario({ cycle: cbmeterCycle, stats: cbmeterStats, config: cbmeterConfig }),
  'cloud-build-upgrades-without-downtime': cycledScenario({ cycle: cbupgradeCycle, stats: cbupgradeStats, config: cbupgradeConfig }),
  'cloud-build-identity-and-access': cycledScenario({ cycle: cbiamCycle, stats: cbiamStats, config: cbiamConfig }),
  'cloud-build-snapshots': cycledScenario({ cycle: cbsnapCycle, stats: cbsnapStats, config: cbsnapConfig }),
  'cloud-build-block-storage-with-ceph-rbd': cycledScenario({ cycle: cbcephCycle, stats: cbcephStats, config: cbcephConfig }),
  'cloud-build-public-ips-and-nat': cycledScenario({ cycle: cbnatCycle, stats: cbnatStats, config: cbnatConfig }),
  'cloud-build-overlays-vxlan-open-vswitch-and-ovn': cycledScenario({ cycle: cboverlayCycle, stats: cboverlayStats, config: cboverlayConfig }),
  'cloud-build-images-and-boot': cycledScenario({ cycle: cbimageCycle, stats: cbimageStats, config: cbimageConfig }),
  'cloud-build-hypervisors-kvm-and-qemu': cycledScenario({ cycle: cbhyperCycle, stats: cbhyperStats, config: cbhyperConfig }),
  'cloud-build-firmware-and-hardware-failures': cycledScenario({ cycle: cbfirmCycle, stats: cbfirmStats, config: cbfirmConfig }),
  'cloud-build-a-host-operating-system': cycledScenario({ cycle: cbhostosCycle, stats: cbhostosStats, config: cbhostosConfig }),
  'cloud-build-bare-metal-provisioning': cycledScenario({ cycle: cbmetalCycle, stats: cbmetalStats, config: cbmetalConfig }),
  'cloud-build-power-and-cooling': cycledScenario({ cycle: cbpowerCycle, stats: cbpowerStats, config: cbpowerConfig }),
  'cloud-build-colocation-or-your-own-data-centre': cycledScenario({ cycle: cbcoloCycle, stats: cbcoloStats, config: cbcoloConfig }),
  'cloud-build-what-customers-buy': cycledScenario({ cycle: cbbuyCycle, stats: cbbuyStats, config: cbbuyConfig }),
  'cloud-build-regions-zones-and-cells': cycledScenario({ cycle: cbregionCycle, stats: cbregionStats, config: cbregionConfig }),
  ...Object.fromEntries((Object.keys(POSTGRES_TOPICS) as (keyof typeof POSTGRES_TOPICS)[]).map((id) => [id, postgresScenario(id)])),
  // Rebuilt from PostgreSQL's docs and source: these two override the shared PostgreSQL examples.
  'pg-use-backups-and-point-in-time-recovery': cycledScenario({ cycle: pitrCycle, stats: pitrStats, config: pitrConfig }),
  'pg-inside-mvcc-and-snapshots': cycledScenario({ cycle: mvccCycle, stats: mvccStats, config: mvccConfig }),
  'pg-inside-crash-recovery': cycledScenario({ cycle: pgrecoveryCycle, stats: pgrecoveryStats, config: pgrecoveryConfig }),
  'pg-inside-logical-decoding': cycledScenario({ cycle: pglogicalCycle, stats: pglogicalStats, config: pglogicalConfig }),
  'pg-inside-streaming-replication': cycledScenario({ cycle: pgstreamCycle, stats: pgstreamStats, config: pgstreamConfig }),
  'pg-inside-the-executor-and-its-nodes': cycledScenario({ cycle: pgexecCycle, stats: pgexecStats, config: pgexecConfig }),
  'pg-inside-statistics-and-cost-estimates': cycledScenario({ cycle: pgstatsCycle, stats: pgstatsStats, config: pgstatsConfig }),
  'pg-inside-parser-rewriter-and-planner': cycledScenario({ cycle: pgplannerCycle, stats: pgplannerStats, config: pgplannerConfig }),
  'pg-inside-locks-and-deadlocks': cycledScenario({ cycle: pglocksCycle, stats: pglocksStats, config: pglocksConfig }),
  'pg-inside-vacuum-and-autovacuum': cycledScenario({ cycle: pgvacuumCycle, stats: pgvacuumStats, config: pgvacuumConfig }),
  'pg-inside-wal-and-checkpoints': cycledScenario({ cycle: pgwalCycle, stats: pgwalStats, config: pgwalConfig }),
  'pg-inside-heap-tuples-and-the-tuple-header': cycledScenario({ cycle: pgtupleCycle, stats: pgtupleStats, config: pgtupleConfig }),
  'pg-inside-b-tree-indexes': cycledScenario({ cycle: pgbtreeCycle, stats: pgbtreeStats, config: pgbtreeConfig }),
  'pg-inside-8-kb-pages-and-shared-buffers': cycledScenario({ cycle: pgbuffersCycle, stats: pgbuffersStats, config: pgbuffersConfig }),
  'pg-use-partitioning-big-tables': cycledScenario({ cycle: pgpartitionCycle, stats: pgpartitionStats, config: pgpartitionConfig }),
  'pg-inside-process-model': cycledScenario({ cycle: pgprocCycle, stats: pgprocStats, config: pgprocConfig }),
  'pg-use-read-replicas-in-practice': cycledScenario({ cycle: pgreplicaCycle, stats: pgreplicaStats, config: pgreplicaConfig }),
  'pg-use-reading-explain': cycledScenario({ cycle: pgexplainCycle, stats: pgexplainStats, config: pgexplainConfig }),
  'pg-use-connection-pooling-with-pgbouncer': cycledScenario({ cycle: pgbouncerCycle, stats: pgbouncerStats, config: pgbouncerConfig }),
  'pg-use-watching-it-pg-stat-statements': cycledScenario({ cycle: pgstatCycle, stats: pgstatStats, config: pgstatConfig }),
  'pg-use-types-constraints-and-jsonb': cycledScenario({ cycle: pgtypesCycle, stats: pgtypesStats, config: pgtypesConfig }),
  'pg-cloud-multi-tenancy': cycledScenario({ cycle: pgtenantCycle, stats: pgtenantStats, config: pgtenantConfig }),
  'pg-cloud-labs-on-demand': cycledScenario({ cycle: pglabCycle, stats: pglabStats, config: pglabConfig }),
  'pg-cloud-metering-and-billing': cycledScenario({ cycle: pgmeterCycle, stats: pgmeterStats, config: pgmeterConfig }),
  'pg-cloud-monitoring-every-database': cycledScenario({ cycle: pgmonCycle, stats: pgmonStats, config: pgmonConfig }),
  'pg-cloud-encryption-and-network-isolation': cycledScenario({ cycle: pgsecCycle, stats: pgsecStats, config: pgsecConfig }),
  'pg-cloud-storage-that-grows': cycledScenario({ cycle: pgstorageCycle, stats: pgstorageStats, config: pgstorageConfig }),
  'pg-cloud-noisy-neighbours': cycledScenario({ cycle: pgnoisyCycle, stats: pgnoisyStats, config: pgnoisyConfig }),
  'pg-cloud-upgrades-without-downtime': cycledScenario({ cycle: pgupgradeCycle, stats: pgupgradeStats, config: pgupgradeConfig }),
  'pg-cloud-backups-and-point-in-time-restore': cycledScenario({ cycle: pgbackupCycle, stats: pgbackupStats, config: pgbackupConfig }),
  'pg-cloud-high-availability-with-patroni': cycledScenario({ cycle: pghaCycle, stats: pghaStats, config: pghaConfig }),
  'pg-cloud-connection-pooling-at-the-edge': cycledScenario({ cycle: pgpoolCycle, stats: pgpoolStats, config: pgpoolConfig }),
  'pg-cloud-provisioning-on-demand': cycledScenario({ cycle: pgprovCycle, stats: pgprovStats, config: pgprovConfig }),
  'client-server': clientServer,
  // Overrides the story model: the crash points between PostgreSQL and Valkey need their own state.
  'design-leaderboard': leaderboard,
  'tcp-internals': tcpInternals,
  'ip-addressing-nat': natScenario,
  'tls': tlsScenario,
  'mtu-loss-latency': mtuScenario,
  'network-debugging': debugScenario,
  dns,
  'load-balancer': loadBalancer,
  caching,
  cdn,
  replication,
  sharding,
  cap,
  'message-queue': messageQueue,
  'rate-limiting': rateLimiting,
  'api-gateway': apiGateway,
  'http-https': httpHttps,
  'apis-rest': apisRest,
  'scaling-up-out': scaling,
  'sql-nosql': sqlNosql,
  'design-url-shortener': urlShortener,
  'indexes-slow-queries': indexes,
  'transactions-locks': transactions,
  'timeouts-retries-backoff': timeoutsRetries,
  'pub-sub': pubSub,
  'realtime-websockets': realtime,
  'health-checks-failover': healthChecks,
  'idempotency': idempotency,
  'design-chat-system': chatSystem,
  'design-news-feed': newsFeed,
  'circuit-breakers-bulkheads': circuitBreakers,
  'load-shedding': loadShedding,
  'safe-deploys': safeDeploys,
  'isolation-levels': isolationLevels,
  'sagas': sagas,
  'outbox-cdc': outboxCdc,
  'search-indexing': searchIndexing,
  'observability': observability,
  'slos-error-budgets': slos,
  'capacity-autoscaling': autoscaling,
  'authn-authz': auth,
  'design-payment-system': paymentSystem,
  'consensus-raft': consensus,
  'clocks-ordering': clocks,
  'leader-election-locks': leaderElection,
  'crdts': crdts,
  'storage-engines': storageEngines,
  'multi-region': multiRegion,
  'backpressure': backpressure,
  'tail-latency': tailLatency,
  'stream-processing': streamProcessing,
  'chaos-engineering': chaosEngineering,
  'design-kv-store': kvStore,
  'back-of-envelope': estimation,
  'data-modelling': dataModelling,
  'unique-ids': uniqueIds,
  'object-storage': objectStorage,
  'event-sourcing-cqrs': eventSourcing,
  'batch-processing': batchProcessing,
  'service-discovery-mesh': serviceMesh,
  'design-proximity-service': proximity,
  'cache-invalidation': cacheInvalidation,
  'cache-stampede': cacheStampede,
  'distributed-cache': distributedCache,
  'multi-level-cache': multiLevelCache,
  "what-a-cloud-is": cloudAIScenario("what-a-cloud-is"),
  "iaas-paas-saas": cloudAIScenario("iaas-paas-saas"),
  "regions-availability-zones": cloudAIScenario("regions-availability-zones"),
  "shared-responsibility": cloudAIScenario("shared-responsibility"),
  "managed-databases": cloudAIScenario("managed-databases"),
  "serverless-functions": cloudAIScenario("serverless-functions"),
  "cloud-cost": cloudAIScenario("cloud-cost"),
  "multi-cloud-lock-in": cloudAIScenario("multi-cloud-lock-in"),
  "inside-data-centre": cloudAIScenario("inside-data-centre"),
  "racks-top-of-rack": cloudAIScenario("racks-top-of-rack"),
  "zone-failure-domains": cloudAIScenario("zone-failure-domains"),
  "hypervisors": cloudAIScenario("hypervisors"),
  "microvms": cloudAIScenario("microvms"),
  "vm-placement": cloudAIScenario("vm-placement"),
  "software-defined-networking": cloudAIScenario("software-defined-networking"),
  "network-block-storage": cloudAIScenario("network-block-storage"),
  "control-data-plane": cloudAIScenario("control-data-plane"),
  "cell-based-architecture": cloudAIScenario("cell-based-architecture"),
  "machine-learning": cloudAIScenario("machine-learning"),
  "training-inference": cloudAIScenario("training-inference"),
  "neural-networks": cloudAIScenario("neural-networks"),
  "embeddings": cloudAIScenario("embeddings"),
  "tokens": cloudAIScenario("tokens"),
  "transformers-attention": cloudAIScenario("transformers-attention"),
  "large-language-models": cloudAIScenario("large-language-models"),
  "fine-tuning": cloudAIScenario("fine-tuning"),
  "prompting": cloudAIScenario("prompting"),
  "retrieval-augmented-generation": cloudAIScenario("retrieval-augmented-generation"),
  "agents-tool-use": cloudAIScenario("agents-tool-use"),
  "evaluating-ai": cloudAIScenario("evaluating-ai"),
  "gpu-memory-bandwidth": cloudAIScenario("gpu-memory-bandwidth"),
  "gpu-cluster-networks": cloudAIScenario("gpu-cluster-networks"),
  "ai-power-cooling": cloudAIScenario("ai-power-cooling"),
  "model-parallelism": cloudAIScenario("model-parallelism"),
  "training-checkpoints": cloudAIScenario("training-checkpoints"),
  "model-serving": cloudAIScenario("model-serving"),
  "continuous-batching": cloudAIScenario("continuous-batching"),
  "kv-cache": cloudAIScenario("kv-cache"),
  "quantisation": cloudAIScenario("quantisation"),
  "vector-databases": cloudAIScenario("vector-databases"),
  "embedding-pipelines": cloudAIScenario("embedding-pipelines"),
  "ai-cost-capacity": cloudAIScenario("ai-cost-capacity"),
  // Rebuilt from AWS documentation: these three left the shared provider template.
  "aws-regions-and-availability-zones": cycledScenario({ cycle: zonesCycle, stats: zonesStats, config: zonesConfig }),
  "aws-iam": cycledScenario({ cycle: iamCycle, stats: iamStats, config: iamConfig }),
  "aws-vpc": cycledScenario({ cycle: vpcCycle, stats: vpcStats, config: vpcConfig }),
  "aws-ec2": cycledScenario({ cycle: ec2Cycle, stats: ec2Stats, config: ec2Config }),
  "aws-auto-scaling": cycledScenario({ cycle: asgCycle, stats: asgStats, config: asgConfig }),
  "aws-lambda": cycledScenario({ cycle: awsLambdaCycle, stats: awsLambdaStats, config: awsLambdaConfig }),
  "aws-ecs-and-fargate": cycledScenario({ cycle: ecsCycle, stats: ecsStats, config: ecsConfig }),
  "aws-eks": cycledScenario({ cycle: eksCycle, stats: eksStats, config: eksConfig }),
  "aws-s3": cycledScenario({ cycle: s3Cycle, stats: s3Stats, config: s3Config }),
  "aws-ebs": cycledScenario({ cycle: ebsCycle, stats: ebsStats, config: ebsConfig }),
  "aws-rds-and-aurora": cycledScenario({ cycle: rdsCycle, stats: rdsStats, config: rdsConfig }),
  "aws-dynamodb": cycledScenario({ cycle: dynamoCycle, stats: dynamoStats, config: dynamoConfig }),
  "aws-elasticache": cycledScenario({ cycle: ecacheCycle, stats: ecacheStats, config: ecacheConfig }),
  "aws-elastic-load-balancing": cycledScenario({ cycle: elbCycle, stats: elbStats, config: elbConfig }),
  "aws-route-53": cycledScenario({ cycle: r53Cycle, stats: r53Stats, config: r53Config }),
  "aws-cloudfront": cycledScenario({ cycle: cfrontCycle, stats: cfrontStats, config: cfrontConfig }),
  "aws-api-gateway": cycledScenario({ cycle: apigwCycle, stats: apigwStats, config: apigwConfig }),
  "aws-sqs-and-sns": cycledScenario({ cycle: sqsCycle, stats: sqsStats, config: sqsConfig }),
  "aws-eventbridge-and-kinesis": cycledScenario({ cycle: kinesisCycle, stats: kinesisStats, config: kinesisConfig }),
  "aws-cloudwatch": cycledScenario({ cycle: cwalarmCycle, stats: cwalarmStats, config: cwalarmConfig }),
  "aws-cloudformation": cycledScenario({ cycle: cfnCycle, stats: cfnStats, config: cfnConfig }),
  "gcp-projects-folders-and-organisations": cycledScenario({ cycle: gorgCycle, stats: gorgStats, config: gorgConfig }),
  "gcp-regions-and-zones": cycledScenario({ cycle: gzoneCycle, stats: gzoneStats, config: gzoneConfig }),
  "gcp-cloud-iam": cycledScenario({ cycle: giamCycle, stats: giamStats, config: giamConfig }),
  "gcp-vpc-networks": cycledScenario({ cycle: gvpcCycle, stats: gvpcStats, config: gvpcConfig }),
  "gcp-compute-engine": cycledScenario({ cycle: gceCycle, stats: gceStats, config: gceConfig }),
  "gcp-gke": cycledScenario({ cycle: gkeCycle, stats: gkeStats, config: gkeConfig }),
  "gcp-cloud-run": cycledScenario({ cycle: grunCycle, stats: grunStats, config: grunConfig }),
  "gcp-cloud-run-functions": cycledScenario({ cycle: gfnCycle, stats: gfnStats, config: gfnConfig }),
  "gcp-cloud-storage": cycledScenario({ cycle: gcsCycle, stats: gcsStats, config: gcsConfig }),
  "gcp-persistent-disk": cycledScenario({ cycle: gpdCycle, stats: gpdStats, config: gpdConfig }),
  "gcp-cloud-sql": cycledScenario({ cycle: gsqlCycle, stats: gsqlStats, config: gsqlConfig }),
  "gcp-spanner": cycledScenario({ cycle: gspanCycle, stats: gspanStats, config: gspanConfig }),
  "gcp-firestore-and-bigtable": cycledScenario({ cycle: gfireCycle, stats: gfireStats, config: gfireConfig }),
  "gcp-memorystore": cycledScenario({ cycle: gmemCycle, stats: gmemStats, config: gmemConfig }),
  "gcp-cloud-load-balancing": cycledScenario({ cycle: glbCycle, stats: glbStats, config: glbConfig }),
  "gcp-cloud-dns": cycledScenario({ cycle: gdnsCycle, stats: gdnsStats, config: gdnsConfig }),
  "gcp-cloud-cdn": cycledScenario({ cycle: gcdnCycle, stats: gcdnStats, config: gcdnConfig }),
  "gcp-pub-sub": cycledScenario({ cycle: gtopicCycle, stats: gtopicStats, config: gtopicConfig }),
  "gcp-bigquery": cycledScenario({ cycle: gbqCycle, stats: gbqStats, config: gbqConfig }),
  "gcp-cloud-monitoring-and-logging": cycledScenario({ cycle: gmonCycle, stats: gmonStats, config: gmonConfig }),
  "azure-subscriptions-and-resource-groups": cycledScenario({ cycle: azsubCycle, stats: azsubStats, config: azsubConfig }),
  "azure-regions-and-availability-zones": cycledScenario({ cycle: azzoneCycle, stats: azzoneStats, config: azzoneConfig }),
  "azure-microsoft-entra-id-and-azure-rbac": cycledScenario({ cycle: azrbacCycle, stats: azrbacStats, config: azrbacConfig }),
  "azure-virtual-network": cycledScenario({ cycle: azvnetCycle, stats: azvnetStats, config: azvnetConfig }),
  "azure-virtual-machines-and-scale-sets": cycledScenario({ cycle: azvmCycle, stats: azvmStats, config: azvmConfig }),
  "azure-app-service": cycledScenario({ cycle: azappCycle, stats: azappStats, config: azappConfig }),
  "azure-azure-functions": cycledScenario({ cycle: azfnCycle, stats: azfnStats, config: azfnConfig }),
  "azure-aks": cycledScenario({ cycle: aksCycle, stats: aksStats, config: aksConfig }),
  "azure-container-apps": cycledScenario({ cycle: acaCycle, stats: acaStats, config: acaConfig }),
  "azure-blob-storage": cycledScenario({ cycle: azblobCycle, stats: azblobStats, config: azblobConfig }),
  "azure-managed-disks": cycledScenario({ cycle: azdiskCycle, stats: azdiskStats, config: azdiskConfig }),
  "azure-azure-sql-database": cycledScenario({ cycle: azsqlCycle, stats: azsqlStats, config: azsqlConfig }),
  "azure-cosmos-db": cycledScenario({ cycle: cosmosCycle, stats: cosmosStats, config: cosmosConfig }),
  "azure-azure-cache-for-redis": cycledScenario({ cycle: azredisCycle, stats: azredisStats, config: azredisConfig }),
  "azure-consistency-models": cycledScenario({ cycle: azconsCycle, stats: azconsStats, config: azconsConfig }),
  "azure-load-balancer-and-application-gateway": cycledScenario({ cycle: azlbCycle, stats: azlbStats, config: azlbConfig }),
  "azure-front-door": cycledScenario({ cycle: afdCycle, stats: afdStats, config: afdConfig }),
  "azure-azure-dns": cycledScenario({ cycle: azdnsCycle, stats: azdnsStats, config: azdnsConfig }),
  "azure-service-bus": cycledScenario({ cycle: azsbCycle, stats: azsbStats, config: azsbConfig }),
  "azure-event-hubs-and-event-grid": cycledScenario({ cycle: azehCycle, stats: azehStats, config: azehConfig }),
  "azure-azure-monitor": cycledScenario({ cycle: azmonCycle, stats: azmonStats, config: azmonConfig }),
  "azure-bicep-and-arm-templates": cycledScenario({ cycle: bicepCycle, stats: bicepStats, config: bicepConfig }),
  "serialization": webDeliveryScenario("serialization"),
  "graphql": webDeliveryScenario("graphql"),
  "grpc-protobuf": webDeliveryScenario("grpc-protobuf"),
  "webhooks": webDeliveryScenario("webhooks"),
  "async-apis": webDeliveryScenario("async-apis"),
  "oauth-oidc": webDeliveryScenario("oauth-oidc"),
  "edge-compute": webDeliveryScenario("edge-compute"),
  "video-streaming": webDeliveryScenario("video-streaming"),
  "reverse-proxy": frontDoorScenario("reverse-proxy"),
  "sticky-sessions": frontDoorScenario("sticky-sessions"),
  "api-keys-signing": frontDoorScenario("api-keys-signing"),
  "graceful-shutdown": frontDoorScenario("graceful-shutdown"),
  "feature-flags": frontDoorScenario("feature-flags"),
  "concurrency-models": serverFoundationScenario("concurrency-models"),
  "stateless-stateful": serverFoundationScenario("stateless-stateful"),
  "connection-pooling": serverFoundationScenario("connection-pooling"),
  "monolith-microservices": serverFoundationScenario("monolith-microservices"),
  "containers-kubernetes": serverFoundationScenario("containers-kubernetes"),
  "job-scheduling": serverOperationScenario("job-scheduling"),
  "load-testing": serverOperationScenario("load-testing"),
  "workflow-engines": serverOperationScenario("workflow-engines"),
  "profiling-gc": serverOperationScenario("profiling-gc"),
  "http-caching": cacheMechanismScenario("http-caching"),
  "bloom-filters": cacheMechanismScenario("bloom-filters"),
  "eviction-policies": cacheMechanismScenario("eviction-policies"),
  'quorums': computingScenario('quorums'),
  'two-phase-commit': computingScenario('two-phase-commit'),
  'gossip': computingScenario('gossip'),
  'testing-distributed-systems': computingScenario('testing-distributed-systems'),
  'threads-processes': computingScenario('threads-processes'),
  'locks-races': computingScenario('locks-races'),
  'amdahls-law': amdahlScenario,
  'simd-gpus': computingScenario('simd-gpus'),
  'ai-gpus': computingScenario('ai-gpus'),
  'cluster-scheduling': computingScenario('cluster-scheduling'),
  'http2-http3': httpMultiplexing,
  'internet-routing-bgp': internetRouting,
  'networking-basics': networkingBasics,
  'page-load': pageLoad,
  'cookies-sessions': cookiesSessions,
  'ddos-waf': ddosWaf,
  'anycast-gslb': anycastGslb,
  'ci-cd': ciCd,
  'infrastructure-as-code': infrastructureAsCode,
  'alerting-on-call': alertingOnCall,
  'incidents-postmortems': incidentsPostmortems,
  'disaster-recovery': disasterRecovery,
}

export function getScenario(kind: string): Scenario<any> {
  const s = SCENARIOS[kind]
  if (!s) throw new Error(`Unknown simulation kind "${kind}" — register it in engine/sim/registry.ts`)
  return s
}
