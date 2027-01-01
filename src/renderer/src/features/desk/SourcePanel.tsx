import { useEffect, useRef, useState } from 'react'
import { ExternalLink, RefreshCw, X } from 'lucide-react'
import type { DatasetMetadata, PublicSourceStatus, UserPreferences } from '@shared/types'
import { Switch } from '@/components/ui/switch'
import { count, pct } from './analysis'

const providers = [
  {
    id: 'aramkit',
    title: 'ARAMKit',
    pref: 'enableAramKit',
    url: 'https://aramkit.cn/zh-CN/champions',
    description:
      '每 6 小时检查英雄榜。优先加载当前英雄，空闲时每分钟最多预载 1 位收藏、最近浏览或热门英雄。单项满 200 场才使用。'
  },
  {
    id: 'mayhem',
    title: 'Data: MayhemStats',
    pref: 'enableMayhemStats',
    url: 'https://mayhemstats.com/',
    description:
      '每 12 小时检查社区对局文件。仅参考满 100 场的英雄、海克斯和装备统计，样本可能来自多个地区。'
  }
] as const
const labels: Record<PublicSourceStatus['state'], string> = {
  active: '生效中',
  cached: '连接失败 · 沿用缓存',
  paused: '已关闭',
  waiting: '等待同步',
  failed: '暂不可用',
  outdated: '数据较旧 · 暂停加权',
  unsupported: '仅限常规全分段'
}
const time = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})
function stamp(text: string) {
  return text.length === 10 ? text : time.format(Date.parse(text)).replaceAll('/', '-')
}
interface Props {
  meta: DatasetMetadata
  prefs: UserPreferences
  onPatchPref: (patch: Partial<UserPreferences>) => Promise<boolean>
}
export function SourcePanel({ meta, prefs, onPatchPref }: Props) {
  const [saving, setSaving] = useState(false)
  if (!meta.publicSources) return null
  return (
    <div className="divide-y divide-border text-xs">
      {providers.map(({ id, title, url, pref, description }) => {
        const info = meta.publicSources![id]
        return (
          <section key={id} className="py-4" data-source={id}>
            <div className="flex items-center justify-between gap-2">
              <button
                className="inline-flex items-center gap-1 font-semibold text-foreground hover:underline"
                onClick={() => void window.hexbuddy.openExternal(url)}
              >
                {title} <ExternalLink size={13} />
              </button>
              <Switch
                aria-label={'启用 ' + title}
                checked={prefs[pref] !== false}
                disabled={saving}
                onCheckedChange={async (checked) => {
                  setSaving(true)
                  try {
                    await onPatchPref({ [pref]: checked })
                  } finally {
                    setSaving(false)
                  }
                }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-1 font-semibold tabular-nums">
              <span className={info.weight ? 'text-accent' : 'text-muted-foreground'}>
                {labels[info.state]}
              </span>
              {info.matches !== undefined && <span>{count(info.matches)} 场</span>}
            </div>
            {info.date && (
              <div className="mt-1 text-muted-foreground tabular-nums">
                {id === 'aramkit' ? '数据日期 ' : '文件生成 '}
                {stamp(info.date)} · 权重上限 {Math.round(info.weight * 100)}%
              </div>
            )}
            <p className="mt-1 leading-relaxed text-muted-foreground">
              {description}
              {id === 'aramkit' && info.weight > 0
                ? ' 已缓存 ' + info.details + ' 位英雄详情。'
                : ''}
            </p>
          </section>
        )
      })}
      <div className="pt-3 leading-relaxed text-muted-foreground">
        仅使用同补丁数据。两站的样本不累加，英雄、选牌和装备胜率在原估计上最多调整 1.5
        个百分点。选人和对局期间只读缓存，超过 7 天暂停加权。时间为北京时间。
      </div>
    </div>
  )
}
export function SourceDrawer(
  props: Props & { onClose: () => void; onSync: () => void; syncing: boolean }
) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])
  const { meta, onClose, onSync, syncing, prefs } = props
  const cn = meta.cnSnapshot
  return (
    <dialog
      className="desk-drawer"
      aria-label="管理数据源"
      ref={dialog}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div>
        <header>
          <h2>数据源</h2>
          <button aria-label="关闭数据源" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="rounded-md border bg-muted px-3 py-2 text-xs">
          <div className="desk-line">
            <b>AramHex · 基础包</b>
            <span>{count(meta.matchesValid)} 场</span>
          </div>
          <small>
            {stamp(meta.snapshotAt)} · {meta.patch}
          </small>
          <div className="desk-line mt-3">
            <b>HexBuddy · 国服众包</b>
            <span>
              {cn
                ? count(cn.matches) + ' 场'
                : prefs.enableCnStatsOverlay === false
                  ? '已关闭'
                  : '未加载'}
            </span>
          </div>
          {cn && (
            <small>
              {stamp(cn.generatedAt)} · {cn.boosted ? '近期加权' : '常规加权'}
            </small>
          )}
        </div>
        <SourcePanel {...props} />
        <button onClick={onSync} className="desk-action mt-4 w-full" disabled={syncing}>
          <RefreshCw className={syncing ? 'animate-spin' : ''} />
          {syncing ? '同步中…' : '同步数据源'}
        </button>
        {!prefs.autoSyncDataOnBoot && <p>自动同步已关闭，请手动同步。</p>}
      </div>
    </dialog>
  )
}

export function HeroSources({ meta, id }: { meta: DatasetMetadata; id: string }) {
  const sources = meta.publicSources
  if (
    !sources ||
    !providers.some(
      ({ id: key }) => sources[key].weight > 0 && sources[key].heroRates?.[id] !== undefined
    )
  )
    return null
  return (
    <section>
      <b>各来源英雄胜率</b>
      {providers.map(({ id: key, title, url }) => {
        const info = sources[key],
          rate = info.heroRates?.[id],
          games = info.heroSamples?.[id]
        return info.weight > 0 && rate !== undefined ? (
          <div className="desk-line mt-2" key={key}>
            <button
              className="hover:underline"
              onClick={() => void window.hexbuddy.openExternal(url)}
            >
              {title}
            </button>
            <span className="desk-source-stat">
              {games !== undefined && (
                <small>
                  {count(games)} 场{games < (key === 'aramkit' ? 200 : 100) ? ' · 仅展示' : ''}
                </small>
              )}
              <b>{pct(rate)}</b>
            </span>
          </div>
        ) : null
      })}
      {sources.aramkit.weight > 0 && (
        <p>
          {sources.aramkit.detailHeroes?.includes(id)
            ? '已缓存该英雄的 ARAMKit 选牌、分轮及装备统计。'
            : '尚未缓存该英雄的 ARAMKit 详情。'}
        </p>
      )}
    </section>
  )
}
