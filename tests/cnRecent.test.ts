import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CnOverlayClient } from '../src/main/data/cnOverlayClient'
import { CnOverlayCache } from '../src/main/data/cnOverlayCache'
import { calibrateCurrent, patchEvidence } from '../src/main/data/cnRecent'
import { mergeCnOverlayIntoBundle } from '../src/main/data/cnOverlayFusion'
import { buildHeroDetailGuide } from '../src/main/data/synergyEngine'
import { buildDeskRanking } from '../src/main/data/deskAnalysis'
import { cnOverlay } from './helpers/cnStatsFixtures'
import { cnIndex } from './helpers/cnIndexFixtures'
import { cnSummary } from './helpers/phase2Fixtures'
import { readSeedBundle } from './helpers/regressionFixtures'

const endpoint = 'https://stats.example.com'
const patch = '16.24'
const day = 86_400_000
const now = Date.parse('2027-01-01T15:05:23.647Z')
function snapshot(count: number, offset = 0) {
  return {
    ...cnOverlay(patch),
    generatedAt: new Date(now + offset).toISOString(),
    matchesCount: count,
    playerSamples: count * 10
  }
}
let directory = ''
async function isolate() {
  directory = await mkdtemp(join(tmpdir(), 'hb-recent-'))
  return new CnOverlayClient(directory, vi.fn())
}
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  if (directory) await rm(directory, { recursive: true, force: true })
  directory = ''
})

describe('国服快照变化与加权', () => {
  const base = readSeedBundle()
  base.meta = {
    ...base.meta,
    patch,
    activeBand: 'all',
    snapshotAt: new Date(now - 9 * day).toISOString()
  }
  const previous = snapshot(1000, -day)
  const current = snapshot(1100)
  const signal = patchEvidence(base, current, previous, now)
  it('近期同项样本充足时影响估计，保留整数样本，变化不超过两点', () => {
    expect(signal).toMatchObject({ freshness: 1, added: 100 })
    const estimate = (old: [number, number]) =>
      calibrateCurrent(100000, 50000, 200, 100, 2, signal, old)
    expect(estimate([100, 0]).smoothedWinRate).toBeCloseTo(0.52)
    expect(estimate([100, 100]).smoothedWinRate).toBeCloseTo(0.48)
    expect(estimate([190, 90]).smoothedWinRate).toBe(0.5)
    expect(estimate([150, 40]).smoothedWinRate).toBe(0.5)
    expect(estimate([250, 110]).smoothedWinRate).toBe(0.5)
    expect(calibrateCurrent(8000, 4000, 29, 29, 2, signal, [3, 3])).toEqual(
      calibrateCurrent(8000, 4000, 29, 29, 2)
    )
    expect(calibrateCurrent(8000, 4000, 100, 65, 2, signal).smoothedWinRate).toBeGreaterThan(
      calibrateCurrent(8000, 4000, 100, 65, 2).smoothedWinRate
    )
  })
  it('忽略陈旧、未来、跨补丁、回退、时间倒序或超过七天的差值', () => {
    expect(patchEvidence(base, current, previous, now + 3 * day).freshness).toBe(0)
    expect(patchEvidence(base, current, previous, now - day).freshness).toBe(0)
    for (const old of [
      snapshot(1200, -day),
      snapshot(100, day),
      snapshot(100, -8 * day),
      { ...previous, patch: '16.23' }
    ]) {
      expect(patchEvidence(base, current, old, now).anchor).toBeNull()
    }
  })
  it('改变真实攻略及数据榜的校准胜率，重复融合保持一致', () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const prior = {
      ...base,
      heroAugments: { '22': [['1048', 10000, 5000, 0] as [string, number, number, number]] }
    }
    const old = snapshot(1000, -day),
      latest = snapshot(1100)
    old.heroAugments = { '22': [['1048', 100, 25]] }
    latest.heroAugments = { '22': [['1048', 200, 100]] }
    const regular = mergeCnOverlayIntoBundle(prior, latest)
    const boosted = mergeCnOverlayIntoBundle(prior, latest, null, old)
    expect(boosted.meta.cnSnapshot).toMatchObject({ matches: 1100, added: 100, boosted: true })
    expect(boosted.heroAugments['22']).toEqual(regular.heroAugments['22'])
    const rate = buildHeroDetailGuide(boosted, '22')!.augments[0].smoothedWinRate
    expect(rate).toBeGreaterThan(0.5)
    expect(buildDeskRanking(boosted)[0].winRate).toBeCloseTo(rate, 3)
    expect(mergeCnOverlayIntoBundle(boosted, latest, null, old).heroAugments['22']).toEqual(
      boosted.heroAugments['22']
    )
    expect(mergeCnOverlayIntoBundle(boosted, null)).toBe(prior)
    expect(prior.meta.cnSnapshot).toBeUndefined()
  })
})

describe('按补丁检查变化', () => {
  it('摘要未变只读一次，更新后增量可重启恢复，对局期间禁止联网', async () => {
    const client = await isolate()
    let active = snapshot(10302, -1800000)
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith('/summary.json'))
        return Response.json({
          ...cnSummary(),
          patch,
          generatedAt: active.generatedAt,
          matchesCount: active.matchesCount,
          playerSamples: active.playerSamples
        })
      if (url.endsWith('/index.json')) return Response.json(cnIndex(active.matchesCount))
      return Response.json(active)
    })
    vi.stubGlobal('fetch', fetcher)
    await client.refresh(endpoint, () => true, false, true, patch)
    fetcher.mockClear()
    const poll = (ok = true) => client.refresh(endpoint, () => ok, false, false, patch, true)
    expect(await poll(false)).toBe(false)
    expect(fetcher).not.toHaveBeenCalled()
    expect(await poll()).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toBe(endpoint + '/api/v1/stats/16.24/summary.json')
    active = snapshot(10350)
    expect(await poll()).toBe(true)
    expect(client.overlay!.matchesCount - client.history!.matchesCount).toBe(48)
    const copy = new CnOverlayClient(directory, vi.fn())
    await copy.load(endpoint, patch)
    expect(copy.history?.matchesCount).toBe(10302)
    expect(copy.overlay?.matchesCount).toBe(10350)
    active = snapshot(10100, -day)
    expect(await poll()).toBe(false)
    expect(client.overlay?.matchesCount).toBe(10350)
    await copy.load('https://elsewhere.example.com', patch)
    expect(copy.history).toBeNull()
    await client.clear()
    expect(await readdir(directory)).toEqual([])
  })
  it('最多保存三个精简检查点，并淘汰超出七天的快照', async () => {
    await isolate()
    const cache = new CnOverlayCache(directory)
    for (let i = 0; i < 13; i++) {
      const active = snapshot(1000 + 100 * i, i * day)
      const prior = await cache.checkpoint(endpoint, patch, active, null, () => true)
      if (i > 0)
        expect(Date.parse(active.generatedAt) - Date.parse(prior!.generatedAt)).toBeLessThanOrEqual(
          7 * day
        )
    }
    expect(
      (await readdir(directory)).filter((p) => p.startsWith('cn-overlay-window-'))
    ).toHaveLength(6)
    expect(
      await cache.checkpoint(endpoint, patch, snapshot(3000, 22 * day), null, () => true, true)
    ).toBeNull()
  })
})
