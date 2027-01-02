import { catalogImage, catalogThumbnail } from '../../../lib/catalogImage'
import { useState } from 'react'
import { isOfferTrap, type PickDiscrepancyHint } from '@shared/hudPickExplanation'
import type {
  AugmentMeta,
  AugmentRarity,
  HudDensityMode,
  OverlayOpacityMode,
  SituationalAugmentEval
} from '@shared/types'
import { combatRates, combatScore, combatStatistics } from './combatScore'
import './combatScore.css'

const RARITY: Record<AugmentRarity, string> = { prismatic: '棱彩', gold: '黄金', silver: '白银' }

interface CombatScoreCardProps {
  meta: AugmentMeta
  ev: SituationalAugmentEval
  choice?: number
  picked?: readonly AugmentMeta[]
  recommended?: boolean
  variant?: 'desktop' | 'hud' | 'score'
  densityMode?: HudDensityMode
  opacityMode?: OverlayOpacityMode
  pickHint?: PickDiscrepancyHint | null
  incomplete?: boolean
}

function CombatIcon({ meta, compact }: { meta: AugmentMeta; compact: boolean }) {
  const [failedIcon, setFailedIcon] = useState('')
  const src = compact ? catalogThumbnail(meta) : catalogImage(meta)
  return (
    <span className="combat-icon" data-rarity={meta.rarity} aria-hidden="true">
      {src && failedIcon !== src ? (
        <img
          data-augment={compact ? meta.rarity : undefined}
          width={40}
          height={40}
          src={src}
          alt=""
          onError={() => setFailedIcon(src)}
        />
      ) : (
        meta.name.slice(0, 2)
      )}
    </span>
  )
}

export function CombatPickedAugments({
  picked,
  compact = false
}: {
  picked: readonly AugmentMeta[]
  compact?: boolean
}) {
  if (!picked.length) return null
  return (
    <div className="combat-picked" data-hud-role="combat-picked">
      <span>已选</span>
      {picked.map((meta) => (
        <span key={meta.id} data-rarity={meta.rarity}>
          <CombatIcon meta={meta} compact={compact} />
          {meta.name}
        </span>
      ))}
    </div>
  )
}

function CombatReason({ ev, picked, pickHint, incomplete, variant }: CombatScoreCardProps) {
  if (ev.excluded || isOfferTrap(ev)) {
    const warning = (ev.primaryTag || ev.verdictLabel).replace(/^(?:避坑|已排除)[·\s]*/, '')
    return warning && <span className="combat-risk">{warning}</span>
  }
  if (!combatStatistics(ev)) return <>暂无有效单卡统计，仅供机制参考</>
  const partner = picked?.find((meta) => meta.name === ev.comboPartnerName)
  if (ev.comboName && partner) {
    const points = ev.adjustmentBuckets?.combo ?? 0
    const bonus = Number.isFinite(points) ? Number(points.toFixed(1)) : 0
    return (
      <>
        <span className={bonus > 0 ? 'combat-positive' : bonus < 0 ? 'combat-risk' : undefined}>
          {bonus > 0 ? '联动' : bonus < 0 ? '组合减分' : '组合参考'}
        </span>{' '}
        已选“{partner.name}”{(variant !== 'hud' || !bonus) && ` · ${ev.comboName}`}
        {bonus !== 0 && (
          <b title="组合规则分，最终调整会受本局加分上限约束">
            {' '}
            {bonus > 0 ? '+' : ''}
            {bonus.toFixed(1)} 分
          </b>
        )}
      </>
    )
  }
  if (ev.referenceOnly) return <>样本偏少，仅供参考</>
  if (pickHint)
    return (
      <>
        {pickHint.label} · {ev.primaryTag}
      </>
    )
  if (ev.comboName) return <>按当前英雄单卡表现与本轮局势评分</>
  if (ev.rerollAction === 'reroll' && !incomplete && ev.rerollReason) return <>{ev.rerollReason}</>
  return <>{(!incomplete && ev.actionDirective) || ev.primaryTag || ev.verdictLabel}</>
}

export function CombatScoreCard(props: CombatScoreCardProps) {
  const {
    meta,
    ev,
    choice,
    recommended = ev.isRecommendedPick,
    variant = 'desktop',
    densityMode = 'compact',
    opacityMode = 'solid',
    incomplete
  } = props
  const hud = variant === 'hud'
  const stats = combatStatistics(ev)
  const score = combatScore(ev)
  const rates = combatRates(ev)
  const rank = stats && ev.rarityRank
  const validRank =
    rank &&
    Number.isInteger(rank.rank) &&
    Number.isInteger(rank.total) &&
    rank.rank >= 1 &&
    rank.rank <= rank.total
  const trap = isOfferTrap(ev)
  const best =
    recommended &&
    ev.isRecommendedPick &&
    !incomplete &&
    !trap &&
    !ev.referenceOnly &&
    score !== null
  const lowSample = stats && (stats.lowSample || ev.lowSampleRelative || ev.referenceOnly)
  const rarity = RARITY[meta.rarity]
  const samples = (
    <span className="combat-samples">
      {stats
        ? `${hud && stats.games >= 10000 ? (stats.games / 10000).toFixed(1) + '万' : stats.games.toLocaleString('zh-CN')} 场`
        : '暂无样本'}
      {rates && (
        <span title="校准胜率与英雄胜率之差，单位为百分点">较英雄 {rates.delta} 个百分点</span>
      )}
    </span>
  )
  return (
    <div
      className="combat-card"
      data-rarity={meta.rarity}
      data-variant={variant}
      data-opacity={opacityMode}
      data-recommended={best ? 'true' : undefined}
    >
      {variant === 'desktop' && (
        <div className="combat-identity">
          <CombatIcon meta={meta} compact />
          <div>
            <b>{meta.name}</b>
            <div className="combat-kind">
              <span>{rarity}</span>
              {choice && `第 ${choice} 次选择`}
            </div>
            {samples}
          </div>
        </div>
      )}
      <div className="combat-frame">
        {variant !== 'desktop' && (
          <div className="combat-subhead">
            {hud && <b>{meta.name}</b>}
            {choice && <span>第 {choice} 次选择</span>}
            {samples}
          </div>
        )}
        <div className="combat-metrics">
          <span
            className="combat-points"
            title="本地评分 0 到 100 分，按本轮、英雄、已选海克斯和阵容综合排序"
          >
            评分 <strong>{score === null ? '—' : score.toFixed(1)}</strong>
          </span>
          <span title="按本英雄同品阶单卡平滑胜率排名">
            {rarity}排名{' '}
            {validRank ? (
              <>
                <b>{rank.rank}</b> / {rank.total}
              </>
            ) : (
              '—'
            )}
          </span>
          <span title="本英雄单卡校准胜率">
            {hud ? '胜率' : '校准胜率'} <b>{rates?.winRate ?? '—'}</b>
          </span>
        </div>
        <div className="combat-reason">
          {best && <span className="combat-best">首选</span>}
          {ev.excluded && <span className="combat-risk">已排除</span>}
          {trap && <span className="combat-risk">避坑</span>}
          {lowSample && <span className="combat-caution">低样本</span>}
          {!incomplete && ev.rerollAction === 'reroll' && (
            <span className="combat-caution">建议重随</span>
          )}
          <CombatReason {...props} />
        </div>
        {densityMode === 'detailed' &&
          ev.situationReasons[0] &&
          ev.situationReasons[0] !== ev.actionDirective && (
            <div className="combat-detail">{ev.situationReasons[0]}</div>
          )}
      </div>
    </div>
  )
}
