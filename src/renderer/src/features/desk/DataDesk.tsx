import { byHeroWinRate } from '@/heroOrder'
import { SourceDrawer, HeroSources } from './SourcePanel'
import { CatalogIcon } from '@/components/CatalogIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3,
  ChevronRight,
  Database,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  X
} from 'lucide-react'
import type {
  AugmentMeta,
  AugmentReverseDetail,
  DatasetMetadata,
  HeroMeta,
  UserPreferences
} from '@shared/types'
import type { DeskRanking } from '@shared/desk'
import { formatDataTimestamp } from '@shared/dataPresentation'
import { matchesSearchQuery } from '@shared/pinyin'
import { combatRates, combatScore } from '../hud/combat/combatScore'
import { count, diff, pct, quality, tier, useAssessment } from './analysis'

const chinaTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

function snapshotTime(value: string) {
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? chinaTime.format(ms).replaceAll('/', '-') : '暂无时间记录'
}

interface CatalogProps {
  prefs?: UserPreferences
  onPatchPref?: (patch: Partial<UserPreferences>) => Promise<boolean>
  heroes: Record<string, HeroMeta>
  augments: Record<string, AugmentMeta>
  meta: DatasetMetadata
  favorites: string[]
  onHero: (id: string) => void
  onAugment: (id: string) => void
  onSync: () => void
  syncing: boolean
}

type CompareKey = 'winRate' | 'games' | 'share' | 'delta'
type Row = DeskRanking & { source: HeroMeta | AugmentMeta; level: string; rank: number }
function Drawer({
  row,
  heroes,
  augments,
  onHero,
  onAugment,
  meta,
  close
}: CatalogProps & { row: Row; close: () => void }) {
  const isHero = 'avatarUrl' in row.source
  const { result, error } = useAssessment(isHero ? row.id : '', augments)
  const [reverse, setReverse] = useState<AugmentReverseDetail | null | undefined>()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const modal = dialog.current
    modal?.showModal()
    return () => modal?.close()
  }, [])
  useEffect(() => {
    let active = true
    if (!isHero)
      window.hexbuddy
        .getAugmentReverse(row.id)
        .then((res) => {
          if (active) setReverse(res)
        })
        .catch(() => {
          if (active) setReverse(null)
        })
    return () => {
      active = false
    }
  }, [row.id, isHero, augments])
  const best = isHero
    ? result?.candidates.slice(0, 5).map((ev) => ({
        target: augments[ev.augmentId],
        score: combatScore(ev),
        games: ev.statistics?.games ?? 0,
        ...combatRates(ev)
      }))
    : reverse?.bestHeroes.slice(0, 5).map((hero) => ({
        target: heroes[hero.heroId],
        score: null,
        games: hero.games,
        winRate: pct(hero.smoothedWinRate),
        delta: diff(hero.deltaWinRate)
      }))
  return (
    <dialog
      className="desk-drawer"
      ref={dialog}
      aria-label={row.source.name + '数据详情'}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div>
        <header>
          <h2>{'title' in row.source ? row.source.title : row.source.name}</h2>
          <button type="button" aria-label="关闭详情" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <dl>
          {[
            [isHero ? '当前档位' : '强化品质', row.level],
            ['当前胜率', pct(row.winRate)],
            [isHero ? '较 50% 基准' : '较搭配英雄基准', diff(row.delta) + ' 个百分点'],
            [meta.cnSnapshot ? '加权样本' : '有效样本', count(row.games)]
          ].map(([title, v]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <section>
          <div className="desk-line">
            <b>{isHero ? '推荐海克斯' : '适配英雄'}</b>
            <small>TOP 5</small>
          </div>
          <p>
            {isHero
              ? '按首轮评分排序，显示校准胜率及相对英雄的差值。'
              : '按搭配表现排序，显示平滑胜率。'}
          </p>
          {best?.map(
            ({ target, score, games, winRate, delta }, idx) =>
              target && (
                <button
                  key={target.id}
                  className="desk-pair"
                  onClick={() => {
                    close()
                    if (isHero) onAugment(target.id)
                    else onHero(target.id)
                  }}
                >
                  <span>{idx + 1}</span>
                  <CatalogIcon
                    src={'iconUrl' in target ? target.iconUrl : target.avatarUrl}
                    name={target.name}
                  />
                  <div>
                    <div className="desk-line">
                      <b>{target.name}</b>
                      <strong>
                        {score?.toFixed(1) ?? ('tier' in target ? tier[target.tier] : '—')}
                      </strong>
                    </div>
                    <small>
                      {'rarity' in target ? quality[target.rarity] : target.title}
                      {games < 3000 ? ' · 样本偏少' : ''}
                    </small>
                    <div className="desk-stats">
                      <span>胜率 {winRate ?? '—'}</span>
                      <span>{delta === undefined ? '—' : delta + ' 个百分点'}</span>
                      <span>样本 {count(games)}</span>
                    </div>
                  </div>
                </button>
              )
          )}
          {!best?.length && (
            <p>{error || reverse === null || best ? '暂无有效搭配数据' : '正在读取搭配…'}</p>
          )}
        </section>
        {isHero && <HeroSources meta={meta} id={row.id} />}
        <details className="desk-notes">
          <summary>统计口径与更新时间</summary>
          <p>
            {isHero
              ? '选取率 ' + pct(row.share) + '，档位来自本地英雄梯度。'
              : '覆盖 ' + row.heroCount + ' 位英雄，按各英雄样本量加权对比基础胜率。'}
            基础包为 {meta.patch}，快照时间为 {formatDataTimestamp(meta.snapshotAt)}。
            {meta.cnSnapshot && (
              <>
                已合并同补丁国服统计，生成于 {formatDataTimestamp(meta.cnSnapshot.generatedAt)}。
                {meta.cnSnapshot.since && (
                  <>
                    自 {formatDataTimestamp(meta.cnSnapshot.since)} 起新增{' '}
                    {count(meta.cnSnapshot.added ?? 0)} 场，已包含在国服总数内。
                  </>
                )}
                {meta.cnSnapshot.boosted && (
                  <>
                    同项国服样本满 30 条才调整权重。区间内新增满 20
                    条时参考增量胜率，额外调整合计不超过 2 个百分点。
                  </>
                )}
              </>
            )}
          </p>
        </details>
        <button
          className="desk-action w-full"
          onClick={() => {
            close()
            if (isHero) onHero(row.id)
            else onAugment(row.id)
          }}
        >
          {isHero ? '查看英雄推荐' : '查看强化详情'}
          <ChevronRight />
        </button>
      </div>
    </dialog>
  )
}

export function DataDesk(props: CatalogProps) {
  const { heroes, augments, favorites, meta, onSync, syncing } = props
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const cn = meta.cnSnapshot
  const [heroesFirst, setHeroes] = useState(true)
  const [fav, setFav] = useState(false)
  const [sort, setSort] = useState<CompareKey>('winRate')
  const [ascending, setAscending] = useState(false)
  const [query, setQuery] = useState('')
  const [stats, setStats] = useState<DeskRanking[] | null>()
  const [focusId, setFocusId] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    setStale(false)
    window.hexbuddy
      .getDeskRanking()
      .then((rows) => {
        if (active) setStats(rows)
      })
      .catch(() => {
        if (active) {
          setStale(true)
          setStats((previous) => previous ?? null)
        }
      })
    return () => {
      active = false
    }
  }, [augments, reload])
  const rows = useMemo(() => {
    const all = heroesFirst
      ? Object.values(heroes).map((h) => ({
          id: h.id,
          source: h,
          games: h.games,
          winRate: h.smoothedWinRate,
          delta: h.smoothedWinRate - 0.5,
          share: h.pickRate,
          heroCount: 1,
          level: tier[h.tier]
        }))
      : (stats ?? [])
          .filter((r) => augments[r.id])
          .map((r) => ({ ...r, source: augments[r.id], level: quality[augments[r.id].rarity] }))
    return all
      .sort((a, b) => {
        if (sort === 'winRate' && !ascending && 'avatarUrl' in a.source && 'avatarUrl' in b.source)
          return byHeroWinRate(a.source, b.source)
        return (ascending ? 1 : -1) * (a[sort] - b[sort]) || b.games - a.games
      })
      .map((r, i) => ({ ...r, rank: i + 1 }))
      .filter(
        ({ source: s }) =>
          (!heroesFirst || !fav || favorites.includes(s.id)) &&
          matchesSearchQuery(query, {
            ...s,
            extraKeywords: 'title' in s ? s.title + ' ' + s.alias : s.desc
          })
      )
  }, [heroes, augments, stats, heroesFirst, fav, favorites, query, sort, ascending])
  const focus = focusId ? rows.find((row) => row.id === focusId) : undefined
  useEffect(() => {
    if (focusId && !focus) setFocusId(null)
  }, [focus, focusId])
  const options: [CompareKey, string][] = [
    ['winRate', '胜率'],
    ['delta', heroesFirst ? '较基准' : '增益'],
    ['share', heroesFirst ? '选取率' : '样本占比'],
    ['games', cn ? '加权样本' : '场次']
  ]
  const name = heroesFirst ? '英雄' : '海克斯'
  return (
    <main className="desk-pad desk-data">
      <section className="desk-sheet">
        <div className="desk-data-toolbar">
          <button
            className="desk-patch"
            type="button"
            aria-label="管理数据源"
            title="管理数据源"
            onClick={() => setSourcesOpen(true)}
          >
            <Database size={20} />
            <div>
              <b>Patch {meta.patch}</b>
              <small>
                {meta.modeLabel} · {meta.activeBand === 'high' ? '高分段' : '全部分段'}
              </small>
            </div>
          </button>
          <div className="desk-switch">
            {['英雄强度', '海克斯价值'].map((t, i) => (
              <button
                type="button"
                key={t}
                aria-pressed={heroesFirst === (i === 0)}
                onClick={() => {
                  setHeroes(!i)
                  setQuery('')
                  setSort('winRate')
                  setAscending(false)
                }}
              >
                {!i ? <BarChart3 /> : <Sparkles />}
                {t}
              </button>
            ))}
          </div>
          {heroesFirst && (
            <button
              className="desk-icon"
              aria-label="仅看收藏"
              title="仅看收藏"
              aria-pressed={fav}
              onClick={() => setFav(!fav)}
            >
              <Star size={15} fill={fav ? 'currentColor' : 'none'} />
            </button>
          )}
          <label className="desk-search">
            <Search size={15} />
            <input
              type="search"
              autoComplete="off"
              name="catalog-search"
              placeholder={'搜索' + name + '…'}
              aria-label={'搜索' + name}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="desk-sort">
            排序
            <select
              name="catalog-order"
              aria-label="排序"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as CompareKey)
                setAscending(false)
              }}
            >
              {options.map(([id, q]) => (
                <option key={id} value={id}>
                  {q}
                </option>
              ))}
            </select>
          </label>
          <button className="desk-action" onClick={onSync} disabled={syncing}>
            <RefreshCw className={syncing ? 'animate-spin' : ''} />
            {syncing ? '同步中…' : '同步'}
          </button>
        </div>
        <div className="desk-totals" aria-label="已加载的数据，时间为北京时间">
          <span title="AramHex 基础统计 · 北京时间">
            基础包<b>{count(meta.matchesValid)} 场</b>
            <small>
              {snapshotTime(meta.snapshotAt)} · {Object.keys(heroes).length} 英雄 ·{' '}
              {Object.keys(augments).length} 海克斯
            </small>
          </span>
          <span title="HexBuddy 国服众包 · 当前补丁累计 · 北京时间">
            国服补充<b>{cn ? count(cn.matches) + ' 场' : '未加载'}</b>
            <small>
              {cn
                ? snapshotTime(cn.generatedAt) + ' · ' + cn.patch
                : '仅显示已合并的同补丁全分段统计'}
            </small>
          </span>
          <span title="按两次国服累计快照的差值计算，已包含在补充统计内">
            新增样本<b>{cn?.added ? '+' + count(cn.added) + ' 场' : '—'}</b>
            <small>
              {cn?.since
                ? '自 ' + snapshotTime(cn.since)
                : cn
                  ? '等待下一份可比较的快照'
                  : '暂无可比较的快照'}
            </small>
          </span>
        </div>
        <div className="desk-scroll" key={name + sort + ascending + query + fav}>
          <table>
            <thead>
              <tr>
                <th>排名</th>
                <th>{name}</th>
                {options.map(([id, label]) => (
                  <th
                    key={id}
                    aria-sort={sort === id ? (ascending ? 'ascending' : 'descending') : 'none'}
                  >
                    <button
                      title={
                        id === 'delta'
                          ? heroesFirst
                            ? '与 50% 胜率之差，单位为百分点'
                            : '与搭配英雄加权基础胜率之差，单位为百分点'
                          : undefined
                      }
                      onClick={() => {
                        setSort(id)
                        setAscending(sort === id ? !ascending : false)
                      }}
                    >
                      {label}
                      {sort === id ? (ascending ? ' ↑' : ' ↓') : ''}
                    </button>
                  </th>
                ))}
                <th>{heroesFirst ? '层级' : '品质'}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} onClick={() => setFocusId(row.id)}>
                  <td>{String(row.rank).padStart(2, '0')}</td>
                  <td>
                    <button onClick={() => setFocusId(row.id)}>
                      <CatalogIcon
                        name={row.source.name}
                        src={'avatarUrl' in row.source ? row.source.avatarUrl : row.source.iconUrl}
                      />
                      <strong>{'title' in row.source ? row.source.title : row.source.name}</strong>
                      {'title' in row.source && <span>{row.source.name}</span>}
                    </button>
                  </td>
                  <td>
                    <b>{pct(row.winRate)}</b>
                  </td>
                  <td>
                    <span className="desk-delta" data-positive={row.delta >= 0}>
                      {diff(row.delta)}
                    </span>
                  </td>
                  <td>{pct(row.share)}</td>
                  <td>{count(row.games)}</td>
                  <td>{row.level}</td>
                  <td>
                    <ChevronRight size={14} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <div className="desk-empty">
              {!heroesFirst && !stats ? (
                stats === null ? (
                  <button onClick={() => setReload(reload + 1)}>加载失败，点击重试</button>
                ) : (
                  '正在整理数据…'
                )
              ) : (
                '没有符合条件的' + name
              )}
            </div>
          )}
        </div>
        <div className="desk-table-foot" aria-live="polite">
          <span>
            {stale && !heroesFirst && stats && (
              <button onClick={() => setReload(reload + 1)}>刷新失败，保留上次结果 · 重试</button>
            )}{' '}
            已显示 {rows.length} 条 · {cn?.boosted && '近期加权 · '}
            {heroesFirst
              ? '较基准为胜率与 50% 的差值'
              : '样本占比按强化选择次数计算，增益按英雄样本加权'}
            ，差值单位为百分点
          </span>
          {props.prefs && props.onPatchPref && (
            <button type="button" className="desk-sources" onClick={() => setSourcesOpen(true)}>
              <Database size={13} />
              数据源 {meta.publicSources?.aramkit.weight ? ' · ARAMKit' : ''}
              {meta.publicSources?.mayhem.weight ? ' · MayhemStats' : ''}
              <ChevronRight size={13} />
            </button>
          )}
        </div>
      </section>
      {sourcesOpen && props.prefs && props.onPatchPref && (
        <SourceDrawer
          prefs={props.prefs}
          meta={meta}
          onPatchPref={props.onPatchPref}
          onSync={onSync}
          syncing={syncing}
          onClose={() => setSourcesOpen(false)}
        />
      )}
      {focus && <Drawer {...props} row={focus} close={() => setFocusId(null)} />}
    </main>
  )
}
