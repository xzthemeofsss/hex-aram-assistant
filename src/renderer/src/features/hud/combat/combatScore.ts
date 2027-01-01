import type { GameLiveState, SituationalAugmentEval } from '@shared/types'

// Match the stage used by scoringBaseline when the player joins mid-game.
export function combatChoice({
  pickedAugmentIds,
  currentLevel
}: Pick<GameLiveState, 'currentLevel' | 'pickedAugmentIds'>): number {
  if (pickedAugmentIds.length) return Math.min(4, pickedAugmentIds.length + 1)
  return currentLevel >= 15 ? 4 : currentLevel >= 11 ? 3 : currentLevel >= 7 ? 2 : 1
}

export function combatStatistics(ev: SituationalAugmentEval) {
  const stats = ev.statistics
  if (ev.excluded || !stats || !Number.isSafeInteger(stats.games) || stats.games <= 0) return null
  return stats
}

function validRate(rate: number | undefined): rate is number {
  return rate !== undefined && Number.isFinite(rate) && rate >= 0 && rate <= 1
}

// Subtract the two visible percentages, leaving engine precision and ranking untouched.
export function combatRates(ev: SituationalAugmentEval) {
  const stats = combatStatistics(ev)
  if (!stats || !validRate(stats.smoothedWinRate) || !Number.isFinite(stats.deltaFromHero))
    return null
  const winRate = (stats.smoothedWinRate * 100).toFixed(1)
  const delta = validRate(stats.heroWinRate)
    ? Number(winRate) - Number((stats.heroWinRate * 100).toFixed(1))
    : stats.deltaFromHero * 100
  const points = Number(delta.toFixed(1))
  return {
    winRate: winRate + '%',
    delta: (points >= 0 ? '+' : '') + points.toFixed(1),
    observed: validRate(stats.observedWinRate)
      ? (stats.observedWinRate * 100).toFixed(1) + '%'
      : null
  }
}

// Show the engine's situational points on a bounded scale, without re-ranking the offer.
export function combatScore(ev: SituationalAugmentEval): number | null {
  if (!combatStatistics(ev) || !Number.isFinite(ev.rankingScore)) return null
  return Math.max(0, Math.min(100, ev.rankingScore))
}
