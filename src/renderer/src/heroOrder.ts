import type { HeroMeta } from '@shared/types'

export function byHeroWinRate(a: HeroMeta, b: HeroMeta) {
  return b.smoothedWinRate - a.smoothedWinRate || b.games - a.games || a.id.localeCompare(b.id)
}
