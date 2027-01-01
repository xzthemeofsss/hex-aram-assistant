import { useEffect, useState } from 'react'
import type { MatchRecord, MatchParticipant, MatchReview } from '@shared/matchRecords'
import { HeroLink, Kda, RecordBuild, type RecordCatalog } from './RecordCells'

function number(value: number | null): string {
  return value === null ? '—' : value.toLocaleString('zh-CN')
}

function summarizeTeam(player: MatchParticipant, teammates: MatchParticipant[]) {
  const team = [player, ...teammates]
  const kills = team.reduce((sum, p) => sum + p.kills, 0)
  const damage = team.reduce((sum, p) => sum + (p.damage ?? 0), 0)
  const share = (part: number, total: number) =>
    team.length === 5 && total > 0 && part <= total ? `${((part / total) * 100).toFixed(1)}%` : '—'
  return {
    participation: share(player.kills + player.assists, kills),
    damageShare:
      player.damage !== null && team.every((p) => p.damage !== null)
        ? share(player.damage, damage)
        : '—'
  }
}

function Side({
  players,
  own,
  catalog,
  maxDamage
}: {
  players: MatchParticipant[]
  own: boolean
  catalog: RecordCatalog
  maxDamage: number
}) {
  if (!players.length) return null
  const won = players[0].win
  return (
    <section>
      <div className="record-side">
        <strong>{own ? '我方' : '敌方'}</strong>
        <b data-win={won}>{won ? '胜利' : '失败'}</b>
        <span>
          {players.length === 5
            ? `${players.reduce((sum, p) => sum + p.kills, 0)} 次击杀`
            : '部分数据缺失'}
        </span>
      </div>
      <table aria-label={own ? '我方数据' : '敌方数据'}>
        <thead>
          <tr>
            <th>英雄</th>
            <th>等级</th>
            <th>击杀 / 阵亡 / 助攻</th>
            <th>英雄伤害</th>
            <th>承受伤害</th>
            <th>金币</th>
            <th>海克斯</th>
            <th>装备</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p, i) => (
            <tr key={i} data-self={own && i === 0}>
              <td>
                <HeroLink id={p.heroId} catalog={catalog} self={own && i === 0} />
              </td>
              <td>{p.level ?? '—'}</td>
              <td>
                <Kda player={p} compact />
              </td>
              <td>
                {number(p.damage)}
                {p.damage !== null && (
                  <div className="record-meter">
                    <span style={{ width: `${(p.damage / maxDamage) * 100}%` }} />
                  </div>
                )}
              </td>
              <td>{number(p.damageTaken)}</td>
              <td>{number(p.gold)}</td>
              <td>
                <RecordBuild ids={p.augmentIds} lookup={catalog.augments} />
              </td>
              <td>
                <RecordBuild ids={p.itemIds} lookup={catalog.items} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function RecordReview({
  catalog,
  record,
  index
}: {
  catalog: RecordCatalog
  record: MatchRecord
  index: number
}) {
  const [review, setReview] = useState<MatchReview | null>()
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const result = await window.hexbuddy.getMatchReview(index)
        if (active) setReview(result)
      } catch {
        if (active) setReview(null)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [index])
  const player = review?.player ?? record
  const { participation, damageShare } = summarizeTeam(player, review?.teammates ?? [])
  const maxDamage = review
    ? Math.max(1, ...[player, ...review.teammates, ...review.opponents].map((p) => p.damage ?? 0))
    : 1
  return (
    <div className="record-review">
      <div className="record-stats">
        <strong>本局复盘</strong>
        <span>
          英雄伤害 <b>{number(player.damage ?? record.damage)}</b>
        </span>
        <span>
          承受伤害 <b>{number(player.damageTaken ?? record.damageTaken)}</b>
        </span>
        <span>
          金币 <b>{number(player.gold ?? record.gold)}</b>
        </span>
        <span>
          参团率 <b>{participation}</b>
        </span>
        <span>
          伤害占比 <b>{damageShare}</b>
        </span>
      </div>
      <div className="record-own">
        <b>强化选择</b>
        <RecordBuild
          named
          lookup={catalog.augments}
          ids={player.augmentIds.length ? player.augmentIds : record.augmentIds}
        />
      </div>
      <div className="record-own">
        <b>最终装备</b>
        <RecordBuild
          named
          lookup={catalog.items}
          ids={player.itemIds.length ? player.itemIds : record.itemIds}
        />
      </div>
      {review && review.teammates.length + review.opponents.length > 0 ? (
        <>
          <Side
            players={[player, ...review.teammates]}
            own
            catalog={catalog}
            maxDamage={maxDamage}
          />
          <Side players={review.opponents} own={false} catalog={catalog} maxDamage={maxDamage} />
        </>
      ) : (
        <p role="status" className="pt-3 text-muted-foreground">
          {review === undefined
            ? '正在读取双方数据…'
            : '客户端暂未提供双方明细，当前仅显示个人数据。'}
        </p>
      )}
    </div>
  )
}
