import { modeRestriction } from './gameMode'
import type { GameLiveState, HeroMeta, TierGrade } from './types'

export interface LineupPool {
  team: readonly string[]
  bench: readonly string[]
  locked?: readonly string[]
  fill?: boolean
}

export interface LineupPlan {
  members: HeroMeta[]
  incoming: HeroMeta[]
  outgoing: HeroMeta[]
  score: number
  reasons: string[]
}

export interface LineupAdvice {
  members: HeroMeta[]
  candidates: HeroMeta[]
  coverage: Array<{ label: string; points: number; max: number }>
  gaps: string[]
  strength: number
  score: number | null
  plan: LineupPlan | null
}

export function champSelectPool(state: GameLiveState): LineupPool | null {
  const selecting =
    state.connectionMode === 'lcu-champ-select' ||
    (state.connectionMode === 'simulator' && state.simulatorScene === 'champ-select')
  if (!selecting || modeRestriction(state)) return null
  const others =
    state.connectionMode === 'simulator'
      ? (state.teammateHeroIds ?? state.allyHeroIds)
      : state.allyHeroIds
  const team = state.myHeroId ? [state.myHeroId, ...others] : others
  const bench =
    state.champSelectBenchEnabled === false ||
    state.champSelectBenchPayloadState === 'missing' ||
    state.champSelectBenchPayloadState === 'invalid'
      ? []
      : state.benchHeroIds.filter((id) => !state.waitingBenchHeroIds?.includes(id))
  return { team: [...new Set(team)], bench }
}

const TIER_POINTS: Record<TierGrade, number> = { T0: 4, T1: 3, T2: 2, T3: 1, T4: 0 }
export const MIN_LINEUP_GAMES = 500
const roles = [
  {
    label: '前排',
    max: 20,
    matches: (h: HeroMeta) => h.damageType === 'TANK' || h.roles.includes('tank')
  },
  { label: '物理', max: 16, matches: (h: HeroMeta) => h.damageType === 'AD', hybrid: true },
  { label: '法术', max: 16, matches: (h: HeroMeta) => h.damageType === 'AP', hybrid: true },
  {
    label: '远程',
    max: 10,
    matches: (h: HeroMeta) => h.roles[0] === 'mage' || h.roles[0] === 'marksman'
  },
  {
    label: '持续输出',
    max: 10,
    matches: (h: HeroMeta) => h.roles[0] === 'fighter' || h.roles[0] === 'marksman'
  },
  { label: '辅助', max: 8, matches: (h: HeroMeta) => h.roles.includes('support') }
]
const mixedDamage = 1 << roles.length

function roleMask(hero: HeroMeta): number {
  return roles.reduce(
    (mask, role, i) => (role.matches(hero) ? mask | (1 << i) : mask),
    hero.damageType === 'MIXED' ? mixedDamage : 0
  )
}

function coverageFor(mask: number): LineupAdvice['coverage'] {
  return roles.map(({ label, max, hybrid }, i) => ({
    label,
    max,
    points: mask & (1 << i) ? max : hybrid && mask & mixedDamage ? max / 2 : 0
  }))
}

function scoreFor(coverage: LineupAdvice['coverage'], strength: number): number {
  return coverage.reduce((sum, role) => sum + role.points, strength)
}

interface Selection {
  members: HeroMeta[]
  strength: number
  swaps: number
}

function optimize(advice: LineupAdvice, locked: readonly string[]): LineupPlan | null {
  const { members, candidates, score, coverage } = advice
  const fixed = members.filter((h) => locked.includes(h.id))
  const optional = members.filter((h) => !locked.includes(h.id))
  const choices = Array.from({ length: 6 }, () => new Map<number, Selection>())
  choices[fixed.length].set(
    fixed.reduce((mask, h) => mask | roleMask(h), 0),
    {
      members: fixed,
      strength: fixed.reduce((sum, h) => sum + TIER_POINTS[h.tier], 0),
      swaps: 0
    }
  )
  // Equal-size groups covering the same roles have identical options for each remaining hero.
  for (const hero of [...optional, ...candidates]) {
    const bits = roleMask(hero)
    const extra = members.includes(hero) ? 0 : 1
    for (let size = 4; size >= fixed.length; size--) {
      for (const [mask, group] of choices[size]) {
        const key = mask | bits
        const prior = choices[size + 1].get(key)
        const strength = group.strength + TIER_POINTS[hero.tier]
        const swaps = group.swaps + extra
        if (
          prior &&
          (prior.strength > strength || (prior.strength === strength && prior.swaps <= swaps))
        )
          continue
        choices[size + 1].set(key, { members: [...group.members, hero], strength, swaps })
      }
    }
  }

  let best: LineupPlan | null = null
  for (const [mask, group] of choices[5]) {
    const next = coverageFor(mask)
    const value = scoreFor(next, group.strength)
    if (score !== null && value <= score) continue
    if (
      best &&
      (best.score > value || (best.score === value && best.incoming.length <= group.swaps))
    )
      continue
    const reasons: string[] = []
    for (const [index, role] of next.entries()) {
      const diff = role.points - coverage[index].points
      if (diff) reasons.push(role.label + (diff > 0 ? ' +' : ' ') + diff)
    }
    const tierDiff = group.strength - advice.strength
    if (tierDiff) reasons.push('梯队 ' + (tierDiff > 0 ? '+' : '') + tierDiff)
    const incoming = group.members.filter((hero) => !members.includes(hero))
    const outgoing = members.filter((hero) => !group.members.includes(hero))
    const lineup = outgoing.length
      ? members.map((hero) => incoming[outgoing.indexOf(hero)] ?? hero)
      : [...members, ...incoming]
    best = {
      members: lineup,
      incoming,
      outgoing,
      score: value,
      reasons
    }
  }
  return best
}

export function personalSwapAlternative(
  advice: LineupAdvice,
  heroId: string | null
): LineupPlan | null {
  const outgoing = advice.plan?.outgoing
  if (!heroId || !outgoing?.length || (outgoing.length === 1 && outgoing[0].id === heroId))
    return null
  const teammates = advice.members.filter((h) => h.id !== heroId)
  return teammates.length === 4
    ? optimize(
        advice,
        teammates.map((h) => h.id)
      )
    : null
}

export function adviseLineup(heroes: Record<string, HeroMeta>, pool: LineupPool): LineupAdvice {
  const members = [...new Set(pool.team)]
    .filter((id) => Object.hasOwn(heroes, id))
    .map((id) => heroes[id])
    .slice(0, 5)
  const candidates = [...new Set(pool.bench)]
    .map((id) => heroes[id])
    .filter((h) => h && h.games >= MIN_LINEUP_GAMES && !members.includes(h))
    .sort((a, b) => b.smoothedWinRate - a.smoothedWinRate)
  const coverage = coverageFor(members.reduce((mask, h) => mask | roleMask(h), 0))
  const strength = members.reduce((sum, h) => sum + TIER_POINTS[h.tier], 0)
  const complete = members.length === 5
  const sampled = members.every((h) => h.games >= MIN_LINEUP_GAMES)
  const advice: LineupAdvice = {
    members,
    candidates,
    coverage,
    strength,
    gaps: coverage.filter((role) => role.points < role.max).map((role) => role.label),
    score: complete && sampled ? scoreFor(coverage, strength) : null,
    plan: null
  }
  if (sampled && candidates.length && (complete || pool.fill)) {
    advice.plan = optimize(advice, complete ? (pool.locked ?? []) : pool.team)
  }
  return advice
}
