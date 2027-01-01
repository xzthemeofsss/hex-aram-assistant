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

// Show the engine's situational points on a bounded scale, without re-ranking the offer.
export function combatScore(ev: SituationalAugmentEval): number | null {
  if (!combatStatistics(ev) || !Number.isFinite(ev.rankingScore)) return null
  return Math.max(0, Math.min(100, ev.rankingScore))
}
