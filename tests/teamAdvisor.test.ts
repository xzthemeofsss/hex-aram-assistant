import { describe, expect, it } from 'vitest'
import { adviseLineup, champSelectPool, personalSwapAlternative } from '../src/shared/teamAdvisor'
import type { HeroMeta } from '../src/shared/types'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'

const { heroes } = readSeedBundle()
const mages = ['1', '50', '99', '101', '103']
const bench = ['54', '22', '12', '13', '4', '267']
const ids = (rows: HeroMeta[]) => rows.map(({ id }) => id)

describe('champ-select roster', () => {
  it('only offers the visible enabled bench, excluding waiting, duplicate and already picked heroes', () => {
    const state = makeGameState({
      connectionMode: 'lcu-champ-select',
      myHeroId: '1',
      allyHeroIds: ['50', '1', '99', '101', '103'],
      waitingBenchHeroIds: ['54'],
      benchHeroIds: ['1', '54', '22', '22', 'unknown']
    })
    const pool = champSelectPool(state)!
    const advice = adviseLineup(heroes, pool)
    expect(ids(advice.members)).toEqual(mages)
    expect(ids(advice.candidates)).toEqual(['22'])
    expect(champSelectPool({ ...state, champSelectBenchEnabled: false })?.bench).toEqual([])
    expect(champSelectPool({ ...state, champSelectBenchPayloadState: 'invalid' })?.bench).toEqual(
      []
    )
    expect(champSelectPool({ ...state, modeSupport: undefined })).toBeNull()
    expect(champSelectPool(makeGameState())).toBeNull()
  })

  it('uses edited teammate slots during calibration even if the initial fixture roster differs', () => {
    const state = makeGameState({
      connectionMode: 'simulator',
      simulatorScene: 'champ-select',
      myHeroId: '12',
      allyHeroIds: mages,
      teammateHeroIds: ['22', '10', '13', '50']
    })
    expect(champSelectPool(state)?.team).toEqual(['12', '22', '10', '13', '50'])
  })

  it('never completes an incomplete live team with guesses or awards it a score', () => {
    const partial = adviseLineup(heroes, { team: ['unknown', '1', '1', '50'], bench })
    expect(ids(partial.members)).toEqual(['1', '50'])
    expect(partial.score).toBeNull()
    expect(partial.plan).toBeNull()
  })
})

describe('five-hero lineup advice', () => {
  it('optimizes multiple simultaneous swaps with actual bench heroes and states the change in role coverage', () => {
    const advice = adviseLineup(heroes, { team: mages, bench: ['54', '22'] })
    expect(advice.gaps).toEqual(expect.arrayContaining(['前排', '物理', '持续输出']))
    expect(ids(advice.plan!.incoming).sort()).toEqual(['22', '54'])
    expect(advice.plan!.outgoing).toHaveLength(2)
    expect(advice.plan!.score).toBeGreaterThan(advice.score!)
    expect(advice.plan!.reasons.join(' ')).toMatch(/前排.*物理.*持续输出/)
    const again = adviseLineup(heroes, {
      team: ids(advice.plan!.members),
      bench: ids(advice.plan!.outgoing)
    })
    expect(again.plan).toBeNull()
    expect(again.score).toBe(advice.plan!.score)
  })

  it('compares a personal swap with the best full team without moving a teammate', () => {
    const advice = adviseLineup(heroes, { team: mages, bench: ['54', '22'] })
    const solo = personalSwapAlternative(advice, '99')!
    expect(ids(solo.outgoing)).toEqual(['99'])
    expect(ids(solo.incoming)).toEqual(['22'])
    expect(solo.score).toBeLessThan(advice.plan!.score)
    expect(personalSwapAlternative(advice, 'unknown')).toBeNull()
  })

  it('respects locks, minimum samples and no-op ties', () => {
    const low = { ...heroes['54'], games: 1, tier: 'T0' as const }
    const twin = { ...heroes['1'], id: 'clone' }
    const catalog = { ...heroes, '54': low, clone: twin }
    const locked = mages.slice(1)
    expect(adviseLineup(catalog, { team: mages, bench: ['54', 'clone'], locked }).plan).toBeNull()
    expect(adviseLineup(heroes, { team: mages, bench, locked: mages }).plan).toBeNull()
    const plan = adviseLineup(heroes, { team: mages, bench, locked }).plan!
    expect(ids(plan.outgoing)).toEqual(['1'])
    expect(ids(plan.members).slice(1)).toEqual(locked)
    expect(plan.members).toHaveLength(5)
  })

  it('can fill an offline draft from the entire roster without replacing its picks', () => {
    const draft = adviseLineup(heroes, {
      team: ['1', '50'],
      bench: Object.keys(heroes),
      fill: true
    })
    expect(draft.plan?.outgoing).toHaveLength(0)
    expect(draft.plan?.incoming).toHaveLength(3)
    expect(new Set(ids(draft.plan!.members)).size).toBe(5)
    expect(draft.plan!.score).toBeLessThanOrEqual(100)
  })

  it('counts hybrid damage as partial coverage and never stacks duplicate roles', () => {
    const hybrid = adviseLineup(heroes, { team: ['4', '10', '17', '81', '24'], bench: [] })
    expect(
      hybrid.coverage.filter((row) => ['物理', '法术'].includes(row.label)).map((row) => row.points)
    ).toEqual([8, 8])
    const team = ['78', '13', '11', '10', '40']
    const top = Object.fromEntries(team.map((id) => [id, { ...heroes[id], tier: 'T0' as const }]))
    const full = adviseLineup(top, { team, bench: [] })
    expect(full.score).toBe(100)
  })

  it('matches exhaustive enumeration and chooses the fewest changes on equal scores', () => {
    const pool = [...mages, ...bench]
    let best = 0
    let changes = 5
    function check(team: string[], start: number): void {
      if (team.length === 5) {
        const score = adviseLineup(heroes, { team, bench: [] }).score!
        const swaps = team.filter((id) => !mages.includes(id)).length
        if (score > best || (score === best && swaps < changes)) {
          best = score
          changes = swaps
        }
        return
      }
      for (let i = start; i < pool.length; i++) check([...team, pool[i]], i + 1)
    }
    check([], 0)
    const plan = adviseLineup(heroes, { team: mages, bench }).plan!
    expect(plan.score).toBe(best)
    expect(plan.incoming).toHaveLength(changes)
  })
})
