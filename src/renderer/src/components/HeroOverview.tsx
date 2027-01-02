import { catalogImage } from '@/lib/catalogImage'
import { useMemo, useState } from 'react'
import { ChevronRight, Gem, Search, Star } from 'lucide-react'
import { resolveHeroGuideShoe } from '@shared/heroGuideUtils'
import { matchesSearchQuery } from '@shared/pinyin'
import type { HeroAugmentStat, ItemMeta } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { HeroGuideProps } from './HeroGuide'
import { RARITY_LABEL } from './heroGuideStyles'

const RARITIES = [
  ['prismatic', 'text-violet-300'],
  ['gold', 'text-secondary-foreground'],
  ['silver', 'text-slate-300']
] as const
const PREVIEW_COUNT = 5

function rate(value: number) {
  return `${(value * 100).toFixed(1)}%`
}

function Equipment({ item }: { item: ItemMeta }) {
  return (
    <span
      className="flex min-w-0 items-center gap-2"
      title={item.name + ' · ' + (item.brief || item.totalGold + ' 金币')}
    >
      <img src={catalogImage(item)} alt="" className="size-8 shrink-0 rounded-md" />
      <span className="truncate text-xs">{item.name}</span>
    </span>
  )
}

export function HeroOverview({
  guide,
  augments,
  items,
  isFavorite,
  minSampleThreshold = 0,
  onToggleFavorite,
  onOpenInAugmentDex
}: HeroGuideProps) {
  const { hero } = guide
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [focused, setFocused] = useState<HeroAugmentStat | null>(null)
  const shoe = resolveHeroGuideShoe(guide, items)
  const build = (guide.coreBuilds[0]?.items ?? []).map((id) => items[id]).filter(Boolean)
  const groups = useMemo(() => {
    const ranked = guide.augments
      .filter((stat) => {
        const meta = augments[stat.augmentId]
        return (
          meta &&
          stat.games >= minSampleThreshold &&
          matchesSearchQuery(query, {
            name: meta.name,
            pinyinFull: meta.pinyinFull,
            pinyinInitials: meta.pinyinInitials,
            extraKeywords: meta.desc
          })
        )
      })
      .sort((a, b) => b.smoothedWinRate - a.smoothedWinRate)
    return RARITIES.map(([rarity, color]) => ({
      rarity,
      color,
      list: ranked.filter((stat) => augments[stat.augmentId].rarity === rarity)
    }))
  }, [guide.augments, augments, query, minSampleThreshold])
  const searching = Boolean(query.trim())
  const showAll = expanded || searching
  const detail = focused && augments[focused.augmentId]

  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <section
        className="shrink-0 space-y-5 border-b border-white/8 bg-card px-6 py-5"
        aria-label="英雄与出装"
      >
        <div className="flex items-center gap-4">
          <img className="size-15 rounded-xl object-cover" src={catalogImage(hero)} alt="" />
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold">{hero.name}</h1>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={onToggleFavorite}
                aria-pressed={isFavorite}
                aria-label={`收藏${hero.name}`}
              >
                <Star className={isFavorite ? 'fill-primary text-primary' : ''} />
              </Button>
            </div>
            <div className="mt-1 flex gap-4 text-xs text-muted-foreground">
              {hero.skillOrder && (
                <span title={hero.skillOrderSource}>
                  加点　<span className="text-foreground">{hero.skillOrder}</span>
                </span>
              )}
              {guide.bestSpells[0] && <span>{guide.bestSpells[0].label}</span>}
            </div>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-2xl font-semibold tabular-nums text-accent">
              {rate(hero.smoothedWinRate)}
            </span>
            <span className="text-2xs text-muted-foreground">英雄胜率</span>
          </div>
        </div>
        {(build.length > 0 || shoe) && (
          <div className="flex items-center gap-3">
            {build.length > 0 && (
              <span className="shrink-0 text-xs text-muted-foreground">核心出装</span>
            )}
            {build.map((item, i) => (
              <div key={i} className="flex min-w-0 items-center gap-3">
                {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" />}
                <Equipment item={item} />
              </div>
            ))}
            {shoe && (
              <div className="ml-auto flex min-w-0 items-center gap-3 border-l border-white/10 pl-4">
                <span className="shrink-0 text-xs text-muted-foreground">
                  {shoe.observed ? '鞋子' : '参考鞋'}
                </span>
                <Equipment item={shoe.item} />
              </div>
            )}
          </div>
        )}
      </section>
      <section className="flex min-h-0 flex-1 flex-col gap-4 px-6 py-5" aria-label="英雄海克斯推荐">
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold">海克斯推荐</h2>
          {minSampleThreshold > 0 && (
            <span className="text-2xs text-muted-foreground">至少 {minSampleThreshold} 局</span>
          )}
          <div className="relative ml-auto">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="搜索海克斯"
              className="h-8 w-48 pl-8"
              placeholder="搜索海克斯"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setFocused(null)
              }}
            />
          </div>
          {!searching && groups.some((g) => g.list.length > PREVIEW_COUNT) && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={expanded}
              onClick={() => {
                setExpanded(!expanded)
                setFocused(null)
              }}
            >
              {expanded ? '收起' : '查看全部'}
            </Button>
          )}
        </div>
        <div
          key={query + String(expanded)}
          className="grid min-h-0 grid-cols-3 gap-5 overflow-y-auto overscroll-contain"
        >
          {groups.map(({ rarity, color, list }) => (
            <section key={rarity} aria-label={RARITY_LABEL[rarity]} className="min-w-0">
              <h3
                className={`flex items-center gap-2 border-b border-white/10 px-2 pb-2 text-xs font-semibold ${color}`}
              >
                <Gem className="size-3.5" />
                {RARITY_LABEL[rarity]}
                <span className="ml-auto text-2xs font-normal text-muted-foreground">胜率</span>
              </h3>
              {list.length === 0 && (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  {searching ? '没有匹配项' : '暂无符合条件的数据'}
                </p>
              )}
              {(showAll ? list : list.slice(0, PREVIEW_COUNT)).map((stat) => {
                const meta = augments[stat.augmentId]
                const warning = stat.verdict === 'TRAP' ? '避坑' : stat.lowSample ? '样本少' : null
                return (
                  <button
                    type="button"
                    key={stat.augmentId}
                    className="flex h-[clamp(2.9rem,7.5vh,4rem)] w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-xs hover:bg-secondary focus-visible:ring-1 focus-visible:ring-ring"
                    title={meta.name + ' · ' + meta.desc}
                    onFocus={() => setFocused(stat)}
                    onBlur={() => setFocused(null)}
                    onMouseEnter={() => setFocused(stat)}
                    onMouseLeave={() => setFocused(null)}
                    onClick={() => onOpenInAugmentDex(stat.augmentId)}
                  >
                    {catalogImage(meta) && (
                      <img
                        src={catalogImage(meta)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="size-7 shrink-0 rounded-md object-contain"
                        onError={(e) => {
                          e.currentTarget.style.visibility = 'hidden'
                        }}
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate">{meta.name}</span>
                    {warning && <span className="shrink-0 text-2xs text-amber-300">{warning}</span>}
                    <span className="tabular-nums text-slate-300">
                      {rate(stat.smoothedWinRate)}
                    </span>
                  </button>
                )
              })}
            </section>
          ))}
        </div>
        {focused && detail && !showAll && (
          <div className="mt-auto hidden shrink-0 border-t border-white/10 pt-3 text-xs leading-relaxed text-muted-foreground [@media(min-height:800px)]:line-clamp-2">
            <span className="mr-3 font-medium text-foreground">{detail.name}</span>
            <span className="mr-3 tabular-nums">{focused.games.toLocaleString()} 局</span>
            {detail.desc}
          </div>
        )}
      </section>
    </main>
  )
}
