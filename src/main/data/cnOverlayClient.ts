import { parseCnStatsEndpoint } from '@shared/cnStatsEndpoint'
import { parseCnStatsIndex, parseCnStatsOverlay, parseCnStatsSummary } from '@shared/cnStatsSchema'
import type { CnStatsOverlay } from '@shared/cnStatsTypes'
import { isAdjacentMinorPatch } from './cnOverlayFusion'
import {
  CnOverlayCache,
  CN_OVERLAY_MAX_BYTES,
  type CnSnapshot,
  type SnapshotSlot
} from './cnOverlayCache'
import { fetchCnJson } from './cnStatsHttp'
import { classifyNetworkError } from './networkError'
import { CnSummaryClient } from './cnSummaryClient'

export class CnOverlayClient {
  overlay: CnStatsOverlay | null = null
  fallbackOverlay: CnStatsOverlay | null = null
  history: CnStatsOverlay | null = null
  private summary = new CnSummaryClient()
  get remoteSummary() {
    return this.summary.value
  }
  get remoteIndex() {
    return this.summary.index
  }
  refreshSummary(
    endpoint: string,
    canSync: () => boolean,
    development: boolean,
    force = false
  ): Promise<boolean> {
    return this.summary.refresh(endpoint, canSync, development, force)
  }
  private controller: AbortController | null = null
  private endpoint = ''
  private targetPatch = ''
  private inFlight: Promise<boolean> | null = null
  private requestKey = ''
  private lastAttempt = 0
  private snapshots: Partial<Record<SnapshotSlot, CnSnapshot>> = {}
  private cache: CnOverlayCache
  constructor(
    directory: string,
    private log: (reason: string) => void
  ) {
    this.cache = new CnOverlayCache(directory)
  }
  async load(endpoint: string, targetPatch = ''): Promise<void> {
    if (this.endpoint === endpoint && this.targetPatch === targetPatch) return
    this.cancel()
    this.summary.clear()
    this.endpoint = endpoint
    this.targetPatch = targetPatch
    this.overlay = null
    this.history = null
    this.fallbackOverlay = null
    this.snapshots = {}
    this.lastAttempt = 0
    const cached = await Promise.all(
      (['legacy', 'primary', 'fallback'] as const).map(
        async (slot) => [slot, await this.cache.load(slot, endpoint, targetPatch)] as const
      )
    )
    if (this.endpoint !== endpoint || this.targetPatch !== targetPatch) return
    for (const [slot, snapshot] of cached) if (snapshot) this.snapshots[slot] = snapshot
    const primary = this.snapshots.primary?.overlay,
      fallback = this.snapshots.fallback?.overlay
    const legacy = this.snapshots.legacy?.overlay
    this.overlay = targetPatch
      ? primary?.patch === targetPatch && primary.matchesCount >= 10
        ? primary
        : legacy &&
            (legacy.patch === targetPatch || isAdjacentMinorPatch(legacy.patch, targetPatch))
          ? legacy
          : null
      : (legacy ?? null)
    this.fallbackOverlay =
      targetPatch &&
      fallback &&
      isAdjacentMinorPatch(fallback.patch, targetPatch) &&
      fallback.matchesCount >= 50
        ? fallback
        : null
    const active = () => this.endpoint === endpoint && this.targetPatch === targetPatch
    if (this.overlay?.patch === targetPatch) {
      const history = await this.cache.checkpoint(
        endpoint,
        targetPatch,
        this.overlay,
        null,
        active,
        true
      )
      if (active()) this.history = history
    }
  }
  cancel(): void {
    this.controller?.abort()
    this.controller = null
    this.summary.cancel()
  }
  async clear(): Promise<void> {
    this.cancel()
    this.summary.clear()
    await this.inFlight
    this.overlay = null
    this.history = null
    this.fallbackOverlay = null
    this.snapshots = {}
    this.endpoint = ''
    this.targetPatch = ''
    this.lastAttempt = 0
    await this.cache.clear()
  }
  refresh(
    endpoint: string,
    canSync: () => boolean,
    development: boolean,
    force = false,
    targetPatch = '',
    poll = false
  ): Promise<boolean> {
    const origin = parseCnStatsEndpoint(endpoint, development)
    if (!origin || new URL(origin).hostname.endsWith('.invalid') || !canSync())
      return Promise.resolve(false)
    if (this.inFlight) {
      if (this.requestKey === `${origin}|${targetPatch}`) return this.inFlight
      this.cancel()
      return this.inFlight.then(() =>
        this.refresh(origin, canSync, development, force, targetPatch, poll)
      )
    }
    if (
      this.endpoint === origin &&
      this.targetPatch === targetPatch &&
      !force &&
      !poll &&
      Date.now() - this.lastAttempt < 1_800_000
    )
      return Promise.resolve(false)
    this.requestKey = `${origin}|${targetPatch}`
    const work = this.download(origin, targetPatch, canSync, poll)
      .catch((error: unknown) => {
        this.lastAttempt = Date.now() - 1_500_000
        if (canSync() && this.endpoint === origin && this.targetPatch === targetPatch)
          this.log(classifyNetworkError(error))
        return false
      })
      .finally(() => {
        if (this.inFlight === work) this.inFlight = null
      })
    this.inFlight = work
    return work
  }
  private async download(
    endpoint: string,
    targetPatch: string,
    canSync: () => boolean,
    poll: boolean
  ): Promise<boolean> {
    await this.load(endpoint, targetPatch)
    if (!canSync() || this.endpoint !== endpoint || this.targetPatch !== targetPatch) return false
    const controller = (this.controller = new AbortController())
    const allowed = () =>
      !controller.signal.aborted &&
      this.controller === controller &&
      canSync() &&
      this.endpoint === endpoint &&
      this.targetPatch === targetPatch
    const request = (path: string, max: number, etag = '') =>
      fetchCnJson(
        `${endpoint}/api/v1/stats/${path}`,
        max,
        AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        allowed,
        etag
      )
    // The per-patch summary is tiny. Leave the last full check timestamp intact
    // when the publication has not changed so legacy servers can still reconcile.
    if (poll && this.overlay?.patch === targetPatch && /^\d{2}\.\d{1,2}$/.test(targetPatch)) {
      const res = await request(targetPatch + '/summary.json', 16 * 1024)
      if (!allowed()) return false
      if (res.status !== 404) {
        const summary = parseCnStatsSummary(res.raw)
        if (!summary || summary.patch !== targetPatch) throw new Error('Invalid patch summary')
        if (
          Date.parse(summary.generatedAt) <= Date.parse(this.overlay.generatedAt) &&
          summary.matchesCount === this.overlay.matchesCount
        )
          return false
      } else if (Date.now() - this.lastAttempt < 1_800_000) return false
    }
    this.lastAttempt = Date.now()
    const snapshot = async (
      slot: SnapshotSlot,
      path: string,
      expectedPatch?: string
    ): Promise<CnStatsOverlay | null> => {
      const prior = this.snapshots[slot]
      const response = await request(
        path,
        CN_OVERLAY_MAX_BYTES,
        prior?.path === path ? prior.etag : ''
      )
      if (response.status === 304) {
        if (!prior || prior.path !== path) throw new Error('Unexpected overlay 304')
        return prior.overlay
      }
      if (response.status === 404) {
        if (slot === 'primary' && prior?.overlay.patch === expectedPatch) {
          throw new Error('Published snapshot temporarily unavailable')
        }
        return null
      }
      const overlay = parseCnStatsOverlay(response.raw)
      if (!overlay || (expectedPatch && overlay.patch !== expectedPatch))
        throw new Error('Invalid overlay schema or patch')
      if (
        slot === 'legacy' &&
        overlay.matchesCount < 10 &&
        this.overlay &&
        this.overlay.matchesCount >= 100 &&
        isAdjacentMinorPatch(this.overlay.patch, overlay.patch)
      )
        return this.overlay
      if (
        prior?.overlay.patch === overlay.patch &&
        Date.parse(overlay.generatedAt) < Date.parse(prior.overlay.generatedAt)
      )
        throw new Error('Outdated stats response')
      const next = { overlay, path, etag: response.etag }
      await this.cache.save(slot, endpoint, targetPatch, next, allowed)
      if (!allowed()) return null
      this.snapshots[slot] = next
      return overlay
    }
    const response = await request('index.json', 16 * 1024)
    let primary: CnStatsOverlay | null,
      fallback: CnStatsOverlay | null = null
    if (response.status === 404) primary = await snapshot('legacy', 'latest.json')
    else {
      const index = parseCnStatsIndex(response.raw)
      if (!index) throw new Error('Invalid stats index')
      const patch = targetPatch || index.activePatch
      const current = index.patches.find((row) => row.patch === patch)
      const previous = index.patches.find((row) => isAdjacentMinorPatch(row.patch, patch))
      primary =
        current && current.matchesCount >= 10
          ? await snapshot('primary', `${patch}/cn-overlay.json`, patch)
          : null
      if (previous && previous.matchesCount >= 50 && (current?.matchesCount ?? 0) < 300) {
        fallback = await snapshot('fallback', `${previous.patch}/cn-overlay.json`, previous.patch)
      }
    }
    if (!allowed()) return false
    // Retired snapshots must also retire on disk, so a restart cannot resurrect their old ETags.
    const retired: SnapshotSlot[] = response.status === 404 ? ['primary', 'fallback'] : ['legacy']
    if (response.status !== 404) {
      if (!primary) retired.push('primary')
      if (!fallback) retired.push('fallback')
    }
    for (const slot of retired) {
      await this.cache.remove(slot)
      if (!allowed()) return false
      delete this.snapshots[slot]
    }
    let history: CnStatsOverlay | null = null
    if (primary && primary.patch === targetPatch) {
      history = await this.cache
        .checkpoint(endpoint, targetPatch, primary, this.overlay, allowed)
        .catch(() => null)
    }
    if (!allowed()) return false
    const changed =
      history?.generatedAt !== this.history?.generatedAt ||
      JSON.stringify([this.overlay, this.fallbackOverlay]) !== JSON.stringify([primary, fallback])
    this.overlay = primary
    this.history = history
    this.fallbackOverlay = fallback
    return changed
  }
}
