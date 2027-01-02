import { catalogImage } from '@/lib/catalogImage'
import { CatalogIcon } from '@/components/CatalogIcon'
import { useState } from 'react'
import type { GameLiveState, HeroMeta, ItemMeta } from '@shared/types'
import { modeRestriction } from '@shared/gameMode'
import { adviseLineup } from '@shared/teamAdvisor'
import { TeamAdvisor } from '../team/TeamAdvisor'
import { ItemLine } from './Recommendation'
import { pct, useLiveAnalysis } from './analysis'

interface MatchProps {
  gameState: GameLiveState
  heroes: Record<string, HeroMeta>
  items: Record<string, ItemMeta>
  onSelectHero: (id: string) => void
}

function TeamSide({
  heroes,
  items,
  gameState: gs,
  onSelectHero,
  enemy
}: MatchProps & { enemy: boolean }) {
  const players = enemy ? gs.enemyPlayers : (gs.allyPlayers ?? [])
  const team = Array.from(
    new Set(
      [
        ...(enemy ? gs.enemyHeroIds : [gs.myHeroId, ...gs.allyHeroIds]),
        ...players.map((p) => p.heroId)
      ].filter((id): id is string => !!id && !!heroes[id])
    )
  ).slice(0, 5)
  const info = adviseLineup(heroes, { team, bench: [] })
  return (
    <section className="desk-sheet desk-side">
      <div className="desk-line">
        <h2>{enemy ? '敌方' : '我方'}阵容</h2>
        <strong title="阵容评分来自英雄梯队与定位覆盖，不代表胜率">
          阵容评分 {info.score ?? '—'} / 100
        </strong>
      </div>
      {team.map((id) => {
        const player = players.find((p) => p.heroId === id)
        return (
          <button key={id} onClick={() => onSelectHero(id)}>
            <CatalogIcon src={catalogImage(heroes[id])} name={heroes[id].name} />
            <span>
              <b>
                {heroes[id].name}
                {gs.myHeroId === id ? ' · 我' : ''}
              </b>
              <small>
                {player
                  ? 'Lv. ' +
                    (player.level ?? '—') +
                    '　' +
                    player.kills +
                    ' / ' +
                    player.deaths +
                    ' / ' +
                    player.assists
                  : '等待战绩'}
              </small>
            </span>
            <ItemLine ids={player?.itemIds ?? []} items={items} />
          </button>
        )
      })}
      <p>
        {team.length < 5
          ? '等待阵容补全'
          : info.gaps.length
            ? '阵容缺口 · ' + info.gaps.join('、')
            : '阵容定位齐全'}
      </p>
    </section>
  )
}

export function MatchDesk(props: MatchProps) {
  const gs = props.gameState
  const live =
    gs.connectionMode === 'live-in-game' ||
    (gs.connectionMode === 'simulator' && gs.simulatorScene !== 'champ-select')
  const [edit, setEdit] = useState(false)
  const advice = useLiveAnalysis(gs, live && !edit)
  const blocked = modeRestriction(gs)
  if (!live || edit || blocked)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {live && !blocked && (
          <button className="desk-action self-center my-2" onClick={() => setEdit(false)}>
            返回本局
          </button>
        )}
        <TeamAdvisor {...props} />
      </div>
    )
  const radar = advice?.threatRadar
  return (
    <main className="desk-pad desk-live">
      <div className="desk-line">
        <h2>对局概览</h2>
        <span>
          等级 {gs.currentLevel}　金币 {gs.currentGold}
        </span>
        <button className="desk-action" onClick={() => setEdit(true)}>
          阵容试搭
        </button>
      </div>
      <div className="desk-teams">
        <TeamSide {...props} enemy={false} />
        <TeamSide {...props} enemy />
      </div>
      <section className="desk-sheet">
        <div className="desk-line">
          <h2>{gs.isDead ? '阵亡提示' : '对局分析'}</h2>
          {radar && (
            <span>
              敌方伤害预估　物理 {pct(radar.enemyAdRatio)}　魔法 {pct(radar.enemyApRatio)}
            </span>
          )}
        </div>
        {gs.isDead && gs.lastKillerHeroId && (
          <p>
            最近击杀你的英雄 · {props.heroes[gs.lastKillerHeroId]?.name ?? '未知'}
            {gs.repeatedKiller ? ' · 连续击杀' : ''}
          </p>
        )}
        {advice ? (
          <>
            <p>{radar?.killerWarning || advice.enemyPurchaseNote || advice.headline}</p>
            {radar?.allyDamageWarning && <p>{radar.allyDamageWarning}</p>}
            {advice.counterItemIds.slice(0, 4).map(({ itemId, reason }) => (
              <div key={itemId} className="desk-counter">
                <ItemLine ids={[itemId]} items={props.items} />
                <b>{props.items[itemId]?.name}</b>
                {reason}
              </div>
            ))}
          </>
        ) : (
          <p>{advice === null ? '暂时无法读取对局建议' : '正在分析双方阵容…'}</p>
        )}
      </section>
    </main>
  )
}
