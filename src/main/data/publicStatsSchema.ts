import type { SeedBundle } from '@shared/types'

export type Sample = [games: number, winRate: number]
export type Rates = Record<string, Sample>
export const stages = ['1', '2', '3', '4'] as const
export interface Detail {
  augments: Rates
  items: Rates
  stages?: Partial<Record<(typeof stages)[number], Rates>>
}
export interface Feed {
  patch: string
  date: string
  matches: number
  checked: number
  heroes: Rates
  details: Record<string, Detail>
  // ARAMKit's immutable data folder and verified augment dictionary.
  path?: string
  dictionary?: Record<string, [string, string]>
}

function requireValid(test: unknown): asserts test {
  if (!test) throw new Error('Invalid community statistics')
}
function record(v: unknown): Record<string, unknown> {
  requireValid(v && typeof v === 'object' && !Array.isArray(v))
  return v as Record<string, unknown>
}
function array(v: unknown, max: number): unknown[] {
  requireValid(Array.isArray(v) && v.length > 0 && v.length <= max)
  return v
}
function natural(v: unknown, limit = 1_000_000_000): number {
  requireValid(typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= limit)
  return v
}
function identifier(v: unknown) {
  requireValid(typeof v === 'string' && /^[1-9]\d{0,6}$/.test(v))
  return v
}
function fraction(v: unknown): number {
  requireValid(typeof v === 'number' && v >= 0 && v <= 1)
  return v
}
function dateString(v: unknown) {
  requireValid(typeof v === 'string' && /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?Z)?$/.test(v))
  const time = Date.parse(v)
  requireValid(
    Number.isFinite(time) &&
      time <= Date.now() + 300_000 &&
      new Date(time).toISOString().slice(0, 10) === v.slice(0, 10)
  )
  return v
}
function folder(v: unknown, prefix: string, patch: string) {
  requireValid(
    typeof v === 'string' &&
      v.startsWith(prefix + '/' + patch + '-') &&
      /^(?:resources|data)\/\d{2}\.\d{1,2}-(?:\d{8}-)?[a-f0-9]{8,64}$/.test(v)
  )
  return v
}
export function kitVersion(raw: unknown, patch: string) {
  const row = record(array(record(raw).versions, 100).find((r) => record(r).version === patch))
  const date = dateString(row.dataDate)
  const path = folder(row.dataPath, 'data', patch)
  requireValid(date.length === 10 && path.includes('-' + date.replaceAll('-', '') + '-'))
  return {
    patch,
    path,
    date,
    matches: natural(row.allMatches),
    resources: folder(row.resourcePath, 'resources', patch)
  }
}

function kitRates(raw: unknown) {
  const out: Rates = {}
  for (const value of array(raw, 2000)) {
    const r = record(value)
    const id = String(natural(r.id, 9999999))
    requireValid(!out[id])
    out[id] = [natural(r.sampleCount), fraction(r.winRate)]
  }
  return out
}
function totals(feed: Feed, base: SeedBundle) {
  let players = 0,
    wins = 0,
    mapped = 0
  for (const [id, [count, rate]] of Object.entries(feed.heroes)) {
    players += count
    wins += count * rate
    if (base.heroes[id]) mapped++
  }
  requireValid(
    mapped >= Object.keys(base.heroes).length * 0.9 &&
      players === 10 * feed.matches &&
      Math.abs(wins / players - 0.5) < 0.001
  )
  return feed
}
export function parseKit(
  version: ReturnType<typeof kitVersion>,
  roster: unknown,
  raw: unknown,
  base: SeedBundle
): Feed {
  const dictionary: NonNullable<Feed['dictionary']> = {}
  for (const [id, value] of Object.entries(record(raw))) {
    const row = record(value)
    requireValid(typeof row.name === 'string' && typeof row.rarity === 'string')
    dictionary[identifier(id)] = [row.name, row.rarity]
  }
  requireValid(Object.keys(dictionary).length > 0)
  const { patch, path, date, matches } = version
  return totals(
    {
      patch,
      path,
      date,
      matches,
      checked: Date.now(),
      heroes: kitRates(record(roster).rows),
      dictionary,
      details: {}
    },
    base
  )
}
export function parseKitDetail(raw: unknown, id: string, feed: Feed): Detail {
  const r = record(raw),
    hero = record(r.champion),
    stats = record(hero.stats)
  requireValid(
    String(natural(hero.id)) === id &&
      stats.sampleCount === feed.heroes[id]?.[0] &&
      stats.winRate === feed.heroes[id]?.[1]
  )
  const a = record(r.augments),
    byStage = record(a.stages)
  const detail: Detail = {
    augments: kitRates(a.all),
    items: kitRates(record(record(r.items).unfiltered).all),
    stages: {}
  }
  for (const stage of stages) detail.stages![stage] = kitRates(byStage[stage])
  return detail
}

// The public patch year (26.24) and game build (16.24) have different major numbers.
export function publicPatch(patch: string) {
  requireValid(/^\d{2}\.\d{1,2}$/.test(patch))
  const [major, minor] = patch.split('.')
  return String(Number(major) + 10) + '.' + minor
}
export function parseMayhem(raw: unknown, base: SeedBundle): Feed {
  const r = record(raw),
    patch = base.meta.patch
  requireValid(r.queue_id === 2400 && r.patch === publicPatch(patch))
  const date = dateString(r.generated_at)
  requireValid(date.endsWith('Z'))
  const feed: Feed = {
    patch,
    date,
    matches: natural(r.matches),
    checked: Date.now(),
    heroes: {},
    details: {}
  }
  function add(rows: Rates, id: string, count: unknown, wins: unknown) {
    const n = natural(count)
    requireValid(
      !rows[id] && typeof wins === 'number' && Number.isSafeInteger(wins) && wins >= 0 && wins <= n
    )
    rows[id] = [n, wins / n]
  }
  for (const entry of array(r.champions, 512)) {
    const hero = record(entry),
      id = String(natural(hero.champion_id, 9999999))
    add(feed.heroes, id, hero.games, hero.wins)
    feed.details[id] = { augments: {}, items: {} }
  }
  for (const kind of ['augments', 'items'] as const) {
    for (const entry of array(r['champion_' + kind], 150000)) {
      const row = record(entry),
        id = String(natural(row.champion_id, 9999999))
      const key = String(natural(row[kind === 'items' ? 'item_id' : 'augment_id'], 9999999))
      requireValid(feed.details[id] && natural(row.picks) <= feed.heroes[id][0])
      add(feed.details[id][kind], key, row.picks, row.wins)
    }
  }
  return totals(feed, base)
}

// Only persist counters, probabilities and the ID dictionary, never user or match data.
export function parseFeedCache(raw: unknown, base: SeedBundle, kit: boolean): Feed {
  const r = record(raw)
  requireValid(
    r.patch === base.meta.patch &&
      typeof r.checked === 'number' &&
      r.checked > 0 &&
      r.checked <= Date.now() + 300_000
  )
  function rates(value: unknown) {
    const rows: Rates = {}
    for (const [key, pair] of Object.entries(record(value))) {
      requireValid(Array.isArray(pair) && pair.length === 2)
      rows[identifier(key)] = [natural(pair[0]), fraction(pair[1])]
    }
    return rows
  }
  const feed: Feed = {
    patch: r.patch,
    date: dateString(r.date),
    matches: natural(r.matches),
    checked: r.checked,
    heroes: rates(r.heroes),
    details: {}
  }
  requireValid(kit === Boolean(r.path) && kit === (feed.date.length === 10))
  if (kit) {
    feed.path = folder(r.path, 'data', feed.patch)
    requireValid(feed.path.includes('-' + feed.date.replaceAll('-', '') + '-'))
    feed.dictionary = {}
    for (const [id, pair] of Object.entries(record(r.dictionary))) {
      requireValid(
        Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string'
      )
      feed.dictionary[identifier(id)] = [pair[0], pair[1]]
    }
  }
  for (const [id, value] of Object.entries(record(r.details))) {
    requireValid(feed.heroes[identifier(id)])
    const row = record(value)
    const detail: Detail = { augments: rates(row.augments), items: rates(row.items) }
    if (kit) {
      detail.stages = {}
      for (const stage of stages) detail.stages[stage] = rates(record(row.stages)[stage])
    }
    feed.details[id] = detail
  }
  return totals(feed, base)
}
