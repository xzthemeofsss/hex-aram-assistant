import { catalogImage } from '@/lib/catalogImage'
import { byHeroWinRate } from '@/heroOrder'
import { CatalogIcon } from '@/components/CatalogIcon'
import { isIncompleteOffer } from '@shared/hudProjection'
import { ChevronDown, ChevronRight, Plus, RotateCcw, Search, Star, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { AugmentMeta, GameLiveState, HeroDetailGuide, HeroMeta, ItemMeta } from '@shared/types'
import { matchesSearchQuery } from '@shared/pinyin'
import { modeRestriction } from '@shared/gameMode'
import { CombatScoreCard, CombatPickedAugments } from '../hud/combat/CombatScoreCard'
import { combatChoice, combatRates } from '../hud/combat/combatScore'
import { hasActiveAugmentOffer } from '../hud/hudPresentation'
import { count, pct, quality, tier, useAssessment, useLiveAnalysis } from './analysis'

interface Props {
  heroes: Record<string, HeroMeta>
  items: Record<string, ItemMeta>
  augments: Record<string, AugmentMeta>
  guide: HeroDetailGuide
  gameState: GameLiveState
  isFavorite: boolean
  onFavorite: () => void
  onHero: (id: string) => void
  onAugment: (id: string) => void
  onQuick: () => void
  onMatch: () => void
  threshold: number
}

const itemLabels: Record<string, string> = {
  灭世者的死亡之帽: '大帽',
  兰德里的折磨: '面具',
  法师之靴: '法穿',
  中娅沙漏: '金身',
  虚空之杖: '虚空',
  无尽之刃: '无尽',
  狂战士胫甲: '攻速'
}
function itemLabel(name: string) {
  return itemLabels[name] ?? name.slice(0, 2)
}

export function ItemLine({ ids, items }: { ids: string[]; items: Record<string, ItemMeta> }) {
  return (
    <div className="desk-items">
      {ids
        .filter((id) => items[id])
        .map((id, i) => (
          <span
            key={id + '-' + i}
            title={items[id].name + ' · ' + items[id].totalGold + ' 金币\n' + items[id].brief}
          >
            {i > 0 && <ChevronRight />}
            <CatalogIcon
              src={catalogImage(items[id])}
              name={items[id].name}
              decorative={false}
              fallback={itemLabel(items[id].name)}
            />
          </span>
        ))}
    </div>
  )
}

type PickMode = 'hero' | 'picked' | 'offered'
function Picker({
  mode,
  heroes,
  augments,
  forbidden,
  available,
  select,
  close
}: Pick<Props, 'heroes' | 'augments'> & {
  mode: PickMode
  forbidden: string[]
  available: Set<string>
  select: (id: string) => void
  close: () => void
}) {
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])
  const records =
    mode === 'hero'
      ? Object.values(heroes).sort(byHeroWinRate)
      : Object.values(augments).filter((a) => available.has(a.id) && (!group || a.rarity === group))
  const filtered = records.filter(
    (r) =>
      !forbidden.includes(r.id) &&
      matchesSearchQuery(q, {
        ...r,
        extraKeywords: 'title' in r ? r.title + ' ' + r.alias : r.desc
      })
  )
  const title = mode === 'hero' ? '选择英雄' : mode === 'picked' ? '添加已选海克斯' : '添加本轮候选'
  return (
    <dialog
      ref={dialog}
      className="desk-picker"
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.currentTarget === e.target) close()
      }}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button aria-label="关闭选择" onClick={close}>
            <X size={17} />
          </button>
        </header>
        <div className="desk-line">
          <label className="desk-search">
            <Search size={15} />
            <input
              type="search"
              aria-label={title + '搜索'}
              autoFocus
              name="hero-or-augment"
              autoComplete="off"
              placeholder="输入名称或拼音…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && filtered.length === 1)
                  select(filtered[0].id)
              }}
            />
          </label>
          {mode !== 'hero' && (
            <select
              name="quality"
              aria-label="筛选品质"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            >
              <option value="">全部品质</option>
              {Object.entries(quality).map(([id, v]) => (
                <option value={id} key={id}>
                  {v}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="desk-options" key={q + group}>
          {filtered.map((r) => (
            <button key={r.id} onClick={() => select(r.id)} title={'desc' in r ? r.desc : r.title}>
              <CatalogIcon src={catalogImage(r)} name={r.name} />
              <span>
                <b>{r.name}</b>
                <small>
                  {'title' in r ? r.title + ' · ' + pct(r.smoothedWinRate) : quality[r.rarity]}
                </small>
              </span>
            </button>
          ))}
          {!filtered.length && <p>没有匹配项</p>}
        </div>
      </div>
    </dialog>
  )
}

export function Recommendation({
  heroes,
  items,
  augments,
  guide,
  gameState: gs,
  isFavorite,
  onFavorite,
  onHero,
  onAugment,
  onMatch,
  onQuick,
  threshold
}: Props) {
  const [picked, setPicked] = useState<string[]>([])
  const [offered, setOffered] = useState<string[]>([])
  const [target, setTarget] = useState<PickMode>()
  const [details, setDetails] = useState('')
  const [manual, setManual] = useState(false)
  const [rarity, setRarity] = useState('')
  const hero = guide.hero
  const active =
    (gs.connectionMode === 'live-in-game' || gs.connectionMode === 'simulator') &&
    gs.myHeroId === hero.id &&
    !modeRestriction(gs)
  const live = active && !manual
  const liveOffer = live && hasActiveAugmentOffer(gs)
  const liveAdvice = useLiveAnalysis(gs, live)
  const currentPicked = live ? gs.pickedAugmentIds : picked
  const previewPicked = currentPicked.slice(0, 3)
  const chosen = currentPicked.map((id) => augments[id]).filter(Boolean)
  const { result, error } = useAssessment(liveOffer ? '' : hero.id, guide, previewPicked, offered)
  const incomplete =
    isIncompleteOffer(gs) ||
    liveAdvice?.situationalCandidates.length !== gs.candidateAugmentIds.length
  const offer = liveOffer || offered.length > 0
  const finished = live && !liveOffer && gs.pickedAugmentIds.length >= 4
  const ranks = (result?.candidates ?? []).filter(
    (ev) =>
      offer ||
      ((ev.statistics?.games ?? 0) >= threshold &&
        (!rarity || augments[ev.augmentId]?.rarity === rarity))
  )
  const best = ranks.find(
    (ev) => !ev.hasConflict && ev.verdict !== 'TRAP' && (ev.statistics?.games ?? 0) >= 200
  )
  const shown = finished
    ? []
    : liveOffer
      ? (liveAdvice?.situationalCandidates ?? [])
      : offer
        ? ranks
        : ranks.slice(0, 3)
  const path =
    (live && liveAdvice?.dynamicBuildPlan.length
      ? liveAdvice.dynamicBuildPlan.map((s) => s.itemId)
      : result?.itemIds) ??
    guide.coreBuilds[0]?.items ??
    []
  const shoe =
    (live && liveAdvice ? liveAdvice.recommendedShoe?.itemId : result?.shoeId) ??
    hero.topShoes?.[0]?.itemId
  const select = (id: string) => {
    if (target === 'hero') onHero(id)
    if (target === 'picked') setPicked([...picked, id])
    if (target === 'offered') setOffered([...offered, id])
    setDetails('')
    setTarget(undefined)
  }
  const reset = () => {
    setManual(false)
    setPicked([])
    setOffered([])
    setRarity('')
    setDetails('')
  }
  const pickCount = live ? combatChoice(gs) : picked.length + 1
  return (
    <main className="desk-pad desk-guide">
      <section className="desk-sheet desk-hero">
        <div className="desk-line">
          <b>{active ? '本局英雄' : '英雄推荐'}</b>
          <button onClick={() => setTarget('hero')} className="desk-action">
            <Search />
            切换英雄
          </button>
        </div>
        <div className="desk-profile">
          <CatalogIcon src={catalogImage(hero)} name={hero.name} />
          <div>
            <h2>
              {hero.name}
              <button
                onClick={onFavorite}
                aria-pressed={isFavorite}
                aria-label={'收藏' + hero.name}
              >
                <Star size={16} fill={isFavorite ? 'currentColor' : 'none'} />
              </button>
            </h2>
            <p>
              {hero.title} · {tier[hero.tier]}
            </p>
          </div>
          <strong>
            {pct(hero.smoothedWinRate)}
            <small>英雄胜率</small>
          </strong>
        </div>
        <dl>
          <div>
            <dt>推荐加点</dt>
            <dd title={hero.skillOrderSource}>{hero.skillOrder || '暂无数据'}</dd>
          </div>
          <div>
            <dt>召唤师技能</dt>
            <dd>{guide.bestSpells[0]?.label ?? '暂无数据'}</dd>
          </div>
          {guide.bestSpells[0] && (
            <div>
              <dt>技能组合胜率</dt>
              <dd>
                {pct(guide.bestSpells[0].winRate)} · {count(guide.bestSpells[0].games)} 场
              </dd>
            </div>
          )}
        </dl>
        <div className="desk-build">
          <div className="desk-line">
            <b>{live ? '本局出装' : '推荐出装'}</b>
            <small>{live && liveAdvice ? liveAdvice.route.title : result?.route}</small>
          </div>
          <ItemLine ids={path.slice(0, 5)} items={items} />
          <p>
            {path
              .slice(0, 5)
              .map((id) => items[id]?.name)
              .filter(Boolean)
              .join(' · ') || '暂无出装数据'}
          </p>
          {shoe && items[shoe] && (
            <div className="desk-shoe">
              <CatalogIcon
                src={catalogImage(items[shoe])}
                name={items[shoe].name}
                fallback={itemLabel(items[shoe].name)}
              />
              {items[shoe].name}
              <small>推荐鞋子</small>
            </div>
          )}
          {live && liveAdvice?.immediateNextItem && (
            <p>
              下一件 · {items[liveAdvice.immediateNextItem.itemId]?.name}　
              {liveAdvice.immediateNextItem.reason}
            </p>
          )}
        </div>
        <div className="desk-line">
          <button className="desk-action" onClick={onQuick}>
            英雄速览
            <ChevronRight />
          </button>
          <button className="desk-action" onClick={onMatch}>
            {active ? '双方阵容' : '阵容推荐'}
            <ChevronRight />
          </button>
        </div>
        {gs.myHeroId && gs.myHeroId !== hero.id && heroes[gs.myHeroId] && (
          <button className="desk-action mt-3" onClick={() => onHero(gs.myHeroId!)}>
            回到本局 · {heroes[gs.myHeroId].name}
          </button>
        )}
      </section>
      <section className="desk-sheet desk-recs">
        <div className="desk-line desk-recs-title">
          <h2>
            {liveOffer
              ? '本轮强化推荐'
              : offered.length
                ? '候选对比'
                : finished
                  ? '本局已选强化'
                  : '强化符文推荐'}
          </h2>
          <span className="desk-mode" data-live={live}>
            {live ? '跟随对局' : active ? '手动试搭' : '离线试搭'}
          </span>
          {live ? (
            <button
              className="desk-action"
              onClick={() => {
                setManual(true)
                setPicked(previewPicked)
              }}
            >
              手动试搭
            </button>
          ) : (
            <>
              <button
                className="desk-action"
                disabled={picked.length === 3}
                onClick={() => setTarget('picked')}
              >
                <Plus aria-hidden="true" />
                已选 {picked.length}/3
              </button>
              <button
                className="desk-action desk-primary"
                disabled={offered.length === 4}
                onClick={() => setTarget('offered')}
              >
                <Plus aria-hidden="true" />
                候选 {offered.length}/4
              </button>
              <button className="desk-action" aria-label="重置试搭" onClick={reset}>
                <RotateCcw />
                {active ? '跟随对局' : '重置'}
              </button>
            </>
          )}
        </div>
        <div className="desk-line desk-filters">
          <span role="status">
            {liveOffer
              ? '已识别 ' +
                shown.length +
                ' 张' +
                (incomplete && shown.length ? ' · 候选不全，请重新识别' : '')
              : finished
                ? '强化选择已完成'
                : offer
                  ? '按加入顺序对比'
                  : '第 ' + pickCount + ' 次选择 · 按本地评分排序'}
          </span>
          {!offer && !finished && (
            <div className="desk-switch">
              {[['', '全部'], ...Object.entries(quality)].map(([id, label]) => (
                <button aria-pressed={rarity === id} key={id} onClick={() => setRarity(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="desk-scoreboard">
          {chosen.length > 0 && (
            <div className="desk-chosen">
              <CombatPickedAugments picked={chosen} />
              {!live && <button onClick={() => setPicked(picked.slice(0, -1))}>撤回</button>}
            </div>
          )}
          {shown.map((ev) => {
            const meta = augments[ev.augmentId]
            const rates = combatRates(ev)
            if (!meta) return null
            return (
              <div className="desk-score" key={ev.augmentId}>
                <button
                  className="desk-score-choice"
                  aria-label={'查看' + meta.name + '理由'}
                  aria-expanded={details === meta.id}
                  onClick={() => setDetails(details === meta.id ? '' : meta.id)}
                >
                  <CombatScoreCard
                    meta={meta}
                    ev={!offer ? { ...ev, isRecommendedPick: best === ev } : ev}
                    picked={chosen}
                    choice={pickCount}
                    incomplete={liveOffer && incomplete}
                  />
                </button>
                {details === meta.id && (
                  <div className="desk-more">
                    <b>{meta.name}</b>　{meta.desc}
                    {rates && (
                      <div className="desk-rate-breakdown">
                        校准胜率 {rates.winRate} · 英雄 {pct(hero.smoothedWinRate)} · 相差{' '}
                        {rates.delta} 个百分点
                        {rates.observed && <> · 观测胜率 {rates.observed}</>}
                      </div>
                    )}
                    <p>{ev.situationReasons.join(' · ')}</p>
                    <div className="desk-line">
                      <button onClick={() => onAugment(meta.id)}>查看搭配英雄</button>
                      {!live && picked.length < 3 && (
                        <button
                          onClick={() => {
                            setPicked([...picked, meta.id])
                            setOffered([])
                            setDetails('')
                          }}
                        >
                          选这张，继续试搭
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {offered.includes(meta.id) && (
                  <button
                    className="desk-remove"
                    aria-label={'移除' + meta.name}
                    onClick={() => setOffered(offered.filter((id) => id !== meta.id))}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )
          })}
          {!shown.length && (
            <div className="desk-empty">
              {finished
                ? '可在左侧查看本局出装，或切换到手动试搭。'
                : liveOffer
                  ? liveAdvice === undefined
                    ? '正在分析本轮选牌…'
                    : '未能完整识别，请重新识别'
                  : error
                    ? '无法计算当前组合，请重置后重试'
                    : result
                      ? '暂无符合条件的推荐'
                      : '正在计算推荐…'}
            </div>
          )}
          {liveOffer && liveAdvice?.rerollAdvice && !incomplete && (
            <p>{liveAdvice.rerollAdvice.poolRankSummary || liveAdvice.rerollAdvice.summary}</p>
          )}
        </div>
        <div className="desk-foot">
          <span>点击卡片查看评分理由和原始胜率</span>
          <button onClick={onQuick}>
            查看全部海克斯
            <ChevronDown size={14} />
          </button>
        </div>
      </section>
      {target && (
        <Picker
          mode={target}
          heroes={heroes}
          augments={augments}
          available={new Set(guide.augments.map((a) => a.augmentId))}
          forbidden={target === 'hero' ? [] : [...picked, ...offered]}
          select={select}
          close={() => setTarget(undefined)}
        />
      )}
    </main>
  )
}
