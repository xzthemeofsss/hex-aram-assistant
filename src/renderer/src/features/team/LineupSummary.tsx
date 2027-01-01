import { ArrowRight, Check, UsersRound } from 'lucide-react'
import { MIN_LINEUP_GAMES, personalSwapAlternative, type LineupAdvice } from '@shared/teamAdvisor'
import { Button } from '@/components/ui/button'

interface SummaryProps {
  advice: LineupAdvice
  onApply?: () => void
  fullRoster: boolean
  myHeroId: string | null
}

export function LineupSummary({ advice, onApply, fullRoster, myHeroId }: SummaryProps) {
  const { members, candidates, coverage, strength, gaps, score, plan } = advice
  const complete = members.length === 5
  const solo = personalSwapAlternative(advice, myHeroId)
  const sampled = members.every((h) => h.games >= MIN_LINEUP_GAMES)
  const gapLabel = !members.length
    ? '等待选人'
    : gaps.length
      ? '待补 ' + gaps.join('、')
      : '定位齐全'
  const notice = !sampled
    ? '上场英雄样本不足，暂不评分'
    : !complete
      ? onApply
        ? '继续选满五人，或扩大候选范围。'
        : '等待队友选完英雄'
      : candidates.length
        ? '当前阵容已达候选范围内的最高分'
        : '暂无可用替补'
  return (
    <section className="border-t border-border" aria-label="阵容分析">
      <div className="flex items-center gap-4 px-4 py-3">
        <div className="w-24 shrink-0 border-r border-border">
          <div className="text-2xs text-muted-foreground">阵容评分</div>
          <strong className="text-[32px] leading-tight text-primary tabular-nums">
            {score ?? '—'}
          </strong>
          <span className="text-2xs text-muted-foreground"> / 100</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2">
            <b>{gapLabel}</b>
            <span className="text-2xs text-muted-foreground">
              定位 {coverage.reduce((n, r) => n + r.points, 0)}/80 · 梯队 {sampled ? strength : '—'}
              /20
            </span>
          </div>
          <div className="grid grid-cols-6 gap-2 text-[12px]">
            {coverage.map((role) => (
              <div key={role.label}>
                <div className="mb-1 h-1 bg-muted">
                  <div
                    className="h-full bg-primary"
                    style={{ width: (role.points / role.max) * 100 + '%' }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-0.5">
                  <span title={role.label}>{role.label === '持续输出' ? '持续' : role.label}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {role.points}/{role.max}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mx-4 mb-3 border border-primary/35 border-l-2 border-l-primary bg-primary/5 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <UsersRound size={16} className="text-primary" />
          <b>{complete ? '换人建议' : '补全阵容'}</b>
          <span className="text-2xs text-muted-foreground">
            {fullRoster ? '全英雄池' : '可用替补'} · {candidates.length} 位
          </span>
          {plan && (
            <strong className="ml-auto text-sm text-primary">
              {plan.score} 分{' '}
              {score !== null && <span className="text-accent">+{plan.score - score}</span>}
            </strong>
          )}
          {plan && onApply && (
            <Button size="xs" onClick={onApply} className="rounded-sm">
              <Check />
              {complete ? '模拟换人' : '一键补齐'}
            </Button>
          )}
        </div>
        {plan ? (
          <>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 font-semibold">
              {plan.outgoing.length > 0 && (
                <>
                  <span className="text-muted-foreground">
                    换出 {plan.outgoing.map((h) => h.name).join('、')}
                  </span>
                  <ArrowRight size={14} className="text-primary" />
                </>
              )}
              <span>
                {complete ? '换入' : '加入'} {plan.incoming.map((h) => h.name).join('、')}
              </span>
            </div>
            <div className="mt-1 text-2xs text-muted-foreground">{plan.reasons.join(' · ')}</div>
            {solo && (
              <div className="mt-1.5 border-t border-primary/20 pt-1.5 text-2xs">
                <b className="mr-2 text-accent">
                  只换自己 · {solo.incoming[0].name} · {solo.score} 分
                </b>
                {solo.reasons.join(' · ')}
              </div>
            )}
          </>
        ) : (
          <div className="mt-1 text-muted-foreground">{notice}</div>
        )}
      </div>
      <details className="mx-4 mb-3 text-2xs text-muted-foreground">
        <summary className="cursor-pointer hover:text-foreground">
          评分规则 · 仅作阵容参考，不预测对局胜率
        </summary>
        <p className="mt-1">
          按英雄资料估算。坦克定位或坦克伤害类型计前排，辅助定位计辅助，两者都包含副定位。主定位为法师或射手计远程，战士或射手计持续输出。
          物理、法术按伤害类型分别计分，混伤只补缺少项的一半。相同定位只计一次。
        </p>
        <p className="mt-1">
          T0 至 T4 每位英雄依次计 4、3、2、1、0 分。每位至少需要 {MIN_LINEUP_GAMES} 局样本。
          同分时优先少换人。队友近期表现不计入评分。
        </p>
      </details>
    </section>
  )
}
