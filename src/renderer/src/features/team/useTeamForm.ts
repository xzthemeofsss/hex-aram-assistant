import { useEffect, useState } from 'react'
import type { TeamForm, TeamFormRow } from '@shared/matchRecords'
import type { GameLiveState } from '@shared/types'

const unavailable: TeamForm = { status: 'unavailable', byHero: {} }

export function useTeamForm(state: GameLiveState | null): TeamForm | null {
  const roster =
    state?.connectionMode === 'lcu-champ-select' &&
    state.modeSupport?.status === 'supported' &&
    state.allyHeroIds.length
      ? [state.modeSupport.gameId, state.champSelectRefreshRevision, ...state.allyHeroIds].join(':')
      : null
  const [reply, setReply] = useState<{ roster: string; form: TeamForm } | null>(null)
  useEffect(() => {
    if (!roster) return
    let current = true
    async function load(key: string) {
      let form: TeamForm
      try {
        form = (await window.hexbuddy?.getTeamForm?.()) ?? unavailable
      } catch {
        form = unavailable
      }
      if (current) setReply({ roster: key, form })
    }
    void load(roster)
    return () => {
      current = false
    }
  }, [roster])
  return roster && reply?.roster === roster ? reply.form : null
}

export function recentResults(row: TeamFormRow): string {
  return row.wins + '胜' + (row.games - row.wins) + '负 · KDA ' + row.kda.toFixed(1)
}
