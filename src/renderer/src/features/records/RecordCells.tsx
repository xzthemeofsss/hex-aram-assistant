import { catalogImage } from '@/lib/catalogImage'
import { CatalogIcon } from '@/components/CatalogIcon'
import type { AugmentMeta, HeroMeta, ItemMeta } from '@shared/types'
import type { MatchParticipant } from '@shared/matchRecords'
import { matchKda } from '@shared/matchRecords'

export interface RecordCatalog {
  heroes: Record<string, HeroMeta>
  items: Record<string, ItemMeta>
  augments: Record<string, AugmentMeta>
  onSelectHero: (id: string) => void
}

export function HeroLink({
  id,
  catalog,
  self
}: {
  id: string
  catalog: RecordCatalog
  self?: boolean
}) {
  const hero = catalog.heroes[id]
  const name = hero?.name || `英雄 ${id}`
  return (
    <button
      className="record-hero"
      type="button"
      title={hero ? `查看${hero.title} · ${name}的推荐` : undefined}
      disabled={!hero}
      onClick={(event) => {
        event.stopPropagation()
        catalog.onSelectHero(id)
      }}
    >
      <CatalogIcon src={catalogImage(hero)} name={name} />
      <span>{name}</span>
      {self && <small>我</small>}
    </button>
  )
}

export function RecordBuild({
  ids,
  lookup,
  named
}: {
  ids: string[]
  lookup: Record<string, ItemMeta | AugmentMeta>
  named?: boolean
}) {
  if (!ids.length)
    return <span className="text-muted-foreground">{named ? '客户端未提供' : '—'}</span>
  return (
    <div className={named ? 'record-build record-names' : 'record-build'}>
      {ids.map((id, slot) => {
        const meta = lookup[id]
        const name = meta?.name || `#${id}`
        const desc = meta && ('desc' in meta ? meta.desc : meta.brief)
        return (
          <span
            key={`${id}-${slot}`}
            aria-label={named ? undefined : name}
            title={desc ? `${name}\n${desc}` : name}
            data-rarity={meta && 'rarity' in meta ? meta.rarity : undefined}
          >
            <CatalogIcon name={name} src={catalogImage(meta)} />
            {named && name}
          </span>
        )
      })}
    </div>
  )
}

export function Kda({ player, compact }: { player: MatchParticipant; compact?: boolean }) {
  return (
    <div title="击杀 / 阵亡 / 助攻">
      <strong>
        {player.kills} / {player.deaths} / {player.assists}
      </strong>
      {!compact && (
        <small className="block text-muted-foreground">{matchKda(player).toFixed(2)} KDA</small>
      )}
    </div>
  )
}
