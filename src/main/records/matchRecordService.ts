import { createHash } from 'node:crypto'
import {
  HISTORY_LIMIT,
  TEAM_FORM_LIMIT,
  summarizeMatches,
  type MatchRecordsResult,
  type MatchReview,
  type TeamForm,
  type TeamFormRow
} from '@shared/matchRecords'
import type { GameLiveState } from '@shared/types'
import type { LcuCredentials } from '../game/lcuCredentials'
import { lcuReadOnlyGet } from '../game/lcuReadOnly'
import { parseHistory, parseReview, visibleTeam, type HistoryEntry } from './parseRecords'

interface Client {
  latestLcuCredentials: LcuCredentials | null
  gameState: Pick<GameLiveState, 'connectionMode' | 'modeSupport' | 'allyHeroIds'>
}

function historyPath(target: string, limit: number): string {
  return `/lol-match-history/v1/products/lol/${target}/matches?begIndex=0&endIndex=${limit}`
}

interface RecordSession {
  history?: Promise<MatchRecordsResult>
  entries: HistoryEntry[]
  reviews: Map<string, Promise<MatchReview | null>>
  form?: { roster: string; pending: Promise<TeamForm> }
  summaries: Map<string, { until: number; row: TeamFormRow | null }>
}

export function createMatchRecordService(client: Client) {
  const sessions = new WeakMap<LcuCredentials, RecordSession>()

  function sessionFor(credentials: LcuCredentials): RecordSession {
    const existing = sessions.get(credentials)
    if (existing) return existing
    const session: RecordSession = { entries: [], reviews: new Map(), summaries: new Map() }
    sessions.set(credentials, session)
    return session
  }

  async function getMatchRecords(): Promise<MatchRecordsResult> {
    const credentials = client.latestLcuCredentials
    if (!credentials) return { status: 'offline' }
    if (client.gameState.connectionMode === 'live-in-game') return { status: 'in-game' }
    const session = sessionFor(credentials)
    if (session.history) return session.history
    session.history = lcuReadOnlyGet(
      credentials,
      historyPath('current-summoner', HISTORY_LIMIT),
      6000
    )
      .then((raw): MatchRecordsResult => {
        if (credentials !== client.latestLcuCredentials) return { status: 'offline' }
        const entries = parseHistory(raw, HISTORY_LIMIT)
        if (!entries) return { status: 'unavailable' }
        session.entries = entries
        for (const gameId of session.reviews.keys()) {
          if (!entries.some((entry) => entry.gameId === gameId)) session.reviews.delete(gameId)
        }
        return { status: 'ready', matches: entries.map((entry) => entry.record) }
      })
      .catch((): MatchRecordsResult => ({ status: 'unavailable' }))
      .finally(() => {
        session.history = undefined
      })
    return session.history
  }

  async function getMatchReview(index: unknown): Promise<MatchReview | null> {
    const credentials = client.latestLcuCredentials
    if (!credentials || client.gameState.connectionMode === 'live-in-game') return null
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) return null
    const session = sessionFor(credentials)
    const entry = session.entries[index]
    if (!entry?.gameId) return null
    const { gameId } = entry
    const cached = session.reviews.get(gameId)
    if (cached) return cached
    const review = lcuReadOnlyGet(credentials, `/lol-match-history/v1/games/${entry.gameId}`, 5000)
      .then((raw) => {
        if (
          client.latestLcuCredentials !== credentials ||
          !session.entries.some((row) => row.gameId === gameId)
        )
          return null
        return parseReview(raw, entry)
      })
      .catch(() => null)
    session.reviews.set(gameId, review)
    const result = await review
    if (!result && session.reviews.get(gameId) === review) session.reviews.delete(gameId)
    return result
  }

  function currentRoster(): string | null {
    const { connectionMode, modeSupport, allyHeroIds } = client.gameState
    if (connectionMode !== 'lcu-champ-select' || modeSupport?.status !== 'supported') return null
    return [modeSupport.gameId, ...allyHeroIds].join(':')
  }

  async function loadTeam(
    credentials: LcuCredentials,
    session: RecordSession,
    roster: string
  ): Promise<TeamForm> {
    const unavailable: TeamForm = { status: 'unavailable', byHero: {} }
    const current = () => client.latestLcuCredentials === credentials && currentRoster() === roster
    const raw = await lcuReadOnlyGet(credentials, '/lol-champ-select/v1/session')
    const members = visibleTeam(raw, client.gameState.modeSupport?.gameId ?? null)
    if (!members || !current()) return unavailable
    const byHero: Record<string, TeamFormRow> = {}
    // Use one LCU socket so that select events and polling can still use the other.
    for (const { heroId, target } of members) {
      if (!current()) return unavailable
      if (!client.gameState.allyHeroIds.includes(heroId)) continue
      const key = createHash('sha256').update(target).digest('hex')
      let cached = session.summaries.get(key)
      if (!cached || cached.until <= Date.now()) {
        const history = await lcuReadOnlyGet(
          credentials,
          historyPath(target, TEAM_FORM_LIMIT),
          1800
        ).catch(() => null)
        if (!current()) return unavailable
        const matches = parseHistory(history, TEAM_FORM_LIMIT)
        const row = matches?.length ? summarizeMatches(matches.map((entry) => entry.record)) : null
        cached = { row, until: Date.now() + (matches ? 60_000 : 5000) }
        session.summaries.delete(key)
        if (session.summaries.size >= 5) {
          const oldest = session.summaries.keys().next().value
          if (oldest) session.summaries.delete(oldest)
        }
        session.summaries.set(key, cached)
      }
      if (cached.row) byHero[heroId] = cached.row
    }
    return { status: 'ready', byHero }
  }

  async function getTeamForm(): Promise<TeamForm> {
    const credentials = client.latestLcuCredentials
    if (!credentials) return { status: 'offline', byHero: {} }
    const roster = currentRoster()
    if (!roster) return { status: 'unavailable', byHero: {} }
    const session = sessionFor(credentials)
    if (session.form?.roster === roster) return session.form.pending
    const pending = loadTeam(credentials, session, roster)
      .catch((): TeamForm => ({ status: 'unavailable', byHero: {} }))
      .finally(() => {
        if (session.form?.pending === pending) session.form = undefined
      })
    session.form = { roster, pending }
    return pending
  }

  return { getMatchRecords, getMatchReview, getTeamForm }
}
