import { type DependencyList, type EffectCallback } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'
import { ReactHookHarness } from './helpers/reactHookHarness'
import { deferred } from './helpers/reactTreeUtils'
import type { TeamForm } from '../src/shared/matchRecords'
import { adviseLineup } from '../src/shared/teamAdvisor'
import { TeamAdvisor } from '../src/renderer/src/features/team/TeamAdvisor'
import { applyPlan, loadDraft, saveDraft } from '../src/renderer/src/features/team/draft'
import { useTeamForm } from '../src/renderer/src/features/team/useTeamForm'
import { HudChampSelectBriefCard } from '../src/renderer/src/features/hud/components/HudChampSelectBriefCard'
import { HudSubsetCardCompare } from '../src/renderer/src/features/hud/components/HudSubsetCardCompare'

const mocks = vi.hoisted(() => ({ hooks: null as ReactHookHarness | null }))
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

const { heroes } = readSeedBundle()
const state = makeGameState({
  connectionMode: 'lcu-champ-select',
  myHeroId: '1',
  allyHeroIds: ['1', '50', '99', '101', '103'],
  benchHeroIds: ['54', '22']
})
const props = {
  heroes,
  hudUiScale: 1,
  clientEffective: { x: 0, y: 0, width: 1280, height: 720 },
  simple: true
}
afterEach(() => {
  mocks.hooks?.unmount()
  mocks.hooks = null
  vi.unstubAllGlobals()
})

describe('lineup presentations', () => {
  it('keeps a real selection read-only and offers identical swaps on desktop and the click-through HUD', () => {
    const desktop = renderToStaticMarkup(
      <TeamAdvisor heroes={heroes} gameState={state} onSelectHero={vi.fn()} />
    )
    const hud = renderToStaticMarkup(
      <HudChampSelectBriefCard {...props} benchList={[]} gameState={state} hero={heroes['1']} />
    )
    for (const html of [desktop, hud]) {
      expect(html).toContain('阵容评分')
      expect(html).toMatch(/换入 (?:墨菲特、艾希|艾希、墨菲特)/)
      expect(html).toContain('只换自己')
      expect(html).toContain('前排 +20')
      expect(html).not.toContain('模拟换人')
      expect(html).not.toContain('一键补齐')
    }
    expect(hud).toContain('队友近况')
    expect(hud.match(/data-hud-interactive/g)).toHaveLength(1)
    expect(hud).toContain('pointer-events-none')
    expect(desktop).toContain('本局选人 · 只读')
  })

  it('does not show stale spell recommendations while waiting for a new hero guide', () => {
    const brief = {
      heroId: '50',
      heroName: '斯维因',
      heroTier: heroes['50'].tier,
      primaryStyleLabel: '法术',
      recommendedSpells: '闪现 + 雪球',
      chaseAugments: { prismatic: [], gold: [], silver: [] },
      compSummary: { adCount: 0, apCount: 5, tankCount: 0 }
    }
    const markup = renderToStaticMarkup(
      <HudChampSelectBriefCard {...props} benchList={[]} hero={heroes['1']} brief={brief} />
    )
    expect(markup).toContain('安妮')
    expect(markup).not.toContain('闪现 + 雪球')
  })

  it('offers a searchable, fillable roster offline, without treating a blocked mode as live', () => {
    const html = renderToStaticMarkup(
      <TeamAdvisor
        heroes={heroes}
        gameState={{ ...state, modeSupport: undefined }}
        onSelectHero={vi.fn()}
      />
    )
    expect(html).toContain('搜索英雄')
    expect(html).toContain('一键补齐')
    expect(html).toContain('加入替补 安妮')
    expect(html).not.toContain('本局选人')
    expect(html).not.toContain('队友近况')
  })

  it('keeps recommendation and spells on the compact opening card and hides the body when collapsed', () => {
    const candidate = {
      heroId: '1',
      heroName: '安妮',
      tier: heroes['1'].tier,
      winRate: 0.5,
      isFavorite: false,
      isMayhemBonusHero: false,
      score: 0.5,
      shortTag: '法师',
      primaryStyleLabel: '法术爆发',
      recommendedSpells: '闪现 + 雪球',
      topAugments: [],
      recommended: true
    }
    const cards = (collapsed: boolean) =>
      renderToStaticMarkup(
        <HudSubsetCardCompare {...props} candidates={[candidate]} collapsed={collapsed} />
      )
    expect(cards(false)).toContain('推荐')
    expect(cards(false)).toContain('闪现 + 雪球')
    expect(cards(true)).not.toContain('闪现 + 雪球')
  })

  it('preserves locked manual choices across a simulated swap, discards invalid stored IDs and tolerates unavailable storage', () => {
    const draft = { team: state.allyHeroIds, bench: state.benchHeroIds, locked: ['1'] }
    const plan = adviseLineup(heroes, draft).plan!
    const next = applyPlan(draft, plan)
    expect(next.team).toEqual(expect.arrayContaining(['1', '54', '22']))
    expect(next.bench).toEqual(plan.outgoing.map((h) => h.id))
    const storage = new Map<string, string>()
    vi.stubGlobal('window', {
      sessionStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) }
    })
    saveDraft({
      ...next,
      team: [...next.team, '1', 'unknown'],
      bench: [...next.bench, '1'],
      locked: ['1', 'unknown']
    })
    expect(loadDraft(heroes)).toEqual(next)
    vi.stubGlobal('window', {
      get sessionStorage() {
        throw new Error('unavailable')
      }
    })
    expect(() => saveDraft(next)).not.toThrow()
    expect(loadDraft(heroes).team).toEqual([])
  })
})

describe('visible player summaries', () => {
  it('skips simulation, ignores late replies, and avoids fetching again for a bench change', async () => {
    const hooks = (mocks.hooks = new ReactHookHarness())
    let current = makeGameState({ connectionMode: 'simulator', simulatorScene: 'champ-select' })
    const pending = deferred<TeamForm>()
    const form: TeamForm = {
      status: 'ready',
      byHero: { '54': { games: 1, wins: 1, kills: 5, deaths: 1, assists: 3, kda: 8 } }
    }
    const getTeamForm = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(form)
    vi.stubGlobal('window', { hexbuddy: { getTeamForm } })
    const render = () => useTeamForm(current)
    expect(await hooks.flush(render)).toBeNull()
    expect(getTeamForm).not.toHaveBeenCalled()
    current = state
    expect(hooks.render(render)).toBeNull()
    current = { ...state, allyHeroIds: ['1', '54'] }
    expect(await hooks.flush(render)).toEqual(form)
    pending.resolve({ status: 'unavailable', byHero: {} })
    current = { ...current, benchHeroIds: [] }
    expect(await hooks.flush(render)).toEqual(form)
    expect(getTeamForm).toHaveBeenCalledTimes(2)
    current = { ...current, modeSupport: undefined }
    expect(hooks.render(render)).toBeNull()
  })

  it('renders unavailable summaries if the local client rejects the lookup', async () => {
    const hooks = (mocks.hooks = new ReactHookHarness())
    vi.stubGlobal('window', {
      hexbuddy: { getTeamForm: vi.fn().mockRejectedValue(new Error('offline')) }
    })
    expect(await hooks.flush(() => useTeamForm(state))).toEqual({
      status: 'unavailable',
      byHero: {}
    })
  })
})
