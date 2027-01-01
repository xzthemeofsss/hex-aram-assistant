import { TEAM_FORM_LIMIT } from '@shared/matchRecords'
import { adviseLineup, champSelectPool, personalSwapAlternative } from '@shared/teamAdvisor'
import type { GameLiveState, HeroMeta } from '@shared/types'
import { recentResults, useTeamForm } from './useTeamForm'

export function TeamBrief({
  state,
  heroes
}: {
  state: GameLiveState
  heroes: Record<string, HeroMeta>
}) {
  const pool = champSelectPool(state)
  const form = useTeamForm(state)
  if (!pool) return null
  const advice = adviseLineup(heroes, pool)
  const { members, score, gaps, plan } = advice
  const solo = personalSwapAlternative(advice, state.myHeroId)
  const rows = members.flatMap((h) => {
    const row = form?.byHero[h.id]
    return row && h.id !== state.myHeroId ? [{ hero: h, row }] : []
  })

  return (
    <div className="space-y-1 text-[12px] leading-snug tabular-nums">
      <div className="flex items-baseline gap-2">
        <b className="shrink-0 text-[#e4bf73]">
          {score !== null ? (
            <>
              阵容评分 <span className="text-[18px]">{score}</span>
            </>
          ) : members.length < 5 ? (
            '选人 ' + members.length + '/5'
          ) : (
            '阵容样本不足'
          )}
        </b>
        <span className="text-[#cecac0]">
          {gaps.length ? '待补 ' + gaps.join('、') : '定位齐全'}
        </span>
      </div>
      {plan && (
        <div className="border-l-2 border-[#e4bf73] bg-white/5 px-2 py-1">
          <div>换出 {plan.outgoing.map((h) => h.name).join('、')}</div>
          <b className="text-[#e4bf73]">
            换入 {plan.incoming.map((h) => h.name).join('、')} · {plan.score} 分
          </b>
          <div className="text-[11px] text-[#c1c4bf]">{plan.reasons.join(' · ')}</div>
          {solo && (
            <div className="text-[#b8dcc4]">
              只换自己 · {solo.incoming[0].name} · {solo.score} 分
            </div>
          )}
        </div>
      )}
      {state.connectionMode === 'lcu-champ-select' && (
        <div className="border-t border-white/10 pt-1 text-[11.5px]">
          <div className="text-[#c1c4bf]">
            队友近况 ·{' '}
            {rows.length
              ? '近 ' + TEAM_FORM_LIMIT + ' 场中的海斗战绩'
              : form
                ? '暂无可见战绩'
                : '读取中…'}
          </div>
          {rows.map(({ hero, row }) => (
            <div key={hero.id} className="flex items-center justify-between gap-1">
              <b className="truncate">{hero.name}</b>
              <span className="shrink-0">{recentResults(row)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
