import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SeedBundle, UserPreferences } from '@shared/types'
import { fetchCnJson } from './cnStatsHttp'
import {
  applyPublicStats,
  providers,
  sourceStatus,
  supportsPublic,
  type Provider
} from './publicStatsFusion'
import {
  kitVersion,
  parseFeedCache,
  parseKit,
  parseKitDetail,
  parseMayhem,
  publicPatch,
  type Feed
} from './publicStatsSchema'

const KIT = 'https://data.aramkit.cn/'
const MAYHEM = 'https://mayhemstats.com/data/files/'
const HOUR = 3600000
const CACHE_LIMIT = 10 * 1024 * 1024
interface Options {
  directory: string
  preferences: () => UserPreferences
  canSync: () => boolean
}

export class PublicStatsClient {
  private base?: SeedBundle
  private feeds: Partial<Record<Provider, Feed>> = {}
  private failed = new Set<Provider>()
  private retryAt = { aramkit: 0, mayhem: 0 }
  private serial: Promise<void> = Promise.resolve()
  private controller = new AbortController()
  private active?: Promise<void>
  private pending?: ReturnType<typeof setTimeout>
  private scheduledFor = ''
  private selected = ''
  private nextDetail = 0
  private missed = new Map<string, number>()
  private states = ''
  constructor(
    private options: Options,
    private onChange: () => void
  ) {}

  async cacheBytes() {
    const files = await Promise.all(providers.map((id) => stat(this.path(id)).catch(() => null)))
    return files.reduce((total, file) => total + (file?.size ?? 0), 0)
  }
  private path(id: Provider) {
    return join(this.options.directory, 'public-' + id + '.json')
  }
  private enabled(id: Provider) {
    const prefs = this.options.preferences()
    return (id === 'aramkit' ? prefs.enableAramKit : prefs.enableMayhemStats) !== false
  }
  private queue(fn: () => Promise<void>) {
    const p = this.serial.then(fn)
    this.serial = p.catch(() => {})
    return p
  }
  suspend() {
    this.controller.abort()
    this.controller = new AbortController()
    clearTimeout(this.pending)
    this.scheduledFor = ''
    this.active = undefined
  }
  async clear() {
    this.suspend()
    this.base = undefined
    this.feeds = {}
    this.failed.clear()
    this.missed.clear()
    this.retryAt = { aramkit: 0, mayhem: 0 }
    await this.queue(async () => {
      for (const id of providers)
        for (const suffix of ['', '.tmp']) await rm(this.path(id) + suffix, { force: true })
    })
  }
  async load(base: SeedBundle) {
    const previous = this.base
    this.base = base
    if (
      previous?.meta.patch === base.meta.patch &&
      supportsPublic(previous) === supportsPublic(base)
    )
      return
    this.suspend()
    this.feeds = {}
    this.failed.clear()
    this.missed.clear()
    this.retryAt = { aramkit: 0, mayhem: 0 }
    if (!supportsPublic(base)) return
    await this.queue(async () => {
      for (const id of providers) {
        try {
          const path = this.path(id)
          if ((await stat(path)).size > CACHE_LIMIT) continue
          const feed = parseFeedCache(
            JSON.parse(await readFile(path, 'utf8')),
            base,
            id === 'aramkit'
          )
          if (this.base === base) this.feeds[id] = feed
        } catch {
          /* A missing or partial optional cache never blocks the seed. */
        }
      }
    })
  }
  private status(base: SeedBundle) {
    const info = (id: Provider) =>
      sourceStatus(id, base, this.feeds[id], this.enabled(id), this.failed.has(id))
    return { aramkit: info('aramkit'), mayhem: info('mayhem') }
  }
  apply(base: SeedBundle) {
    const status = this.status(base)
    this.states = status.aramkit.state + status.mayhem.state
    return applyPublicStats(base, this.feeds, status)
  }
  private async save(id: Provider, feed: Feed, allowed: () => boolean) {
    const path = this.path(id)
    const body = JSON.stringify(feed)
    if (Buffer.byteLength(body) > CACHE_LIMIT) throw new Error('Public stats cache too large')
    await mkdir(this.options.directory, { recursive: true })
    try {
      await writeFile(path + '.tmp', body)
      if (allowed()) await rename(path + '.tmp', path)
    } finally {
      await rm(path + '.tmp', { force: true }).catch(() => {})
    }
    if (allowed()) this.feeds[id] = feed
  }
  private async download(
    id: Provider,
    base: SeedBundle,
    read: (path: string, max: number) => Promise<unknown>
  ) {
    if (id === 'mayhem')
      return parseMayhem(
        await read(MAYHEM + publicPatch(base.meta.patch) + '.json', 8 * 1024 * 1024),
        base
      )
    const version = kitVersion(await read(KIT + 'data/versions.json', 65536), base.meta.patch)
    const previous = this.feeds.aramkit
    if (previous?.path === version.path && previous.matches === version.matches)
      return { ...previous, checked: Date.now() }
    const rankings = await read(
      KIT + version.path + '/stats/all/champion-rankings.json',
      256 * 1024
    )
    const dictionary = await read(
      KIT + version.resources + '/zh-CN/resources/augments.json',
      1024 * 1024
    )
    return parseKit(version, rankings, dictionary, base)
  }
  private async read(url: string, max: number, signal: AbortSignal, allowed: () => boolean) {
    if (!allowed()) throw new Error('Sync paused')
    const res = await fetchCnJson(
      url,
      max,
      AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      allowed
    )
    if (res.status !== 200) throw new Error('No matching statistics')
    return res.raw
  }
  refresh(manual = false): Promise<void> {
    const base = this.base
    if (
      !base ||
      !supportsPublic(base) ||
      !this.options.canSync() ||
      (!manual && this.options.preferences().autoSyncDataOnBoot === false)
    )
      return Promise.resolve()
    if (this.active) return this.active
    const signal = this.controller.signal
    const current = () => !signal.aborted && this.options.canSync() && this.base === base
    const run = this.queue(async () => {
      if (!current()) return
      let changed = false
      await Promise.all(
        providers.map(async (id) => {
          const allowed = () => current() && this.enabled(id)
          const prior = this.feeds[id]
          const ttl = id === 'aramkit' ? 6 * HOUR : 12 * HOUR
          const now = Date.now()
          if (
            !allowed() ||
            now < this.retryAt[id] ||
            (prior && !manual && !this.failed.has(id) && now - prior.checked < ttl)
          )
            return
          try {
            const next = await this.download(id, base, (url, max) =>
              this.read(url, max, signal, allowed)
            )
            if (prior && Date.parse(next.date) < Date.parse(prior.date))
              throw new Error('Superseded feed')
            if (!allowed()) return
            await this.save(id, next, allowed)
            if (!allowed()) return
            this.failed.delete(id)
            this.retryAt[id] = Date.now() + 60_000
            if (id === 'aramkit' && next.path !== prior?.path) this.missed.clear()
            changed = true
          } catch {
            if (!allowed()) return
            this.failed.add(id)
            this.retryAt[id] = Date.now() + 15 * 60_000
          }
        })
      )
      if (!current()) return
      const status = this.status(base)
      if (changed || this.states !== status.aramkit.state + status.mayhem.state) this.onChange()
      this.scheduleDetail(manual)
    }).finally(() => {
      if (this.active === run) this.active = undefined
    })
    this.active = run
    return run
  }

  // Debounce quick browsing. Only the current hero's immutable file is requested.
  selectHero(heroId: string) {
    if (!/^[1-9]\d{0,6}$/.test(heroId) || !this.base?.heroes[heroId]) return
    this.selected = heroId
    this.scheduleDetail(false)
  }
  private scheduleDetail(manual: boolean) {
    // Repeated lobby ticks must not restart the same debounce period indefinitely.
    if (this.selected && this.scheduledFor === this.selected && !manual) return
    clearTimeout(this.pending)
    this.scheduledFor = ''
    const id = this.selected,
      feed = this.feeds.aramkit
    if (
      !this.base ||
      !feed?.path ||
      !id ||
      feed.details[id] ||
      !feed.heroes[id] ||
      !this.enabled('aramkit') ||
      !this.options.canSync() ||
      (!manual && !this.options.preferences().autoSyncDataOnBoot) ||
      (this.missed.get(id) ?? 0) > Date.now()
    )
      return
    const signal = this.controller.signal
    this.scheduledFor = id
    this.pending = setTimeout(
      () => {
        this.scheduledFor = ''
        void this.queue(async () => {
          if (this.feeds.aramkit !== feed) {
            if (!signal.aborted && this.selected === id) this.scheduleDetail(manual)
            return
          }
          const allowed = () =>
            !signal.aborted &&
            this.options.canSync() &&
            this.enabled('aramkit') &&
            this.selected === id &&
            this.feeds.aramkit === feed &&
            (manual || this.options.preferences().autoSyncDataOnBoot)
          if (
            (this.missed.get(id) ?? 0) > Date.now() ||
            !allowed() ||
            !this.base ||
            !sourceStatus('aramkit', this.base, feed, true, false).weight
          )
            return
          if (Date.now() < this.nextDetail) {
            this.scheduleDetail(manual)
            return
          }
          this.nextDetail = Date.now() + 4000
          try {
            const raw = await this.read(
              KIT + feed.path + '/stats/all/champion-details/' + id + '.json',
              2 * 1024 * 1024,
              signal,
              allowed
            )
            const detail = parseKitDetail(raw, id, feed)
            if (!allowed()) return
            await this.save(
              'aramkit',
              { ...feed, details: { ...feed.details, [id]: detail } },
              allowed
            )
            if (!signal.aborted && this.feeds.aramkit?.details[id] === detail) this.onChange()
          } catch {
            if (allowed()) this.missed.set(id, Date.now() + 15 * 60_000)
          }
        }).catch(() => {})
      },
      Math.max(700, this.nextDetail - Date.now())
    )
    this.pending.unref?.()
  }
}
