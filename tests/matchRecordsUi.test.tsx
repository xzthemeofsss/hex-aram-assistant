import type { DependencyList, EffectCallback } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MatchRecord, MatchRecordsResult, MatchReview } from '../src/shared/matchRecords'
import { MatchRecords } from '../src/renderer/src/features/records/MatchRecords'
import { RecordReview } from '../src/renderer/src/features/records/RecordReview'
import { ReactHookHarness } from './helpers/reactHookHarness'
import { readSeedBundle } from './helpers/regressionFixtures'
import { clickText } from './helpers/reactTreeUtils'

const mocks = vi.hoisted(() => ({
  hooks: null as ReactHookHarness | null,
  openExternal: vi.fn<(url: string) => Promise<void>>(),
  history: vi.fn<() => Promise<MatchRecordsResult>>(),
  review: vi.fn<(index: number) => Promise<MatchReview | null>>()
}))
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) =>
      mocks.hooks ? mocks.hooks.useState(initial) : react.useState(initial),
    useEffect: (effect: EffectCallback, deps?: DependencyList) =>
      mocks.hooks ? mocks.hooks.useEffect(effect, deps) : react.useEffect(effect, deps)
  }
})

const { heroes, items, augments } = readSeedBundle()
const catalog = { heroes, items, augments, onSelectHero: vi.fn() }
const record: MatchRecord = {
  heroId: '22',
  win: true,
  startedAt: 1_796_200_000_000,
  durationSec: 1300,
  kills: 7,
  deaths: 0,
  assists: 13,
  level: 16,
  gold: 17201,
  damage: 36918,
  damageTaken: 14700,
  augmentIds: ['1048'],
  itemIds: ['3031']
}

let hooks: ReactHookHarness
beforeEach(() => {
  hooks = new ReactHookHarness()
  vi.stubGlobal('window', {
    hexbuddy: {
      getMatchRecords: mocks.history,
      getMatchReview: mocks.review,
      openExternal: mocks.openExternal
    }
  })
})
afterEach(() => {
  hooks.unmount()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function render(component: () => React.ReactElement) {
  mocks.hooks = hooks
  const tree = await hooks.flush(component)
  mocks.hooks = null
  return { tree, html: renderToStaticMarkup(tree) }
}

describe('recent matches and review', () => {
  it('lets the player retry a disconnected client and see real record totals', async () => {
    mocks.history.mockResolvedValueOnce({ status: 'offline' }).mockResolvedValueOnce({
      status: 'ready',
      matches: [record, { ...record, startedAt: 1_796_198_000_000, win: false, deaths: 8 }]
    })
    const page = () => MatchRecords(catalog)
    const offline = await render(page)
    expect(offline.html).toContain('连接客户端后查看最近对局')
    clickText(offline.tree, '刷新战绩')
    const ready = await render(page)
    for (const text of [
      '50.0%',
      '5.00',
      '1 胜',
      '1 负',
      '21:40',
      '艾希',
      '珠光护手',
      '无尽之刃',
      '展开第 2 场复盘'
    ]) {
      expect(ready.html).toContain(text)
    }
    expect(mocks.review).not.toHaveBeenCalled()
  })

  it('opens the fixed score URL only on a click without sending account or match data', async () => {
    mocks.history.mockResolvedValueOnce({ status: 'ready', matches: [record] })
    const page = await render(() => MatchRecords(catalog))
    expect(mocks.openExternal).not.toHaveBeenCalled()
    expect(page.html).toContain('需登录 Hexdata')
    await clickText(page.tree, '海斗查分 ↗')
    expect(mocks.openExternal).toHaveBeenCalledExactlyOnceWith(
      'https://hexdata.com.cn/matchmaking-position'
    )
  })

  it('retries delayed post-game updates, keeps previous games on errors and stops on settlement', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_796_210_000_000)
    const fresh = { ...record, startedAt: Date.now() - 1_300_000, kills: 29 }
    mocks.history
      .mockResolvedValueOnce({ status: 'ready', matches: [record] })
      .mockResolvedValueOnce({ status: 'unavailable' })
      .mockResolvedValueOnce({ status: 'ready', matches: [fresh, record] })
    const page = () => MatchRecords({ ...catalog, postGame: true })
    await render(page)
    await vi.advanceTimersByTimeAsync(6000)
    expect((await render(page)).html).toContain('艾希')
    await vi.advanceTimersByTimeAsync(12000)
    expect((await render(page)).html).toContain('2 场')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mocks.history).toHaveBeenCalledTimes(3)
  })

  it('cancels outstanding settlement retries when the page closes', async () => {
    vi.useFakeTimers()
    mocks.history.mockResolvedValueOnce({ status: 'ready', matches: [] })
    await render(() => MatchRecords({ ...catalog, postGame: true }))
    hooks.unmount()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mocks.history).toHaveBeenCalledOnce()
  })

  it('shows both teams and computes contribution only from a complete allied side', async () => {
    const teammates = [31, 32, 33, 34].map((id) => ({ ...record, heroId: String(id) }))
    const opponents = [35, 36, 37, 38, 39].map((id) => ({
      ...record,
      win: false,
      heroId: String(id)
    }))
    mocks.review.mockResolvedValueOnce({ player: record, teammates, opponents })
    const { html } = await render(() => RecordReview({ catalog, record, index: 2 }))
    expect(mocks.review).toHaveBeenCalledWith(2)
    for (const text of [
      '我方数据',
      '敌方数据',
      '35 次击杀',
      '57.1%',
      '20.0%',
      '36,918',
      '珠光护手',
      '无尽之刃'
    ])
      expect(html).toContain(text)
  })

  it('preserves personal stats and does not invent team shares when details fail', async () => {
    mocks.review.mockRejectedValueOnce(new Error('private'))
    const { html } = await render(() => RecordReview({ catalog, record, index: 0 }))
    expect(html).toContain('仅显示个人数据')
    expect(html).toContain('36,918')
    expect(html).not.toMatch(/private|0\.0%|敌方数据/)
  })
})
