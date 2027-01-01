import { useEffect, useState } from 'react'
import type { DeskAssessment } from '@shared/desk'
import type { GameLiveState, TacticalAdvice } from '@shared/types'
import { modeRestriction } from '@shared/gameMode'

export const pct = (n: number) => (n * 100).toFixed(1) + '%'
export function diff(n: number) {
  const points = Number((100 * n).toFixed(1))
  return (points > 0 ? '+' : '') + points.toFixed(1)
}
export const count = (n: number) => n.toLocaleString('zh-CN')
export const tier = { T0: '夯', T1: '顶级', T2: '人上人', T3: 'NPC', T4: '拉完了' }
export const quality = { prismatic: '棱彩', gold: '黄金', silver: '白银' }

export function useAssessment(
  heroId: string,
  revision: object,
  picked: string[] = [],
  offered: string[] = []
) {
  const [result, setResult] = useState<DeskAssessment | null>(null)
  const [error, setError] = useState(false)
  const args = JSON.stringify([picked, offered])
  useEffect(() => {
    let active = true
    // Keep matching rows mounted during a catalog refresh. The key below hides stale selections.
    setError(false)
    if (heroId) {
      const [chosen, cards] = JSON.parse(args) as [string[], string[]]
      window.hexbuddy
        .evaluateDesk(heroId, chosen, cards)
        .then((value) => {
          if (active) {
            setResult(value)
            setError(!value)
          }
        })
        .catch(() => {
          if (active) setError(true)
        })
    }
    return () => {
      active = false
    }
  }, [heroId, args, revision])
  return {
    result:
      !error &&
      result?.heroId === heroId &&
      JSON.stringify([result.picked, result.offered]) === args
        ? result
        : null,
    error
  }
}

// Live inventory updates frequently. Only changes that alter advice should trigger a new IPC call.
export function useLiveAnalysis(state: GameLiveState, enabled: boolean) {
  const id =
    enabled &&
    !modeRestriction(state) &&
    (state.connectionMode === 'live-in-game' || state.connectionMode === 'simulator')
      ? state.myHeroId
      : null
  const key = id
    ? JSON.stringify([
        state.modeSupport?.gameId,
        state.candidateAugmentIds,
        state.pickedAugmentIds,
        state.currentItemIds,
        state.currentLevel,
        state.selectedArchetypeId,
        state.allyHeroIds,
        state.enemyHeroIds,
        state.isDead,
        state.enemyPlayers,
        state.allyPlayers
      ])
    : ''
  const [value, setValue] = useState<{ id: string; key: string; advice: TacticalAdvice | null }>()
  useEffect(() => {
    if (!id) {
      setValue(undefined)
      return
    }
    let active = true
    window.hexbuddy
      .getTacticalAdvice(id)
      .then((advice) => {
        if (active) setValue({ id, key, advice })
      })
      .catch(() => {
        if (active) setValue({ id, key, advice: null })
      })
    return () => {
      active = false
    }
  }, [id, key])
  return value && value.id === id && value.key === key ? value.advice : undefined
}
