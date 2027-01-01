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
const IDLE_INTERVAL = 60_000
const IDLE_LIMIT = 4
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
  private recent: string[] = []
  private idleRequests = 0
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
    this.recent = []
    this.selected = ''
    this.idleRequests = 0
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
    this.idleRequests = 0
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
            if (id === 'aramkit' && next.path !== prior?.path) {
              this.missed.clear()
              this.idleRequests = 0
            }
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

  // Keep recent selections in memory only. The foreground request always takes precedence.
  selectHero(heroId: string) {
    if (!/^[1-9]\d{0,6}$/.test(heroId) || !this.base?.heroes[heroId]) return
    if (this.selected && this.selected !== heroId)
      this.recent = [this.selected, ...this.recent.filter((id) => id !== this.selected)].slice(0, 3)
    this.selected = heroId
    this.scheduleDetail(false)
  }
  private idleHero(base: SeedBundle, feed: Feed) {
    if (this.idleRequests >= IDLE_LIMIT || !this.options.preferences().autoSyncDataOnBoot) return
    const favorites = this.options.preferences().favoriteHeroIds ?? []
    const popular = Object.values(base.heroes)
      .sort((a, b) => b.pickRate - a.pickRate)
      .slice(0, 2)
      .map((h) => h.id)
    return [...favorites, ...this.recent, ...popular].find(
      (id) =>
        /^[1-9]\d{0,6}$/.test(id) &&
        base.heroes[id] &&
        feed.heroes[id] &&
        !feed.details[id] &&
        (this.missed.get(id) ?? 0) <= Date.now()
    )
  }
  private scheduleDetail(manual: boolean) {
    const base = this.base,
      feed = this.feeds.aramkit
    if (
      !base ||
      !feed?.path ||
      !this.enabled('aramkit') ||
      !this.options.canSync() ||
      (!manual && !this.options.preferences().autoSyncDataOnBoot) ||
      !sourceStatus('aramkit', base, feed, true, false).weight
    )
      return
    const selected = this.selected
    const idle =
      !selected ||
      !!feed.details[selected] ||
      !feed.heroes[selected] ||
      (this.missed.get(selected) ?? 0) > Date.now()
    const id = idle ? this.idleHero(base, feed) : selected
    const key = (idle ? 'idle:' : 'current:') + id
    if (this.scheduledFor === key && !manual) return
    clearTimeout(this.pending)
    this.scheduledFor = ''
    if (!id) return
    const signal = this.controller.signal
    this.scheduledFor = key
    this.pending = setTimeout(
      () => {
        this.scheduledFor = ''
        void this.queue(async () => {
          const allowed = () =>
            !signal.aborted &&
            this.options.canSync() &&
            this.enabled('aramkit') &&
            // Restoring an already cached selection does not need a foreground request.
            (this.selected === selected || (idle && !!feed.details[this.selected])) &&
            this.feeds.aramkit === feed &&
            (this.options.preferences().autoSyncDataOnBoot || (manual && !idle))
          if (
            (this.missed.get(id) ?? 0) > Date.now() ||
            !allowed() ||
            !this.base ||
            (idle && this.idleHero(this.base, feed) !== id) ||
            !sourceStatus('aramkit', this.base, feed, true, false).weight
          )
            return
          if (Date.now() < this.nextDetail) {
            this.scheduleDetail(manual)
            return
          }
          this.nextDetail = Date.now() + 4000
          if (idle) this.idleRequests++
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
        })
          .finally(() => {
            if (!signal.aborted && !this.scheduledFor) this.scheduleDetail(false)
          })
          .catch(() => {})
      },
      Math.max(idle ? IDLE_INTERVAL : 700, this.nextDetail - Date.now())
    )
    this.pending.unref?.()
  }
}
