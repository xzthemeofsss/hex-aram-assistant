import type { HeroMeta } from '@shared/types'
import type { LineupPlan } from '@shared/teamAdvisor'

export interface Draft {
  team: string[]
  bench: string[]
  locked: string[]
}

const STORAGE_KEY = 'hexbuddy.teamDraft'
export const emptyDraft: Draft = { team: [], bench: [], locked: [] }

export function loadDraft(heroes: Record<string, HeroMeta>): Draft {
  try {
    const draft = JSON.parse(
      window.sessionStorage.getItem(STORAGE_KEY) || 'null'
    ) as Partial<Draft> | null
    if (!draft) return emptyDraft
    const read = (ids: unknown): string[] =>
      Array.isArray(ids)
        ? [...new Set(ids.filter((id) => typeof id === 'string' && Object.hasOwn(heroes, id)))]
        : []
    const team = read(draft.team).slice(0, 5)
    return {
      team,
      bench: read(draft.bench).filter((id) => !team.includes(id)),
      locked: read(draft.locked).filter((id) => team.includes(id))
    }
  } catch {
    return emptyDraft
  }
}

export function saveDraft(draft: Draft): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(draft))
  } catch {
    // Keep the in-memory draft when browser storage is unavailable.
  }
}

export function applyPlan(draft: Draft, plan: LineupPlan): Draft {
  const team = plan.members.map((hero) => hero.id)
  const outgoing = plan.outgoing.map((hero) => hero.id)
  const bench = draft.bench.length
    ? draft.bench.filter((id) => !team.includes(id)).concat(outgoing)
    : []
  return { ...draft, team, bench }
}
