export const HISTORY_LIMIT = 20
export const TEAM_FORM_LIMIT = 10

interface Score {
  kills: number
  deaths: number
  assists: number
}

export interface MatchParticipant extends Score {
  heroId: string
  win: boolean
  itemIds: string[]
  augmentIds: string[]
  damage: number | null
  damageTaken: number | null
  gold: number | null
  level: number | null
}

export interface MatchRecord extends MatchParticipant {
  startedAt: number | null
  durationSec: number | null
}

export type MatchRecordsResult =
  | { status: 'ready'; matches: MatchRecord[] }
  | { status: 'offline' | 'unavailable' | 'in-game' }

export interface MatchReview {
  player: MatchParticipant
  teammates: MatchParticipant[]
  opponents: MatchParticipant[]
}

export interface TeamFormRow extends Score {
  games: number
  wins: number
  kda: number
}

export interface TeamForm {
  status: 'ready' | 'offline' | 'unavailable'
  byHero: Record<string, TeamFormRow>
}

export function matchKda(score: Score): number {
  return (score.kills + score.assists) / Math.max(1, score.deaths)
}

export function summarizeMatches(matches: readonly MatchRecord[]): TeamFormRow {
  const totals = { games: matches.length, wins: 0, kills: 0, deaths: 0, assists: 0 }
  for (const match of matches) {
    if (match.win) totals.wins++
    totals.kills += match.kills
    totals.deaths += match.deaths
    totals.assists += match.assists
  }
  return { ...totals, kda: matchKda(totals) }
}
