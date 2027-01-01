import { describe, expect, it } from 'vitest'
import { buildDeskRanking, evaluateDesk } from '../src/main/data/deskAnalysis'
import { readSeedBundle } from './helpers/regressionFixtures'

const bundle = readSeedBundle()
const mage = Object.values(bundle.augments).find((a) => a.name === '大法师')!.id
const offered = ['3159', '1388', '1048']

describe('桌面离线试搭', () => {
  it('按真实样本数加权，并且只在有效记录间计算占比', () => {
    const stats = buildDeskRanking({
      ...bundle,
      heroes: {
        99: { ...bundle.heroes['99'], smoothedWinRate: 0.4 },
        157: { ...bundle.heroes['157'], smoothedWinRate: 0.6 }
      },
      excludedAugmentIds: ['1388'],
      heroAugments: {
        99: [
          [mage, 100, 60, 0],
          ['1388', 500, 400, 0],
          ['1048', 0, 0, 0]
        ],
        157: [
          [mage, 300, 150, 0],
          ['3159', 100, 40, 0],
          ['1048', 9, 10, 0]
        ]
      }
    })
    expect(stats).toHaveLength(2)
    expect(stats[0]).toMatchObject({
      id: mage,
      games: 400,
      winRate: 0.525,
      heroCount: 2,
      share: 0.8
    })
    expect(stats[0].delta).toBeCloseTo(-0.025)
    expect(buildDeskRanking({ ...bundle, heroAugments: {} })).toEqual([])
  })
  it('未识别、重复、禁用或超量的候选不能进入计算', () => {
    expect(evaluateDesk(bundle, 'constructor', [], [])).toBeNull()
    expect(evaluateDesk(bundle, '99', [], ['__proto__'])).toBeNull()
    expect(evaluateDesk(bundle, '99', [mage], [mage])).toBeNull()
    expect(evaluateDesk(bundle, '99', [mage, ...offered], [])).toBeNull()
    expect(evaluateDesk(bundle, '99', [], [mage, ...offered, '1002'])).toBeNull()
    expect(
      evaluateDesk({ ...bundle, excludedAugmentIds: [mage] }, '99', [mage], offered)
    ).toBeNull()
  })
  it('以种子数据演算选卡、联动与装备，无候选时提供排名，排除已选', () => {
    const plan = evaluateDesk(bundle, '99', [mage], offered)!
    expect(plan.candidates.map((c) => c.augmentId)).toEqual(offered)
    expect(plan.candidates.every((c) => Number.isFinite(c.rankingScore))).toBe(true)
    expect(plan.candidates.filter((c) => c.isRecommendedPick).length).toBeLessThanOrEqual(1)
    expect(plan.itemIds.length).toBeGreaterThan(0)
    expect(plan.itemIds.every((id) => bundle.items[id])).toBe(true)
    const pool = evaluateDesk(bundle, '99', [mage], [])!.candidates
    expect(pool.length).toBeGreaterThan(3)
    expect(pool.some((c) => c.augmentId === mage)).toBe(false)
    expect(pool.every((c, i) => !i || pool[i - 1].rankingScore >= c.rankingScore)).toBe(true)
  })
})
