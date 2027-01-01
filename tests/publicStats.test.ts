import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { DEFAULT_USER_PREFERENCES, sanitizeUserPreferences } from '../src/shared/configSchema'
import { CnOverlayCoordinator } from '../src/main/data/cnOverlayCoordinator'
import { PublicStatsClient } from '../src/main/data/publicStatsClient'
import {
  kitVersion,
  parseMayhem,
  parseKit,
  parseKitDetail,
  parseFeedCache
} from '../src/main/data/publicStatsSchema'
import { sourceStatus, applyPublicStats } from '../src/main/data/publicStatsFusion'
import { buildHeroDetailGuide } from '../src/main/data/synergyEngine'
import { scoringBaseline } from '../src/main/ai/scoringBaseline'
import { readSeedBundle, makeGameState } from './helpers/regressionFixtures'

const seed = readSeedBundle()
const base = {
  ...seed,
  meta: {
    ...seed.meta,
    mode: 'normal',
    activeBand: 'all' as const,
    patch: '16.24',
    snapshotAt: '2026-12-23T00:00:00Z'
  },
  heroes: { '157': { ...seed.heroes['157'], smoothedWinRate: 0.5 } },
  heroAugments: { '157': [['3048', 10000, 5000, 0] as [string, number, number, number]] },
  heroItems: { '157': [['3031', 10000, 5000] as [string, number, number]] }
}
const now = Date.parse('2027-01-01T15:00:00Z')
const versions = {
  versions: [
    {
      version: '16.24',
      dataDate: '2026-12-31',
      dataPath: 'data/16.24-20261231-123456789abc',
      resourcePath: 'resources/16.24-abcdef123456',
      allMatches: 1000
    }
  ]
}
const roster = { rows: [{ id: 157, sampleCount: 10000, winRate: 0.5 }] }
const dict = { 3048: { name: base.augments['3048'].name, rarity: base.augments['3048'].rarity } }
const row = [{ id: 3048, sampleCount: 1200, winRate: 0.7 }]
const hero = {
  champion: { id: 157, stats: roster.rows[0] },
  augments: { all: row, stages: { 1: row, 2: row, 3: row, 4: row } },
  items: { unfiltered: { all: [{ ...row[0], id: 3031 }] } }
}
const ms = {
  patch: '26.24',
  queue_id: 2400,
  generated_at: '2027-01-01T12:00:00.000Z',
  matches: 1000,
  champions: [{ champion_id: 157, games: 10000, wins: 5000 }],
  champion_augments: [{ champion_id: 157, augment_id: 3048, picks: 200, wins: 140 }],
  champion_items: [{ champion_id: 157, item_id: 3031, picks: 200, wins: 120 }]
}
let directory = ''
const fixture = (url: string) => {
  if (url.endsWith('versions.json')) return versions
  if (url.endsWith('rankings.json')) return roster
  if (url.endsWith('resources/augments.json')) return dict
  if (url.endsWith('champion-details/157.json')) return hero
  if (url === 'https://mayhemstats.com/data/files/26.24.json') return ms
  throw new Error('unexpected request')
}
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'public-stats-'))
  vi.useFakeTimers()
  vi.setSystemTime(now)
})
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  await rm(directory, { recursive: true, force: true })
})
function scenario() {
  const prefs = { ...DEFAULT_USER_PREFERENCES, enableCnStatsOverlay: false }
  let idle = false,
    bundle: typeof seed = base
  const options = {
    directory,
    publicSources: true,
    preferences: () => prefs,
    canSync: () => idle,
    development: false,
    log: vi.fn(),
    onUpdated: vi.fn()
  }
  const c = new CnOverlayCoordinator((b) => (bundle = b))
  c.configure(options)
  return {
    prefs,
    c,
    options,
    get: () => bundle,
    allow: (value = true) => {
      idle = value
    }
  }
}
describe('公开统计来源', () => {
  it('拒绝其他队列、非法路径、错版、越界和重复计数', () => {
    for (const bad of [
      { queue_id: 450 },
      { patch: '26.23' },
      { matches: 1001 },
      { champions: [{ champion_id: 157, games: 10000, wins: 20000 }] },
      { champion_items: [...ms.champion_items, ...ms.champion_items] },
      { generated_at: '2030-01-01T00:00:00Z' }
    ])
      expect(() => parseMayhem({ ...ms, ...bad }, base)).toThrow()
    for (const dataPath of [
      'https://example.org/a',
      'data/16.24-20261231-../abc',
      'data/16.25-20261231-123456789abc'
    ])
      expect(() =>
        kitVersion({ versions: [{ ...versions.versions[0], dataPath }] }, '16.24')
      ).toThrow()
    const kit = parseKit(kitVersion(versions, '16.24'), roster, dict, base)
    expect(() => parseKitDetail(hero, '99', kit)).toThrow()
    expect(() => parseFeedCache({ ...kit, heroes: { 157: [10000, 7] } }, base, true)).toThrow()
    expect(() => parseFeedCache(kit, base, false)).toThrow()
  })
  it('保留原始局数和种子，校准胜率并使用真实轮次；不匹配的卡牌不采用', () => {
    const kit = parseKit(kitVersion(versions, '16.24'), roster, dict, base)
    kit.details['157'] = parseKitDetail(hero, '157', kit)
    const mayhem = parseMayhem(ms, base)
    function apply() {
      return applyPublicStats(
        base,
        { aramkit: kit, mayhem },
        {
          aramkit: sourceStatus('aramkit', base, kit, true, false),
          mayhem: sourceStatus('mayhem', base, mayhem, true, false)
        }
      )
    }
    const fused = apply()
    expect(fused.heroes['157'].games).toBe(base.heroes['157'].games)
    expect(fused.heroAugments).toBe(base.heroAugments)
    expect(fused.heroItems).toBe(base.heroItems)
    expect(fused.cnCalibratedWinRates?.['item:157:3031']).toBeCloseTo(0.515)
    const guide = buildHeroDetailGuide(fused, '157')!
    expect(guide.augments[0].smoothedWinRate).toBeCloseTo(0.515)
    expect(guide.augments[0].stageStats?.['1']).toMatchObject({ games: 1200, winRate: 0.7 })
    expect(
      scoringBaseline(fused, makeGameState(), '157', '3048', guide, guide.augments[0]).hasStage
    ).toBe(true)
    expect(base.meta.publicSources).toBeUndefined()
    kit.dictionary!['3048'] = ['另一张卡', 'prismatic']
    mayhem.details['157'].augments['3048'] = [99, 0.99]
    expect(apply().cnCalibratedWinRates?.['augment:157:3048']).toBeUndefined()
    expect(apply().kitStages?.['157:1:3048']).toBeUndefined()
  })
  it('排除高分段、活动规则、旧数据和超过七天的缓存', () => {
    const feed = parseMayhem(ms, base)
    for (const meta of [
      { activeBand: 'high' as const },
      { mode: 'event' },
      { patch: '17.1' },
      { snapshotAt: '2027-01-01T14:00:00Z' }
    ]) {
      expect(
        sourceStatus('mayhem', { ...base, meta: { ...base.meta, ...meta } }, feed, true, false)
          .weight
      ).toBe(0)
    }
    expect(sourceStatus('mayhem', base, feed, true, false, now + 8 * 86400000).state).toBe(
      'outdated'
    )
  })
  it('国服增强独立关闭时仍可刷新，合并并发，按需拉取详情，退出重启和清空', async () => {
    const request = vi.fn(async (url: string) => Response.json(fixture(url)))
    vi.stubGlobal('fetch', request)
    const s = scenario()
    await s.c.applyBase(base)
    await s.c.refresh('manual')
    expect(request).not.toHaveBeenCalled()
    s.allow()
    await Promise.all([s.c.refresh('manual'), s.c.refresh('poll')])
    expect(request).toHaveBeenCalledTimes(4)
    expect(s.get().meta.publicSources?.mayhem.state).toBe('active')
    expect(s.get().meta.publicSources?.aramkit.details).toBe(0)
    s.c.selectHero('../bad')
    s.c.selectHero('157')
    s.c.selectHero('157')
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(250)
      await s.c.refresh('poll')
    }
    expect(await s.c.publicCacheBytes()).toBeGreaterThan(0)
    await vi.waitFor(() => expect(s.get().meta.publicSources?.aramkit.details).toBe(1))
    await s.c.refresh('poll')
    expect(request).toHaveBeenCalledTimes(5)
    const offline = scenario()
    await offline.c.applyBase(base)
    expect(offline.get().kitStages).toEqual(s.get().kitStages)
    expect(offline.get().cnCalibratedWinRates).toEqual(s.get().cnCalibratedWinRates)
    offline.prefs.enableAramKit = false
    await offline.c.preferencesChanged()
    expect(offline.get().meta.publicSources?.aramkit.state).toEqual('paused')
    expect(offline.get().kitStages?.['157:1:3048']).toBeUndefined()
    offline.prefs.enableMayhemStats = false
    await offline.c.preferencesChanged()
    expect(offline.get().cnCalibratedWinRates).toBeUndefined()
    expect(sanitizeUserPreferences(offline.prefs).enableAramKit).toBe(false)
    expect(sanitizeUserPreferences(offline.prefs).enableMayhemStats).toBe(false)
    await offline.c.clear(base)
    expect(await readdir(directory)).toEqual([])
  })
  it('自动同步关闭时仅手动读取；单站故障和旧回复不会覆盖缓存', async () => {
    const s = scenario()
    const request = vi.fn(async (url: string) => Response.json(fixture(url)))
    vi.stubGlobal('fetch', request)
    s.prefs.autoSyncDataOnBoot = false
    s.allow()
    await s.c.applyBase(base)
    await s.c.refresh('poll')
    expect(request).not.toHaveBeenCalled()
    await s.c.refresh('manual')
    vi.setSystemTime(now + 3600000)
    request.mockImplementation(async (url) =>
      Response.json(
        url.includes('mayhemstats') ? { ...ms, generated_at: '2026-12-25T13:00:00Z' } : fixture(url)
      )
    )
    await s.c.refresh('manual')
    expect(s.get().meta.publicSources?.mayhem).toMatchObject({
      state: 'cached',
      date: ms.generated_at
    })
    expect(s.get().meta.publicSources?.aramkit.state).toBe('active')
    await writeFile(join(directory, 'public-mayhem.json'), 'invalid')
    const offline = scenario()
    await offline.c.applyBase(base)
    expect(offline.get().meta.publicSources?.mayhem.weight).toBe(0)
    expect(offline.get().meta.publicSources?.aramkit.weight).toBe(0.25)
  })
  it('启动时不访问未启用的站点，连续刷新保持同一份结果并忽略无效英雄', async () => {
    const s = scenario()
    s.prefs.enableMayhemStats = false
    const request = vi.fn(async (url: string) => Response.json(fixture(url)))
    vi.stubGlobal('fetch', request)
    s.allow()
    await s.c.applyBase(base)
    await s.c.refresh()
    expect(request).toHaveBeenCalledTimes(3)
    expect(s.get().meta.publicSources?.mayhem.state).toBe('paused')
    s.c.selectHero('../157')
    await vi.advanceTimersByTimeAsync(5000)
    expect(request).toHaveBeenCalledTimes(3)
    const initial = s.get().heroes
    vi.setSystemTime(now + 7 * 3600000)
    await s.c.refresh('poll')
    expect(request).toHaveBeenCalledTimes(4)
    expect(s.get().heroes).toEqual(initial)
    expect(s.get().meta.publicSources?.aramkit.state).toBe('active')
    vi.setSystemTime(now + 9 * 86400000)
    await s.c.refresh('poll')
    expect(s.get().meta.publicSources?.aramkit.state).toBe('outdated')
    expect(s.get().heroes).toEqual(base.heroes)
  })
  it('空闲时优先预载收藏，选中的英雄插队，达到上限后停止且重启复用缓存', async () => {
    const s = scenario()
    s.prefs.enableMayhemStats = false
    const ids = ['157', '99', '22', '11', '41', '4', '13', '40']
    const full = { ...base, heroes: Object.fromEntries(ids.map((id) => [id, seed.heroes[id]])) }
    const rows = ids.map((id) => ({ id: Number(id), sampleCount: 1250, winRate: 0.5 }))
    const requested: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('rankings.json')) return Response.json({ rows })
        const stats = rows.find((r) => url.endsWith('champion-details/' + r.id + '.json'))
        if (!stats) return Response.json(fixture(url))
        requested.push(String(stats.id))
        return Response.json({ ...hero, champion: { id: stats.id, stats } })
      })
    )
    s.prefs.favoriteHeroIds = ['99', '22', '11', '41', '4', '13']
    await s.c.applyBase(full)
    s.allow()
    await s.c.refresh()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(requested).toEqual([])
    s.c.selectHero('157')
    await vi.advanceTimersByTimeAsync(700)
    await vi.waitFor(() => expect(s.get().meta.publicSources?.aramkit.details).toBe(1))
    expect(requested).toEqual(['157'])
    await vi.advanceTimersByTimeAsync(59_000)
    expect(requested).toHaveLength(1)
    for (let i = 2; i <= 5; i++) {
      await vi.advanceTimersByTimeAsync(i === 2 ? 1000 : 60_000)
      await vi.waitFor(() => expect(s.get().meta.publicSources?.aramkit.details).toBe(i))
    }
    await vi.advanceTimersByTimeAsync(300_000)
    expect(requested).toEqual(['157', '99', '22', '11', '41'])
    const offline = scenario()
    await offline.c.applyBase(full)
    expect(offline.get().meta.publicSources?.aramkit.details).toBe(5)
    expect(offline.get().meta.publicSources?.aramkit.heroSamples?.['99']).toBe(1250)
    expect(requested).toHaveLength(5)
  })

  it('启动时恢复已缓存的英雄不会推迟其他英雄的空闲预载', async () => {
    const s = scenario()
    s.prefs.enableMayhemStats = false
    s.prefs.favoriteHeroIds = ['99']
    const full = { ...base, heroes: { ...base.heroes, '99': seed.heroes['99'] } }
    const rows = [157, 99].map((id) => ({ id, sampleCount: 5000, winRate: 0.5 }))
    const kit = parseKit(kitVersion(versions, '16.24'), { rows }, dict, full)
    kit.details['157'] = parseKitDetail(
      { ...hero, champion: { id: 157, stats: rows[0] } },
      '157',
      kit
    )
    await writeFile(join(directory, 'public-aramkit.json'), JSON.stringify(kit))
    const request = vi.fn(async () =>
      Response.json({ ...hero, champion: { id: 99, stats: rows[1] } })
    )
    vi.stubGlobal('fetch', request)
    await s.c.applyBase(full)
    s.allow()
    await s.c.refresh()
    await vi.advanceTimersByTimeAsync(1000)
    s.c.selectHero('157')
    await vi.advanceTimersByTimeAsync(59_000)
    expect(request).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(s.get().meta.publicSources?.aramkit.details).toBe(2))
  })

  it('空闲预载遵守自动同步、来源开关与选人暂停，手动同步不批量预载', async () => {
    const s = scenario()
    const request = vi.fn(async (url: string) => Response.json(fixture(url)))
    vi.stubGlobal('fetch', request)
    s.prefs.autoSyncDataOnBoot = false
    s.prefs.favoriteHeroIds = ['157']
    await s.c.applyBase(base)
    s.allow()
    await s.c.refresh('manual')
    await vi.advanceTimersByTimeAsync(120_000)
    expect(request).toHaveBeenCalledTimes(4)
    s.prefs.autoSyncDataOnBoot = true
    await s.c.refresh()
    await vi.advanceTimersByTimeAsync(30000)
    s.allow(false)
    s.c.suspend()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(request).toHaveBeenCalledTimes(4)
    s.allow()
    await s.c.refresh()
    s.prefs.enableAramKit = false
    await vi.advanceTimersByTimeAsync(120_000)
    expect(request).toHaveBeenCalledTimes(4)
    s.prefs.enableAramKit = true
    await s.c.refresh()
    await vi.advanceTimersByTimeAsync(60000)
    await vi.waitFor(() => expect(s.get().meta.publicSources?.aramkit.details).toBe(1))
    expect(request).toHaveBeenCalledTimes(5)
  })

  it('进入对局会丢弃在途响应，不写缓存也不触发后续请求', async () => {
    const s = scenario()
    const client = new PublicStatsClient(s.options, s.options.onUpdated)
    const request = vi.fn(async (url: string) => {
      await new Promise((r) => setTimeout(r, 300))
      return Response.json(fixture(url))
    })
    vi.stubGlobal('fetch', request)
    await client.load(base)
    s.allow()
    const done = client.refresh()
    await vi.advanceTimersByTimeAsync(5)
    client.suspend()
    s.allow(false)
    await vi.advanceTimersByTimeAsync(500)
    await done
    expect(request).toHaveBeenCalledTimes(2)
    expect(await readdir(directory)).toEqual([])
    expect(s.options.onUpdated).not.toHaveBeenCalled()
  })
})
