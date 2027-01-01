import { smoothWinRate } from '@shared/statistics'
import type { PublicSourceStatus, SeedBundle } from '@shared/types'
import { stages, type Feed, type Sample } from './publicStatsSchema'

export type Provider = 'aramkit' | 'mayhem'
const maxWeight = { aramkit: 0.25, mayhem: 0.05 }
export const providers: Provider[] = ['aramkit', 'mayhem']
export function supportsPublic(base: SeedBundle) {
  return (
    base.meta.mode === 'normal' &&
    (base.meta.activeBand ?? 'all') === 'all' &&
    /^\d{2}\.\d{1,2}$/.test(base.meta.patch)
  )
}

export function sourceStatus(
  provider: Provider,
  base: SeedBundle,
  feed: Feed | undefined,
  enabled: boolean,
  failed: boolean,
  now = Date.now()
): PublicSourceStatus {
  const idle = { weight: 0, details: 0 }
  if (!enabled) return { ...idle, state: 'paused' }
  if (!supportsPublic(base)) return { ...idle, state: 'unsupported' }
  if (!feed || feed.patch !== base.meta.patch)
    return { ...idle, state: failed ? 'failed' : 'waiting' }
  const time = Date.parse(feed.date)
  const day = 86400000
  // ARAMKit reports a date, not the exact end of its game window.
  const older = time + (provider === 'aramkit' ? day : 0) < Date.parse(base.meta.snapshotAt)
  const stale = older || now - time > 7 * day || time - now > 300000
  const details = Object.keys(feed.details)
  return {
    state: stale ? 'outdated' : failed ? 'cached' : 'active',
    date: feed.date,
    matches: feed.matches,
    checked: feed.checked,
    details: details.length,
    weight: stale ? 0 : maxWeight[provider],
    heroRates: Object.fromEntries(
      Object.entries(feed.heroes).map(([id, sample]) => [id, sample[1]])
    ),
    heroSamples: Object.fromEntries(
      Object.entries(feed.heroes).map(([id, sample]) => [id, sample[0]])
    ),
    detailHeroes: provider === 'aramkit' ? details : undefined
  }
}

// Different aggregators can observe the same matches. Blend only their rates,
// never add their wins, denominators, or timestamps to the underlying seed.
function estimate(prior: number, kit: Sample | undefined, ms: Sample | undefined) {
  let shift = 0
  if (kit && kit[0] >= 200)
    shift += ((kit[1] - prior) * maxWeight.aramkit * kit[0]) / (kit[0] + 500)
  if (ms && ms[0] >= 100) shift += ((ms[1] - prior) * maxWeight.mayhem * ms[0]) / (ms[0] + 300)
  return prior + Math.max(-0.015, Math.min(0.015, shift))
}

export function applyPublicStats(
  base: SeedBundle,
  feeds: Partial<Record<Provider, Feed>>,
  status: NonNullable<SeedBundle['meta']['publicSources']>
): SeedBundle {
  const next = { ...base, meta: { ...base.meta, publicSources: status } }
  const kit = status.aramkit.weight ? feeds.aramkit : undefined
  const ms = status.mayhem.weight ? feeds.mayhem : undefined
  if (!kit && !ms) return next
  const rates = (next.cnCalibratedWinRates = { ...base.cnCalibratedWinRates })
  const heroRates = (next.heroes = { ...base.heroes })
  const kitStages: NonNullable<SeedBundle['kitStages']> = {}
  next.kitStages = kitStages
  const excluded = new Set(base.excludedAugmentIds)
  for (const [id, hero] of Object.entries(base.heroes)) {
    const wr = estimate(hero.smoothedWinRate, kit?.heroes[id], ms?.heroes[id])
    heroRates[id] = { ...hero, smoothedWinRate: wr }
    const a = kit?.details[id],
      b = ms?.details[id]
    if (!a && !b) continue
    for (const [card, games, wins] of base.heroAugments[id] ?? []) {
      const meta = base.augments[card]
      if (!meta || excluded.has(card) || games <= 0) continue
      const pair = kit?.dictionary?.[card]
      const verified = pair && pair[0] === meta.name && pair[1] === meta.rarity
      const key = 'augment:' + id + ':' + card
      const ka = verified ? a?.augments[card] : undefined
      const ma = b?.augments[card]
      if ((ka && ka[0] >= 200) || (ma && ma[0] >= 100)) {
        const prior = rates[key] ?? smoothWinRate(wins, games, hero.smoothedWinRate)
        rates[key] = estimate(prior, ka, ma)
      }
      if (!verified || !a?.stages) continue
      for (const stage of stages) {
        const sample = a.stages[stage]?.[card]
        if (!sample || sample[0] < 200) continue
        const suffix = id + ':' + stage + ':' + card
        kitStages[suffix] = sample
        const row = base.heroAugmentStages?.[id]?.[stage]?.find((r) => r[0] === card)
        if (row && row[1] >= 15) {
          const stageKey = 'stage:' + suffix
          const prior =
            rates[stageKey] ??
            smoothWinRate(row[2], row[1], rates[key] ?? smoothWinRate(wins, games, wr), 120)
          rates[stageKey] = estimate(prior, sample, undefined)
        }
      }
    }
    for (const [item, games, wins] of base.heroItems[id] ?? []) {
      if (!base.items[item] || games <= 0) continue
      const ka = a?.items[item],
        ma = b?.items[item]
      if ((ka && ka[0] >= 200) || (ma && ma[0] >= 100)) {
        const key = 'item:' + id + ':' + item
        rates[key] = estimate(
          rates[key] ?? smoothWinRate(wins, games, hero.smoothedWinRate, 200),
          ka,
          ma
        )
      }
    }
  }
  return next
}
