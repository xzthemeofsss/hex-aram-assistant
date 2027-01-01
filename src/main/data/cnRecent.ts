import type { CnCountRow, CnStatsOverlay } from '@shared/cnStatsTypes'
import type { SeedBundle } from '@shared/types'
import { CN_PRIOR_CAP } from './cnOverlayPolicy'
import { fuseWithPriorCap } from './cnPriorCalibration'

const DAY = 86_400_000
export const MAX_WINDOW = 7 * DAY
type Counts = readonly [number, number]
export interface PatchEvidence {
  freshness: number
  anchor: CnStatsOverlay | null
  added: number
}

export function patchEvidence(
  base: SeedBundle,
  current: CnStatsOverlay,
  previous: CnStatsOverlay | null,
  now = Date.now()
): PatchEvidence {
  const end = Date.parse(current.generatedAt)
  const age = now - end
  const lead = end - Date.parse(base.meta.snapshotAt)
  // Publication time describes the whole patch. Only differences of cumulative
  // counters below can be attributed to a specific interval between snapshots.
  const freshness =
    age >= -300_000 && age <= 2 * DAY && lead > 2 * DAY
      ? Math.min(1, (lead - 2 * DAY) / (5 * DAY))
      : 0
  const elapsed = previous ? end - Date.parse(previous.generatedAt) : 0
  const anchor =
    previous &&
    previous.patch === current.patch &&
    elapsed > 0 &&
    elapsed <= MAX_WINDOW &&
    previous.matchesCount < current.matchesCount
      ? previous
      : null
  return { freshness, anchor, added: anchor ? current.matchesCount - anchor.matchesCount : 0 }
}

export function rowHistory(rows?: CnCountRow[]) {
  return rows && new Map(rows.map(([id, games, wins]) => [id, [games, wins] as const]))
}

// Keep the original observation counts and smoothing thresholds. Change only
// the relative influence on the estimate, bounded to two percentage points.
export function calibrateCurrent(
  baseGames: number,
  baseWins: number,
  games: number,
  wins: number,
  weight: number,
  evidence?: PatchEvidence,
  previous?: Counts
) {
  const original = fuseWithPriorCap(baseGames, baseWins, games, wins, CN_PRIOR_CAP, weight)
  if (!evidence?.freshness || games < 30 || !baseGames) return original
  const strength = evidence.freshness * Math.min(1, games / 100)
  const patch = fuseWithPriorCap(
    baseGames,
    baseWins,
    games,
    wins,
    CN_PRIOR_CAP,
    weight * (1 + 0.25 * strength)
  )
  let share = 0
  let rate = 0
  if (previous && evidence.anchor) {
    const n = games - previous[0]
    const w = wins - previous[1]
    // Discard corrections, counter resets and implausible additions. Each
    // champion can appear at most once on each of the two teams per game.
    if (n >= 20 && n <= 2 * evidence.added && w >= 0 && w <= n) {
      share = (strength * 0.15 * n) / (n + 60)
      rate = w / n
    }
  }
  const adjust = (prior: number, estimate: number) =>
    prior + Math.max(-0.02, Math.min(0.02, estimate - prior + share * (rate - estimate)))
  return {
    winRate: adjust(original.winRate, patch.winRate),
    smoothedWinRate: adjust(original.smoothedWinRate, patch.smoothedWinRate)
  }
}
