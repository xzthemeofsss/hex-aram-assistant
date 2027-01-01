import { existsSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { parseSeedBundle } from '@shared/seedBundleSchema'
import type { DatasetMetadata, SeedBundle } from '@shared/types'
import { CnOverlayCoordinator } from './cnOverlayCoordinator'
import { getCachedBundleBytes, readBundledFromDisk, writeCachedBundle } from './datasetCache'
import { restoreBoundItemEvidence } from './boundItemMigration'
import { fetchDatasetPayload, remoteExtensions, type RemoteLatestManifest } from './remoteDataset'
import { syncLiveKiwiAugments } from './catalogSelfHeal'
import { lcuReadOnlyGet } from '../game/lcuReadOnly'
import type { LcuCredentials } from '../game/lcuCredentials'
import {
  readAndMergeLcuStaticCatalog,
  type LcuCatalogHealSummary,
  type LcuPerksCatalog
} from './lcuCatalogSelfHeal'
import {
  isSafeDatasetPath,
  materializeDatasetTables,
  MIRROR_BASES,
  resolveCachedBundlePath,
  sha256Hex
} from './syncHelpers'

export { isSafeDatasetPath }

const KIWI_CATALOG_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000

export class DataSyncService {
  private bundle: SeedBundle | null = null
  private cnStats = new CnOverlayCoordinator((bundle) => {
    this.bundle = bundle
  })
  private opQueue: Promise<void> = Promise.resolve()
  private syncController = new AbortController()
  private lcuHealedPort: string | null = null
  private lcuPerksCatalog: LcuPerksCatalog | null = null
  private lcuHealSummary: LcuCatalogHealSummary | null = null
  private lastKiwiCatalogSyncAt = 0

  configureCnStats(options: Parameters<CnOverlayCoordinator['configure']>[0]): void {
    this.cnStats.configure(options)
  }
  selectStatsHero(id: string): void {
    this.cnStats.selectHero(id)
  }
  getCnOverlayStatus() {
    return this.cnStats.status()
  }
  suspendCnStats(): void {
    this.cnStats.suspend()
    this.syncController.abort()
  }
  cnPreferencesChanged(): Promise<void> {
    return this.cnStats.preferencesChanged()
  }
  refreshCnStats(mode: 'normal' | 'poll' = 'normal'): Promise<void> {
    return this.cnStats.refresh(mode)
  }

  getBackgroundSyncSignal(): AbortSignal {
    if (!this.cnStats.canSync()) return AbortSignal.abort(new Error('对局期间暂停数据同步'))
    if (this.syncController.signal.aborted) this.syncController = new AbortController()
    return this.syncController.signal
  }

  private fetchRemote(url: string, init: RequestInit): Promise<Response> {
    if (!this.cnStats.canSync()) return Promise.reject(new Error('对局期间暂停数据同步'))
    return fetch(url, {
      ...init,
      signal: AbortSignal.any([this.syncController.signal, ...(init.signal ? [init.signal] : [])])
    })
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.opQueue.then(fn)
    this.opQueue = next.then(
      () => {},
      () => {}
    )
    return next
  }

  async init(): Promise<SeedBundle> {
    const cachedPath = resolveCachedBundlePath()
    const bundled = await readBundledFromDisk()

    let cached: SeedBundle | null = null
    const hasCachedFile = existsSync(cachedPath)
    if (hasCachedFile) {
      try {
        cached = parseSeedBundle(JSON.parse(await readFile(cachedPath, 'utf-8')))
      } catch (err) {
        console.warn('[DataSync] Failed to parse cached seed:', err)
      }
    }

    const isDefaultCache =
      cached &&
      (cached.meta.activeBand === undefined || cached.meta.activeBand === 'all') &&
      (!bundled ||
        (cached.meta.mode === bundled.meta.mode &&
          (cached.meta.seq > bundled.meta.seq ||
            (cached.meta.seq === bundled.meta.seq && cached.meta.patch === bundled.meta.patch))))
    if (cached && isDefaultCache) {
      this.bundle = {
        ...restoreBoundItemEvidence(cached, bundled),
        meta: { ...cached.meta, fromSource: 'cache' }
      }
    } else if (bundled) {
      this.bundle = bundled
      if (hasCachedFile) void this.enqueue(() => writeCachedBundle(bundled)).catch(() => {})
    } else {
      throw new Error('未找到内置种子数据包，请先执行 pnpm fetch-seed')
    }

    await this.cnStats.applyBase(this.bundle)
    return this.bundle!
  }

  getBundle(): SeedBundle {
    if (!this.bundle) throw new Error('DataSyncService 尚未初始化')
    return this.bundle
  }

  getSeedBundle(): SeedBundle {
    return this.cnStats.getSeedBundle() ?? this.getBundle()
  }

  getMeta(): DatasetMetadata {
    return this.getBundle().meta
  }

  getLcuPerksCatalog(): LcuPerksCatalog | null {
    return this.lcuPerksCatalog
  }

  getLcuCatalogHealSummary(): LcuCatalogHealSummary | null {
    return this.lcuHealSummary
  }

  resetLcuCatalogHealState(): void {
    this.lcuHealedPort = null
  }

  async healCatalogFromLcu(
    creds: LcuCredentials,
    readJson: (path: string, maxBytes: number) => Promise<unknown> = (path, maxBytes) =>
      lcuReadOnlyGet<unknown>(creds, path, 4000, maxBytes)
  ): Promise<LcuCatalogHealSummary | null> {
    if (!this.bundle || this.lcuHealedPort === creds.port) return null
    return this.enqueue(async () => {
      if (!this.bundle || this.lcuHealedPort === creds.port) return null
      const base = this.getSeedBundle()
      const result = await readAndMergeLcuStaticCatalog(base, readJson)
      this.lcuHealedPort = creds.port
      this.lcuHealSummary = result.summary
      if (result.summary.perksCount > 0 || result.summary.perkStylesCount > 0) {
        this.lcuPerksCatalog = result.perksCatalog
      }
      if (result.summary.changed) {
        this.bundle = result.bundle
        await this.cnStats.applyBase(this.bundle)
      }
      return result.summary
    })
  }

  async getCachedBundleBytes(): Promise<number> {
    return (await getCachedBundleBytes()) + (await this.cnStats.publicCacheBytes())
  }

  async clearCachedBundle(): Promise<DatasetMetadata> {
    return this.enqueue(async () => {
      const cachedPath = resolveCachedBundlePath()
      if (existsSync(cachedPath)) {
        await rm(cachedPath, { force: true }).catch(() => {})
      }
      const bundled = await readBundledFromDisk()
      if (bundled) this.bundle = bundled
      await this.cnStats.clear(this.getBundle())
      return this.getMeta()
    })
  }

  private async pickMirror(
    signal: AbortSignal
  ): Promise<{ source: 'mirror' | 'github'; baseUrl: string } | null> {
    for (const candidate of MIRROR_BASES) {
      try {
        const res = await this.fetchRemote(`${candidate.baseUrl}/latest.json`, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          headers: { 'Cache-Control': 'no-cache' }
        })
        if (res.ok) return candidate
      } catch {
        // try next
      }
    }
    return null
  }

  async checkAndSync(
    force = false,
    manual = false
  ): Promise<{
    updated: boolean
    meta: DatasetMetadata
    message: string
  }> {
    return this.enqueue(async () => {
      const before = this.getMeta().cnSnapshot
      const beforePublic = this.getMeta().publicSources
      if (!manual) void this.refreshCnStats()
      // A corrupt mirror must not stop an independent supplemental refresh.
      const result = await this.syncBase(force).finally(async () => {
        if (manual && this.cnStats.canSync()) await this.cnStats.refresh('manual')
      })
      const meta = this.getMeta()
      const snapshot = meta.cnSnapshot
      const changed =
        snapshot &&
        (snapshot.generatedAt !== before?.generatedAt ||
          snapshot.patch !== before?.patch ||
          snapshot.matches !== before?.matches)
      const supplemental =
        manual && snapshot && this.cnStats.canSync()
          ? ' · 国服补充' +
            (changed ? '已更新' : '使用本地快照') +
            '（' +
            snapshot.matches.toLocaleString('zh-CN') +
            ' 场）'
          : ''
      const sources = meta.publicSources
      const publicUpdated =
        sources &&
        (sources.aramkit.date !== beforePublic?.aramkit.date ||
          sources.mayhem.date !== beforePublic?.mayhem.date)
      const extra =
        manual && sources && this.cnStats.canSync()
          ? ' · 外部数据源生效 ' + Object.values(sources).filter((s) => s.weight > 0).length + '/2'
          : ''
      return {
        updated: result.updated || Boolean(changed || publicUpdated),
        meta,
        message: result.message + supplemental + extra
      }
    })
  }

  private async syncBase(force: boolean) {
    // Never write a previously fused set of observations back into the seed cache.
    const current = this.getSeedBundle()
    if (!this.cnStats.canSync())
      return {
        updated: false,
        meta: current.meta,
        message: '对局期间暂停数据同步，继续使用当前离线数据'
      }
    const signal = this.getBackgroundSyncSignal()
    const chosenMirror = await this.pickMirror(signal)
    if (!chosenMirror) {
      return {
        updated: false,
        meta: current.meta,
        message: '基础包暂时无法连接，保留本地数据'
      }
    }

    const response = await this.fetchRemote(chosenMirror.baseUrl + '/latest.json', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
    })
    if (!response.ok) throw new Error('拉取 latest.json 失败: HTTP ' + response.status)
    const latestJson = (await response.json()) as RemoteLatestManifest

    if (!isSafeDatasetPath(latestJson?.path)) {
      throw new Error('远程数据集路径非法')
    }

    if (!force && latestJson.seq <= current.meta.seq) {
      const now = Date.now()
      if (now - this.lastKiwiCatalogSyncAt >= KIWI_CATALOG_SYNC_INTERVAL_MS) {
        this.lastKiwiCatalogSyncAt = now
        const live = await syncLiveKiwiAugments(current.augments, signal)
        if (live.addedIds.length > 0) {
          const enriched: SeedBundle = { ...current, augments: live.augments }
          await writeCachedBundle(enriched).catch(() => {})
          this.bundle = enriched
          await this.cnStats.applyBase(enriched)
          return {
            updated: true,
            meta: this.getMeta(),
            message: `基础包无更新（${latestJson.patch} · #${latestJson.seq}），并同步了 ${live.addedIds.length} 项现网新海克斯词典`
          }
        }
      }
      return {
        updated: false,
        meta: this.getMeta(),
        message: `基础包无更新（${latestJson.patch} · 序号 #${latestJson.seq}）`
      }
    }

    const fetchVerifiedJson = async <T>(relPath: string, optional = false): Promise<T> => {
      const fileName = relPath.slice(latestJson.path.length + 1)
      const res = await this.fetchRemote(`${chosenMirror.baseUrl}/${latestJson.path}/${fileName}`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(25000)])
      })
      if (optional && res.status === 404) return {} as T
      if (!res.ok) throw new Error(`拉取 ${fileName} 失败: HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      const expectedSha = latestJson.files?.[fileName]?.sha256
      if (expectedSha && sha256Hex(buf) !== expectedSha) {
        throw new Error(`${fileName} SHA-256 校验不一致`)
      }
      return JSON.parse(buf.toString('utf-8')) as T
    }

    const raw = await fetchDatasetPayload(
      fetchVerifiedJson,
      latestJson.path,
      Boolean(latestJson.bands)
    )
    const refBundle = (await readBundledFromDisk()) || current
    const tables = await materializeDatasetTables(refBundle, raw, signal)
    const extensions = await remoteExtensions(
      refBundle,
      latestJson.patch,
      latestJson.mode,
      raw,
      tables,
      signal
    )
    signal.throwIfAborted()

    const updatedBundle = parseSeedBundle({
      meta: {
        patch: latestJson.patch,
        mode: latestJson.mode,
        modeLabel: latestJson.mode_label || '常规',
        activeBand: 'all',
        bandsAvailable: Boolean(latestJson.bands),
        seq: latestJson.seq,
        matchesValid: latestJson.matches,
        snapshotAt: latestJson.snapshot_at,
        sourceRepo: 'https://github.com/czgreat/aramhex-data',
        license: 'CC BY-NC 4.0',
        syncedAt: new Date().toISOString(),
        fromSource: chosenMirror.source
      },
      ...tables,
      ...extensions
    })
    if (!updatedBundle) throw new Error('远程数据集结构校验失败')

    await writeCachedBundle(updatedBundle)
    this.bundle = updatedBundle
    this.lastKiwiCatalogSyncAt = Date.now()
    await this.cnStats.applyBase(this.bundle)

    return {
      updated: true,
      meta: updatedBundle.meta,
      message: `已同步最新 ${updatedBundle.meta.patch} 版本国服统计（${(
        updatedBundle.meta.matchesValid / 10000
      ).toFixed(0)}万场有效对局）`
    }
  }
}
