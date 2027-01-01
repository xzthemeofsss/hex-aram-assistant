import type { DeskAssessment, DeskRanking } from '@shared/desk'
import type { SeedBundle } from '@shared/types'
import { evaluateSituationalAugments } from '../ai/augmentScoring'
import { buildSyntheticLiveState } from '../ai/heroSynergySimulator'
import { analyzeMatchContext } from '../ai/matchContext'
import { planDynamicItems } from '../ai/dynamicItemPlanner'
import { cnRate } from './cnPriorCalibration'
import { buildHeroDetailGuide } from './synergyEngine'

// Each occurrence is a hero / augment observation. A game can contribute several occurrences.
export function buildDeskRanking(bundle: SeedBundle): DeskRanking[] {
  const totals = new Map<
    string,
    { games: number; wins: number; expected: number; heroes: number }
  >()
  let observations = 0
  const excluded = new Set(bundle.excludedAugmentIds)
  for (const [heroId, stats] of Object.entries(bundle.heroAugments)) {
    const hero = bundle.heroes[heroId]
    if (!hero || !Number.isFinite(hero.smoothedWinRate)) continue
    for (const [id, games, wins] of stats) {
      if (
        !bundle.augments[id] ||
        excluded.has(id) ||
        !Number.isSafeInteger(games) ||
        games <= 0 ||
        !Number.isSafeInteger(wins) ||
        wins < 0 ||
        wins > games
      )
        continue
      const row = totals.get(id) ?? { games: 0, wins: 0, expected: 0, heroes: 0 }
      row.games += games
      row.wins += games * cnRate(bundle, `augment:${heroId}:${id}`, wins / games)
      row.expected += games * hero.smoothedWinRate
      row.heroes++
      observations += games
      totals.set(id, row)
    }
  }
  return Array.from(totals, ([id, r]) => ({
    id,
    games: r.games,
    winRate: r.wins / r.games,
    share: r.games / observations,
    delta: (r.wins - r.expected) / r.games,
    heroCount: r.heroes
  }))
}

// Evaluate a manual comparison without replacing a live offer, changing the HUD or writing to LCU.
export function evaluateDesk(
  bundle: SeedBundle,
  heroId: string,
  picked: string[],
  offered: string[]
): DeskAssessment | null {
  if (
    typeof heroId !== 'string' ||
    !Object.hasOwn(bundle.heroes, heroId) ||
    !Array.isArray(picked) ||
    !Array.isArray(offered) ||
    picked.length > 3 ||
    offered.length > 4
  )
    return null
  const ids = [...picked, ...offered]
  const excluded = new Set(bundle.excludedAugmentIds)
  if (
    new Set(ids).size !== ids.length ||
    ids.some(
      (id) => typeof id !== 'string' || !Object.hasOwn(bundle.augments, id) || excluded.has(id)
    )
  )
    return null
  const guide = buildHeroDetailGuide(bundle, heroId)
  if (!guide) return null
  const state = buildSyntheticLiveState(heroId, picked)
  if (picked.length === 3) state.currentLevel = 15
  const ctx = analyzeMatchContext(bundle, state, heroId)
  const plan = planDynamicItems(bundle, state, guide, ctx, false, false)
  const pool = offered.length
    ? offered
    : guide.augments
        .map((row) => row.augmentId)
        .filter((id) => !picked.includes(id) && !excluded.has(id))
  const candidates = evaluateSituationalAugments(
    bundle,
    state,
    heroId,
    ctx.threatRadar,
    pool,
    guide,
    ctx,
    { includeRoutePreview: offered.length > 0 }
  )
  return {
    heroId,
    picked,
    offered,
    candidates: offered.length
      ? candidates
      : candidates
          .filter((c) => c.statistics && !c.hasConflict && !c.excluded)
          .sort((a, b) => b.rankingScore - a.rankingScore),
    route: ctx.route.title,
    itemIds: plan.dynamicBuildPlan.map((step) => step.itemId).slice(0, 6),
    shoeId: plan.recommendedShoe?.itemId ?? null
  }
}
