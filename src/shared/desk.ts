import type { SituationalAugmentEval } from './types'

export interface DeskRanking {
  id: string
  games: number
  winRate: number
  share: number
  delta: number
  heroCount: number
}

export interface DeskAssessment {
  heroId: string
  picked: string[]
  offered: string[]
  candidates: SituationalAugmentEval[]
  route: string
  itemIds: string[]
  shoeId: string | null
}
