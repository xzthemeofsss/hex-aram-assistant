import type { SeedBundle, UserPreferences } from '@shared/types'
import type { CnStatsIndex, CnStatsSummary } from '@shared/cnStatsTypes'
import { PublicStatsClient } from './publicStatsClient'
import { CnOverlayClient } from './cnOverlayClient'
import { mergeCnOverlayIntoBundle } from './cnOverlayFusion'

interface Options {
  publicSources?: boolean
  directory: string
  preferences: () => UserPreferences
  canSync: () => boolean
  development: boolean
  onUpdated: () => void
  log: (reason: string) => void
}
/** Own the unfused prior separately so refreshes and toggles cannot count CN evidence twice. */
export class CnOverlayCoordinator {
  private base: SeedBundle | null = null
  private domestic: SeedBundle | null = null
  private community?: PublicStatsClient
  private publish(domestic: SeedBundle) {
    this.domestic = domestic
    this.onBundle(this.community?.apply(domestic) ?? domestic)
  }
  publicCacheBytes() {
    return this.community?.cacheBytes() ?? Promise.resolve(0)
  }
  selectHero(id: string) {
    this.community?.selectHero(id)
  }
  private client: CnOverlayClient | null = null
  private options: Options | null = null
  constructor(private onBundle: (bundle: SeedBundle) => void) {}
  getSeedBundle(): SeedBundle | null {
    return this.base
  }
  configure(options: Options): void {
    this.options = options
    if (options.publicSources)
      this.community = new PublicStatsClient(options, () => {
        if (!this.domestic || !this.base || this.domestic.meta.patch !== this.base.meta.patch)
          return
        this.publish(this.domestic)
        options.onUpdated()
      })
    this.client = new CnOverlayClient(options.directory, options.log)
  }
  status(): {
    overlayPatch: string | null
    overlayMatchesCount: number
    remoteSummary: CnStatsSummary | null
    remoteIndex: CnStatsIndex | null
  } {
    const overlay = this.client?.overlay
    return {
      overlayPatch: overlay?.patch ?? null,
      overlayMatchesCount: overlay?.matchesCount ?? 0,
      remoteSummary:
        this.options?.preferences().enableCnStatsOverlay === false
          ? null
          : (this.client?.remoteSummary ?? null),
      remoteIndex:
        this.options?.preferences().enableCnStatsOverlay === false
          ? null
          : (this.client?.remoteIndex ?? null)
    }
  }
  suspend(): void {
    this.client?.cancel()
    this.community?.suspend()
  }
  canSync(): boolean {
    return this.options?.canSync() ?? true
  }
  async preferencesChanged(): Promise<void> {
    this.suspend()
    if (!this.base) return
    this.onBundle(this.base)
    await this.applyBase(this.base)
    this.options?.onUpdated()
  }
  updateMeta(meta: SeedBundle['meta']): void {
    if (this.base) this.base = { ...this.base, meta }
  }
  async clear(base: SeedBundle): Promise<void> {
    await Promise.all([this.client?.clear(), this.community?.clear()])
    this.base = base
    await this.community?.load(base)
    this.publish(base)
  }
  async applyBase(base: SeedBundle): Promise<void> {
    this.base = base
    const options = this.options,
      client = this.client
    if (!options || !client) return
    if (this.community) await this.community.load(base)
    if (this.base !== base) return
    if (options.preferences().enableCnStatsOverlay === false) {
      this.publish(base)
      void this.community?.refresh().catch(() => {})
      return
    }
    const endpoint = options.preferences().cnStatsEndpoint ?? ''
    await client.load(endpoint, base.meta.patch)
    if (
      this.base !== base ||
      options.preferences().enableCnStatsOverlay === false ||
      options.preferences().cnStatsEndpoint !== endpoint
    )
      return
    this.publish(
      mergeCnOverlayIntoBundle(base, client.overlay, client.fallbackOverlay, client.history)
    )
    void this.refresh()
  }
  async refresh(mode: 'normal' | 'poll' | 'manual' = 'normal'): Promise<void> {
    await Promise.all([this.updateDomestic(mode), this.community?.refresh(mode === 'manual')])
  }
  private async updateDomestic(mode: 'normal' | 'poll' | 'manual'): Promise<void> {
    const options = this.options,
      client = this.client
    if (!options || !client || !this.base || options.preferences().enableCnStatsOverlay === false)
      return
    const endpoint = options.preferences().cnStatsEndpoint ?? ''
    const base = this.base
    const changed = await client.refresh(
      endpoint,
      options.canSync,
      options.development,
      mode === 'manual',
      base.meta.patch,
      mode === 'poll'
    )
    if (
      changed &&
      options.canSync() &&
      options.preferences().enableCnStatsOverlay !== false &&
      options.preferences().cnStatsEndpoint === endpoint &&
      this.base === base
    ) {
      this.publish(
        mergeCnOverlayIntoBundle(base, client.overlay, client.fallbackOverlay, client.history)
      )
      options.onUpdated()
    }
    const allowed = () =>
      options.canSync() &&
      options.preferences().enableCnStatsOverlay !== false &&
      options.preferences().cnStatsEndpoint === endpoint &&
      this.base === base
    if (
      (mode !== 'poll' || changed) &&
      allowed() &&
      (await client.refreshSummary(
        endpoint,
        allowed,
        options.development,
        changed || mode === 'manual'
      ))
    )
      options.onUpdated()
  }
}
