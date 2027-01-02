import { catalogImage } from '@/lib/catalogImage'
import { byHeroWinRate } from '@/heroOrder'
import { useEffect, useMemo, useState } from 'react'
import {
  ChevronRight,
  LockKeyhole,
  LockKeyholeOpen,
  Plus,
  RotateCcw,
  Search,
  X
} from 'lucide-react'
import type { GameLiveState, HeroDetailGuide, HeroMeta, HeroRole } from '@shared/types'
import { TEAM_FORM_LIMIT } from '@shared/matchRecords'
import { matchesSearchQuery } from '@shared/pinyin'
import { adviseLineup, champSelectPool, type LineupPool } from '@shared/teamAdvisor'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LineupSummary } from './LineupSummary'
import { applyPlan, emptyDraft, loadDraft, saveDraft, type Draft } from './draft'
import { useTeamForm, recentResults } from './useTeamForm'

const roleNames: Record<HeroRole, string> = {
  fighter: '战士',
  tank: '坦克',
  mage: '法师',
  marksman: '射手',
  assassin: '刺客',
  support: '辅助'
}
const damageLabels = { AD: '物理', AP: '法术', TANK: '承伤', MIXED: '混伤' }

interface TeamAdvisorProps {
  heroes: Record<string, HeroMeta>
  gameState: GameLiveState
  onSelectHero: (id: string) => void
}

function Portrait({ hero }: { hero: HeroMeta }) {
  return (
    <span className="relative inline-grid size-7 shrink-0 place-items-center overflow-hidden rounded-sm border border-border bg-muted text-xs">
      {hero.name.slice(0, 1)}
      {catalogImage(hero) && (
        <img
          src={catalogImage(hero)}
          width={28}
          height={28}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-cover"
          onError={(event) => {
            event.currentTarget.hidden = true
          }}
        />
      )}
    </span>
  )
}

function HeroPool({
  heroes,
  draft,
  update
}: {
  heroes: Record<string, HeroMeta>
  draft: Draft
  update: (next: Draft) => void
}) {
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<HeroRole | ''>('')
  const rows = useMemo(
    () =>
      Object.values(heroes)
        .filter(
          (h) =>
            (!role || h.roles.includes(role)) &&
            matchesSearchQuery(query, {
              name: h.name,
              pinyinFull: h.pinyinFull,
              pinyinInitials: h.pinyinInitials,
              extraKeywords: h.title + ' ' + h.alias
            })
        )
        .sort(byHeroWinRate),
    [heroes, role, query]
  )
  const full = draft.team.length >= 5
  return (
    <aside
      aria-label="英雄池"
      className="flex min-h-0 w-[31%] min-w-[286px] flex-col border-r border-border"
    >
      <div className="flex items-center gap-3 px-3 py-2.5">
        <b className="shrink-0">英雄池</b>
        <div className="relative flex-1">
          <Search
            size={14}
            className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="搜索英雄"
            name="team-search"
            autoComplete="off"
            placeholder="英雄名、外号或拼音…"
            className="rounded-sm border-border bg-background pl-7"
          />
        </div>
      </div>
      <div className="grid grid-cols-7 gap-0.5 border-b border-border px-3 pb-2">
        {(['', ...Object.keys(roleNames)] as Array<HeroRole | ''>).map((key) => (
          <Button
            key={key}
            size="xs"
            variant="ghost"
            className="rounded-sm px-0 aria-pressed:bg-primary/10 aria-pressed:text-primary hover:bg-muted"
            aria-pressed={key === role}
            onClick={() => setRole(key)}
          >
            {key ? roleNames[key].slice(0, 1) : '全部'}
          </Button>
        ))}
      </div>
      <div className="flex justify-between bg-muted px-3 py-1.5 text-2xs text-muted-foreground">
        <span>{rows.length} 位英雄</span>
        <span>按胜率排序</span>
      </div>
      <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
        {rows.map((h) => {
          const onTeam = draft.team.includes(h.id)
          const onBench = draft.bench.includes(h.id)
          return (
            <div
              key={h.id}
              className="flex min-h-11 items-center gap-2 px-3 py-1 even:bg-[var(--desk-stripe)] hover:bg-primary/5"
            >
              <Portrait hero={h} />
              <span className="min-w-0 flex-1 truncate font-semibold" title={h.name}>
                {h.name}
              </span>
              <span className="text-2xs text-muted-foreground">{h.tier}</span>
              {onTeam ? (
                <span className="w-22 text-center font-semibold text-accent">已上场</span>
              ) : (
                <div className="flex w-22 justify-end gap-1">
                  {!full && (
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={'上场 ' + h.name}
                      className="rounded-sm bg-primary/10 px-1.5 text-primary hover:bg-primary/20"
                      onClick={() =>
                        update({
                          ...draft,
                          team: [...draft.team, h.id],
                          bench: draft.bench.filter((id) => id !== h.id)
                        })
                      }
                    >
                      上场
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-pressed={onBench}
                    aria-label={(onBench ? '移出替补 ' : '加入替补 ') + h.name}
                    className="rounded-sm px-1.5 hover:bg-muted aria-pressed:bg-muted aria-pressed:text-primary"
                    onClick={() =>
                      update({
                        ...draft,
                        bench: onBench
                          ? draft.bench.filter((id) => id !== h.id)
                          : [...draft.bench, h.id]
                      })
                    }
                  >
                    {onBench ? '移除' : '替补'}
                  </Button>
                </div>
              )}
            </div>
          )
        })}
        {!rows.length && (
          <div className="p-5 text-center text-muted-foreground">没有匹配的英雄</div>
        )}
      </div>
    </aside>
  )
}

function SpellAdvice({
  hero,
  onSelectHero
}: {
  hero: HeroMeta
  onSelectHero: TeamAdvisorProps['onSelectHero']
}) {
  const [pair, setPair] = useState<HeroDetailGuide['bestSpells'][number] | null>()
  useEffect(() => {
    let current = true
    async function load() {
      try {
        const guide = await window.hexbuddy?.getHeroGuide?.(hero.id)
        if (current) setPair(guide?.bestSpells[0] ?? null)
      } catch {
        if (current) setPair(null)
      }
    }
    void load()
    return () => {
      current = false
    }
  }, [hero])
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border bg-muted/40 px-4 py-2 text-2xs">
      <span className="text-muted-foreground">{hero.name} · 召唤师技能</span>
      <b className="text-primary">
        {pair === undefined ? '读取中…' : pair?.games ? pair.label : '暂无样本'}
      </b>
      {pair && pair.games > 0 && (
        <span className="text-muted-foreground">
          {(pair.winRate * 100).toFixed(1)}% 胜率 · {pair.games.toLocaleString('zh-CN')} 局
        </span>
      )}
      <Button
        variant="ghost"
        size="xs"
        className="ml-auto text-primary hover:bg-muted"
        onClick={() => onSelectHero(hero.id)}
      >
        英雄攻略
        <ChevronRight />
      </Button>
    </div>
  )
}

export function TeamAdvisor({ heroes, gameState, onSelectHero }: TeamAdvisorProps) {
  const [draft, setDraft] = useState(() => loadDraft(heroes))
  const [manual, setManual] = useState(false)
  const [selected, setSelected] = useState('')
  const live = useMemo(() => champSelectPool(gameState), [gameState])
  const tracking = !!live && !manual
  const simulated = tracking && gameState.connectionMode === 'simulator'
  const fullRoster = !tracking && draft.bench.length === 0
  const advice = useMemo(() => {
    const pool: LineupPool =
      tracking && live
        ? live
        : {
            ...draft,
            bench: fullRoster ? Object.keys(heroes) : draft.bench,
            fill: true
          }
    return adviseLineup(heroes, pool)
  }, [draft, heroes, tracking, live, fullRoster])
  const { members, plan } = advice
  const form = useTeamForm(tracking ? gameState : null)
  const focus = tracking
    ? members.find((h) => h.id === gameState.myHeroId)
    : (members.find((h) => h.id === selected) ?? members[0])
  const bench = tracking ? advice.candidates : draft.bench.map((id) => heroes[id]).filter(Boolean)
  const update = (next: Draft) => {
    setDraft(next)
    saveDraft(next)
  }
  const observe = tracking && !simulated

  return (
    <div className="desk-pad flex min-h-0 min-w-0 flex-1 tabular-nums">
      <div className="desk-sheet flex min-h-0 w-full overflow-hidden">
        {!tracking && <HeroPool heroes={heroes} draft={draft} update={update} />}
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <header className="flex min-h-12 flex-wrap items-center gap-2 border-b border-border px-4 py-2">
            <h2 className="text-sm font-bold">五人阵容</h2>
            <b className="text-primary">{members.length} / 5</b>
            <span className="text-2xs text-muted-foreground">
              {tracking ? (simulated ? '选人校准' : '本局选人 · 只读') : '离线搭配'}
            </span>
            <div className="ml-auto flex gap-1">
              {live && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setManual(tracking)}
                  className="rounded-sm bg-muted text-foreground hover:bg-primary/10"
                >
                  {tracking ? '离线搭配' : '回到本局'}
                </Button>
              )}
              {!tracking && (
                <Button
                  variant="ghost"
                  size="xs"
                  className="hover:bg-muted"
                  disabled={!draft.team.length && !draft.bench.length}
                  onClick={() => {
                    update(emptyDraft)
                    setSelected('')
                  }}
                >
                  <RotateCcw />
                  清空
                </Button>
              )}
            </div>
          </header>
          <div className="flex items-center gap-3 bg-[var(--desk-bar)] px-4 py-1.5 text-2xs font-semibold text-muted-foreground">
            <span className="flex-1">{tracking ? '英雄' : '英雄 · 点击查看技能'}</span>
            <span className="w-24">定位 · 伤害</span>
            <span className="w-28 text-right">梯队 · 英雄胜率</span>
            {observe && (
              <span className="w-54 text-right">近 {TEAM_FORM_LIMIT} 场中的海斗战绩</span>
            )}
            {!tracking && <span className="w-20 text-right">锁定 / 移除</span>}
          </div>
          {Array.from({ length: 5 }, (_, index) => {
            const h = members[index]
            if (!h)
              return (
                <div
                  key={'empty-' + index}
                  className="flex h-11 items-center gap-2 border-t border-border px-4 text-2xs text-muted-foreground"
                >
                  <span className="grid size-7 place-items-center rounded-sm border border-dashed border-border">
                    <Plus size={14} />
                  </span>
                  {tracking
                    ? '等待选人'
                    : index === members.length
                      ? '在左侧选择英雄上场'
                      : '空位 ' + (index + 1)}
                </div>
              )
            const locked = draft.locked.includes(h.id)
            const row = form?.byHero[h.id]
            const active = h === focus
            return (
              <div
                key={h.id}
                className={
                  'flex h-11 items-center gap-3 border-t border-border px-4 ' +
                  (active ? 'bg-primary/10' : 'even:bg-[var(--desk-stripe)]')
                }
              >
                <Button
                  variant="ghost"
                  className="min-w-0 flex-1 justify-start gap-2 p-0 text-foreground hover:bg-muted"
                  onClick={() => (tracking ? onSelectHero(h.id) : setSelected(h.id))}
                  title={tracking ? '查看英雄攻略' : '查看推荐召唤师技能'}
                >
                  <Portrait hero={h} />
                  <b className="truncate">{h.name}</b>
                  {tracking && h.id === gameState.myHeroId && (
                    <span className="text-primary">我</span>
                  )}
                </Button>
                <span className="w-24 text-2xs text-muted-foreground">
                  {roleNames[h.roles[0]]} · {damageLabels[h.damageType]}
                </span>
                <span className="w-28 text-right">
                  <b className="mr-2 text-primary">{h.tier}</b>
                  {h.games ? (h.smoothedWinRate * 100).toFixed(1) + '%' : '—'}
                </span>
                {observe && (
                  <span className="w-54 text-right text-2xs">
                    {row ? recentResults(row) : form ? '暂无可见战绩' : '读取中…'}
                  </span>
                )}
                {!tracking && (
                  <div className="flex w-20 justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="rounded-sm hover:bg-muted aria-pressed:text-primary"
                      aria-pressed={locked}
                      aria-label={(locked ? '解锁 ' : '锁定 ') + h.name}
                      title={locked ? '解除锁定' : '优化时保留这位英雄'}
                      onClick={() =>
                        update({
                          ...draft,
                          locked: locked
                            ? draft.locked.filter((id) => id !== h.id)
                            : [...draft.locked, h.id]
                        })
                      }
                    >
                      {locked ? <LockKeyhole /> : <LockKeyholeOpen />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="rounded-sm hover:bg-muted"
                      aria-label={'移除 ' + h.name}
                      onClick={() =>
                        update({
                          ...draft,
                          team: draft.team.filter((id) => id !== h.id),
                          locked: draft.locked.filter((id) => id !== h.id)
                        })
                      }
                    >
                      <X />
                    </Button>
                  </div>
                )}
              </div>
            )
          })}
          {focus && <SpellAdvice hero={focus} key={focus.id} onSelectHero={onSelectHero} />}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-4 py-2.5 text-2xs">
            <b className="mr-1">替补席</b>
            {bench.map((h) => (
              <Button
                key={h.id}
                variant="ghost"
                size="xs"
                aria-label={(tracking ? '查看攻略 ' : '移出替补 ') + h.name}
                className="rounded-sm bg-muted text-foreground hover:bg-primary/10"
                onClick={() =>
                  tracking
                    ? onSelectHero(h.id)
                    : update({ ...draft, bench: draft.bench.filter((id) => id !== h.id) })
                }
              >
                {h.name} <span className="text-primary">{h.tier}</span>
                {!tracking && <X />}
              </Button>
            ))}
            {!bench.length && (
              <span className="text-muted-foreground">
                {tracking ? '暂无可用替补' : '默认从全部英雄中推荐。添加替补后，只从替补席中选。'}
              </span>
            )}
          </div>
          <LineupSummary
            advice={advice}
            fullRoster={fullRoster}
            myHeroId={tracking ? gameState.myHeroId : null}
            onApply={
              tracking
                ? undefined
                : () => {
                    if (plan) update(applyPlan(draft, plan))
                  }
            }
          />
        </main>
      </div>
    </div>
  )
}
