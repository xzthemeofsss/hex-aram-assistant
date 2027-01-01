import { useEffect, useState } from 'react'
import type { MatchRecordsResult } from '@shared/matchRecords'

type HistoryState = MatchRecordsResult | { status: 'loading' }

function awaitingSettlement(result: MatchRecordsResult): boolean {
  if (result.status !== 'ready') return result.status === 'unavailable'
  const latest = result.matches[0]
  if (!latest?.startedAt || !latest.durationSec) return true
  const endedAt = latest.startedAt + latest.durationSec * 1000
  return Math.abs(Date.now() - endedAt) > 3 * 60_000
}

export function useMatchRecords(postGame: boolean) {
  const [afterMatch] = useState(postGame)
  const [state, setState] = useState<HistoryState>({ status: 'loading' })
  const [revision, setRevision] = useState(0)
  const refresh = () => {
    setState({ status: 'loading' })
    setRevision((n) => n + 1)
  }
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    async function read(attempt: number) {
      let result: MatchRecordsResult
      try {
        result = await window.hexbuddy.getMatchRecords()
      } catch {
        result = { status: 'unavailable' }
      }
      if (!active) return
      setState((previous) =>
        attempt > 0 && previous.status === 'ready' && result.status === 'unavailable'
          ? previous
          : result
      )
      if (afterMatch && revision === 0 && attempt < 2 && awaitingSettlement(result)) {
        timer = setTimeout(() => void read(attempt + 1), attempt === 0 ? 6000 : 12000)
      }
    }
    void read(0)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [revision, afterMatch])
  return { state, refresh }
}
