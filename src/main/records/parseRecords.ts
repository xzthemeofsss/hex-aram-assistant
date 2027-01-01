import { cnId, cnRecord } from '@shared/cnStatsSchema'
import type { MatchParticipant, MatchRecord, MatchReview } from '@shared/matchRecords'
import { extractLcuPlayerAugments } from '../telemetry/postMatchAugmentAudit'

export interface HistoryEntry {
  gameId: string | null
  teamId: number | null
  record: MatchRecord
}

function count(value: unknown, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
    ? value
    : null
}

function catalogId(value: unknown): string | null {
  return Number.isSafeInteger(value) && cnId(String(value)) ? String(value) : null
}

function gameIdOf(value: unknown): string | null {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return null
  return /^[1-9]\d{0,19}$/.test(String(value)) ? String(value) : null
}

function parseParticipant(value: unknown): MatchParticipant | null {
  if (!cnRecord(value) || !cnRecord(value.stats)) return null
  const { stats } = value
  const heroId = catalogId(value.championId)
  const kills = count(stats.kills, 999)
  const deaths = count(stats.deaths, 999)
  const assists = count(stats.assists, 999)
  if (
    !heroId ||
    typeof stats.win !== 'boolean' ||
    kills === null ||
    deaths === null ||
    assists === null
  )
    return null

  const itemIds: string[] = []
  for (let slot = 0; slot < 6; slot++) {
    const item = catalogId(stats[`item${slot}`])
    if (item) itemIds.push(item)
  }
  return {
    heroId,
    win: stats.win,
    kills,
    deaths,
    assists,
    itemIds,
    augmentIds: extractLcuPlayerAugments(value),
    damage: count(stats.totalDamageDealtToChampions, 100_000_000),
    damageTaken: count(stats.totalDamageTaken, 100_000_000),
    gold: count(stats.goldEarned, 1_000_000),
    level: count(stats.champLevel, 100) || null
  }
}

function startMinute(game: Record<string, unknown>): number | null {
  const timestamp =
    typeof game.gameCreationDate === 'string' ? Date.parse(game.gameCreationDate) : NaN
  const ms = count(game.gameCreation, 4_102_444_800_000) || count(timestamp, 4_102_444_800_000)
  return ms && ms >= 1_200_000_000_000 ? Math.floor(ms / 60_000) * 60_000 : null
}

export function parseHistory(value: unknown, limit: number): HistoryEntry[] | null {
  if (!cnRecord(value) || !cnRecord(value.games) || !Array.isArray(value.games.games)) return null
  const entries: HistoryEntry[] = []
  const seen = new Set<string>()
  let malformed = false
  for (const game of value.games.games.slice(0, limit)) {
    if (!cnRecord(game) || game.queueId !== 2400) continue
    const gameId = gameIdOf(game.gameId)
    if (gameId && seen.has(gameId)) continue
    // Only the single participant in a player's history is unambiguous.
    const participant =
      Array.isArray(game.participants) && game.participants.length === 1
        ? game.participants[0]
        : null
    const result = parseParticipant(participant)
    if (!result || !cnRecord(participant)) {
      malformed = true
      continue
    }
    if (gameId) seen.add(gameId)
    entries.push({
      gameId,
      teamId: participant.teamId === 100 || participant.teamId === 200 ? participant.teamId : null,
      record: {
        ...result,
        startedAt: startMinute(game),
        durationSec: count(game.gameDuration, 86_400) || null
      }
    })
  }
  return malformed && !entries.length ? null : entries
}

export function parseReview(value: unknown, entry: HistoryEntry): MatchReview | null {
  if (
    !cnRecord(value) ||
    !entry.gameId ||
    gameIdOf(value.gameId) !== entry.gameId ||
    value.queueId !== 2400 ||
    !Array.isArray(value.participants) ||
    value.participants.length > 10
  )
    return null

  const roster = value.participants.flatMap((raw) => {
    if (!cnRecord(raw) || (raw.teamId !== 100 && raw.teamId !== 200)) return []
    const player = parseParticipant(raw)
    return player ? [{ team: raw.teamId, player }] : []
  })
  const candidates = roster.filter(
    ({ team, player }) =>
      player.heroId === entry.record.heroId &&
      player.win === entry.record.win &&
      (!entry.teamId || entry.teamId === team)
  )
  if (candidates.length !== 1) return null
  const self = candidates[0]
  const teammates: MatchParticipant[] = []
  const opponents: MatchParticipant[] = []
  for (const member of roster) {
    if (member === self) continue
    const ally = member.team === self.team
    if (ally !== (member.player.win === self.player.win)) return null
    if (ally) teammates.push(member.player)
    else opponents.push(member.player)
  }
  if (teammates.length > 4 || opponents.length > 5) return null
  return { player: self.player, teammates, opponents }
}

export function visibleTeam(
  value: unknown,
  expectedGameId: string | null
): { heroId: string; target: string }[] | null {
  if (!cnRecord(value) || !Array.isArray(value.myTeam) || value.myTeam.length > 5) return null
  const sessionId = gameIdOf(value.gameId)
  if (sessionId && expectedGameId && sessionId !== expectedGameId) return null
  const localCell = count(value.localPlayerCellId, 9)
  const team: { heroId: string; target: string }[] = []
  for (const member of value.myTeam) {
    if (!cnRecord(member) || member.isBot || member.obfuscated || member.isAnonymous) continue
    const heroId = catalogId(member.championId)
    if (!heroId) continue
    if (localCell !== null && member.cellId === localCell) {
      team.push({ heroId, target: 'current-summoner' })
      continue
    }
    if (member.nameVisibilityType !== 'VISIBLE' && member.nameVisibilityType !== 'UNHIDDEN')
      continue
    if (member.privacy !== undefined && member.privacy !== 'PUBLIC') continue
    const id = member.puuid
    if (
      typeof id !== 'string' ||
      id === 'current-summoner' ||
      !/^[a-zA-Z0-9_-]{16,128}$/.test(id) ||
      /^[0_-]+$/.test(id)
    )
      continue
    team.push({ heroId, target: id })
  }
  return team
}
