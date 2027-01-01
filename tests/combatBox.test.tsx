import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  buildResolutionAwareCardSlots,
  computeGameAugmentCardBoxesForCount
} from '@shared/layoutGeometry'
import type { SituationalAugmentEval, TacticalAdvice } from '@shared/types'
import { combatChoice, combatScore } from '@/features/hud/combat/combatScore'
import { CombatScoreCard } from '@/features/hud/combat/CombatScoreCard'
import { HudSpatialBadgesLayer } from '@/features/hud/components/HudSpatialBadgesLayer'
import { HudFountainRoadmap } from '@/features/hud/components/HudFountainRoadmap'
import {
  PREVIEW_AUGMENT,
  PREVIEW_CANDIDATE
} from '@/features/settings/components/HudAppearancePreview'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'

const picked = { ...PREVIEW_AUGMENT, id: 'picked', name: '大法师' }
const card = { ...PREVIEW_AUGMENT, id: 'offered', name: '无限循环往复' }
const candidate: SituationalAugmentEval = {
  ...PREVIEW_CANDIDATE,
  augmentId: card.id,
  comboPartnerName: picked.name,
  comboName: '大法师极速互刷',
  rarityRank: { rank: 5, total: 39, label: '棱彩' },
  adjustmentBuckets: { combo: 2.4, team: 0, route: 0, timing: 0, conflict: 0 }
}
const augments = { [picked.id]: picked, [card.id]: card, [PREVIEW_AUGMENT.id]: PREVIEW_AUGMENT }
const advice: TacticalAdvice = {
  route: {
    id: 'ap',
    style: 'AP',
    tempo: 'abilities',
    title: '技能输出',
    source: 'hero-default',
    evidence: [],
    warning: null,
    itemIds: ['3089'],
    bootId: '',
    playstyleTip: '远程消耗'
  },
  shopping: { status: 'planning', reason: '泉水预览' },
  headline: '',
  threatRadar: {
    enemyApRatio: 0.5,
    enemyAdRatio: 0.5,
    enemyTankCount: 0,
    enemyHealThreat: 0,
    enemyDiveThreat: 0,
    fedBossHeroId: null,
    fedBossKills: 0,
    allyDamageWarning: null
  },
  recommendedShoe: null,
  immediateNextItem: null,
  dynamicBuildPlan: [
    {
      itemId: '3089',
      owned: false,
      affordableNow: false,
      goldRemaining: 450,
      sourceTag: '海克斯变阵',
      reason: '强化技能输出'
    }
  ],
  situationalCandidates: [candidate, { ...PREVIEW_CANDIDATE, isRecommendedPick: false }],
  counterItemIds: [],
  nextAugmentFocus: '',
  playstyleTips: []
}

function renderCard(overrides: Partial<SituationalAugmentEval> = {}, selected = [picked]) {
  return renderToStaticMarkup(
    <CombatScoreCard meta={card} ev={{ ...candidate, ...overrides }} picked={selected} choice={2} />
  ).replace(/<[^>]+>/g, '')
}

describe('simple combat decisions', () => {
  it('follows the recorded choice count, falling back to level on a mid-match start', () => {
    expect(
      [3, 7, 11, 15].map((currentLevel) => combatChoice({ currentLevel, pickedAugmentIds: [] }))
    ).toEqual([1, 2, 3, 4])
    expect(combatChoice({ currentLevel: 11, pickedAugmentIds: ['a'] })).toBe(2)
    expect(combatChoice({ currentLevel: 18, pickedAugmentIds: ['a', 'b', 'c', 'd'] })).toBe(4)
  })

  it('keeps situational points, same-rarity ranking and calibrated single-card results distinct', () => {
    const text = renderCard()
    for (const label of [
      '评分 56.8',
      '棱彩排名 5 / 39',
      '校准胜率 54.4%',
      '较英雄 +2.4 个百分点',
      '5,200 场',
      '第 2 次选择',
      '首选',
      '已选“大法师”',
      '+2.4 分'
    ])
      expect(text).toContain(label)
    expect(combatScore({ ...candidate, rankingScore: 104 })).toBe(100)
    expect(combatScore({ ...candidate, rankingScore: -3 })).toBe(0)
    expect(renderCard({}, [])).not.toMatch(/已选|联动|大法师|\+2\.4 分/)
  })

  it('uses the same rounded hero baseline in the HUD and on the desktop', () => {
    const statistics = {
      ...candidate.statistics!,
      smoothedWinRate: 0.5228,
      observedWinRate: 0.5132,
      heroWinRate: 0.49497285,
      deltaFromHero: 0.0278
    }
    for (const variant of ['desktop', 'hud', 'score'] as const) {
      const html = renderToStaticMarkup(
        <CombatScoreCard variant={variant} meta={card} ev={{ ...candidate, statistics }} />
      ).replace(/<[^>]+>/g, '')
      expect(html).toContain('胜率 52.3%')
      expect(html).toContain('较英雄 +2.8 个百分点')
      expect(html).not.toContain('51.3%')
    }
    expect(
      renderCard({ statistics: { ...statistics, heroWinRate: 0.5226, deltaFromHero: 0.0002 } })
    ).toContain('较英雄 +0.0 个百分点')
    expect(renderCard({ statistics: { ...statistics, smoothedWinRate: NaN } })).not.toMatch(
      /NaN|%|百分点/
    )
  })

  it('distinguishes a negative observed pair from a bonus and never crowns a hard conflict', () => {
    const text = renderCard({
      adjustmentBuckets: { combo: -1.2, route: 0, team: 0, timing: 0, conflict: 0 }
    })
    expect(text).toContain('组合减分')
    expect(text).toContain('-1.2 分')
    expect(text).not.toContain('联动')
    const conflict = renderCard({
      hasConflict: true,
      primaryTag: '技能互斥',
      rerollAction: 'reroll'
    })
    expect(conflict).toContain('建议重随')
    expect(conflict).toContain('技能互斥')
    expect(conflict).not.toMatch(/首选|联动/)
  })

  it('omits invented numbers when observations are missing, excluded, or invalid', () => {
    for (const row of [
      { statistics: null },
      { excluded: true },
      { statistics: { ...candidate.statistics!, games: 0 } }
    ]) {
      const text = renderCard(row)
      expect(text).toContain('暂无样本')
      expect(text).not.toMatch(/%|首选|56\.8|5 \/ 39/)
    }
    const invalid = renderCard({
      rankingScore: NaN,
      rarityRank: { rank: 3, total: 2, label: '棱彩' },
      statistics: { ...candidate.statistics!, observedWinRate: Infinity, deltaFromHero: NaN }
    })
    expect(invalid).not.toMatch(/NaN|Infinity|%|3 \/ 2|首选/)
    expect(renderCard({ referenceOnly: true })).not.toContain('首选')
    expect(renderCard({ referenceOnly: true })).toContain('低样本')
  })

  it('keeps the overlay click-through and withholds recommendation and reroll on an incomplete scan', () => {
    const candidateAugmentIds = [card.id, PREVIEW_AUGMENT.id]
    const state = makeGameState({
      pickedAugmentIds: [picked.id],
      candidateAugmentIds,
      cardSlots: buildResolutionAwareCardSlots(candidateAugmentIds),
      offerTotalSlots: 2
    })
    const props = {
      simple: true,
      isChampSelect: false,
      enableBenchBadges: false,
      hasThreePick: true,
      enableThreePickBadges: true,
      benchList: [],
      heroes: {},
      augments,
      advice,
      viewportW: 1920,
      viewportH: 1080,
      offsetX: 0,
      offsetY: 0,
      userHudScale: 1,
      hudUiScale: 1,
      badgeAtBottom: false,
      opacityMode: 'glass' as const,
      densityMode: 'compact' as const,
      clientEffective: { x: 0, y: 0, width: 1920, height: 1080 },
      cardBoxes: computeGameAugmentCardBoxesForCount(1920, 1080, 2),
      onRescan: () => {},
      enterInteractive: () => {},
      leaveInteractive: () => {}
    }
    const complete = renderToStaticMarkup(<HudSpatialBadgesLayer {...props} gameState={state} />)
    expect(complete).toContain('首选')
    expect(complete).toContain('第 2 次选择')
    expect(complete).toContain('已选“大法师”')
    expect(complete).not.toContain('data-hud-interactive')
    const partial = renderToStaticMarkup(
      <HudSpatialBadgesLayer
        {...props}
        advice={{ ...advice, situationalCandidates: [{ ...candidate, rerollAction: 'reroll' }] }}
        gameState={{
          ...state,
          candidateAugmentIds: [card.id],
          cardSlots: state.cardSlots.slice(0, 1),
          unrecognizedCardSlots: [1]
        }}
      />
    )
    expect(partial).toContain('点击重扫')
    expect(partial).not.toMatch(/首选|建议重随/)
  })

  it('keeps the next item, route and correction controls together in the simple shopping drawer', () => {
    const { items } = readSeedBundle()
    const html = renderToStaticMarkup(
      <HudFountainRoadmap
        simple
        advice={advice}
        items={items}
        augments={augments}
        pickedAugmentIds={[picked.id]}
        pendingConfirmation={{
          offerId: 'test',
          candidateIds: [card.id],
          milestone: 7,
          createdAt: 1
        }}
        maxHeight={180}
        opacityMode="glass"
        enterInteractive={() => {}}
        leaveInteractive={() => {}}
      />
    )
    for (const label of [
      '下件：' + items['3089'].name,
      '海克斯变阵',
      '技能输出',
      '点击移除误识',
      '确认已选【无限循环往复】'
    ])
      expect(html).toContain(label)
  })
})
