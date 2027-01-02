import { byHeroWinRate } from '@/heroOrder'
import { ItemLine } from '@/features/desk/Recommendation'
import { CatalogIcon } from '../src/renderer/src/components/CatalogIcon'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DataDesk } from '../src/renderer/src/features/desk/DataDesk'
import { DeskTitle } from '../src/renderer/src/features/desk/DeskTitle'
import { MatchDesk } from '../src/renderer/src/features/desk/MatchDesk'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'

const { heroes, items, augments, meta } = readSeedBundle()
const noop = vi.fn()
describe('对局桌面', () => {
  it('数据页分开展示基础包、国服补充和快照之间的新增局数', () => {
    const view = renderToStaticMarkup(
      <DataDesk
        heroes={{}}
        augments={augments}
        meta={{
          ...meta,
          matchesValid: 64451257,
          snapshotAt: '2026-12-23T11:00:00+08:00',
          cnSnapshot: {
            patch: '16.24',
            generatedAt: '2027-01-01T15:05:23.647Z',
            matches: 10350,
            since: '2027-01-01T14:35:23.648Z',
            added: 48,
            boosted: true
          }
        }}
        favorites={[]}
        onHero={noop}
        onAugment={noop}
        onSync={noop}
        syncing={false}
      />
    )
    expect(view).toContain('2026-12-23 11:00')
    expect(view).toContain('64,451,257 场')
    expect(view).toContain('2027-01-01 23:05')
    expect(view).toContain('10,350 场')
    expect(view).toContain('+48 场')
    expect(view).toContain('近期加权')
  })

  it.each([
    ['3048', '弹跳蜜蜂', 'prismatic'],
    ['1058', '秘术冲拳', 'prismatic'],
    ['3078', '鼓声暴起 低音轰鸣', 'gold'],
    ['3086', '小蜜蜂！！！', 'gold']
  ])('桌面强化 %s 使用对应的小图和深色品质底', (id, name, rarity) => {
    const entry = augments[id]
    expect(entry.name).toBe(name)
    const html = renderToStaticMarkup(<CatalogIcon entry={entry} name={entry.name} />)
    expect(html).toContain('/augment-list/' + id + '.png')
    expect(html).toContain(`data-augment="${rarity}"`)
  })

  it('图标不可用时使用单字占位，并向辅助技术保留装备名', () => {
    const html = renderToStaticMarkup(<CatalogIcon name="灭世者的死亡之帽" decorative={false} />)
    expect(html).toContain('aria-label="灭世者的死亡之帽"')
    expect(html).toContain('>灭</i>')
    expect(html).not.toContain('<img')
  })
  it('保留五项导航、当前页、主题及无客户端状态', () => {
    const html = renderToStaticMarkup(
      <DeskTitle
        mainView="augments"
        gameState={makeGameState()}
        updateState={null}
        commandShortcut="Alt+Q"
        onChangeMainView={noop}
        onJumpToUpdateSection={noop}
        onToggleHud={noop}
        onOpenCommandPalette={noop}
        isMaximized={false}
        updateLabel=""
      />
    )
    expect(html).toMatch(/推荐.*数据.*历史.*对局.*设置/)
    expect(html).toMatch(/aria-current="page">[^]*?数据<\/button>/)
    expect(html).not.toContain('未连接')
    expect(html).toContain('Alt+Q')
    expect(html).toContain('切换深色')
  })
  it('装备没有远程地址时也使用随包提供的图标', () => {
    const cap = { ...items['3089'], iconUrl: '' }
    const html = renderToStaticMarkup(<ItemLine ids={['3089']} items={{ '3089': cap }} />)
    expect(html).toContain('<img')
    expect(html).toContain('3089.webp')
    expect(html).not.toContain('https://')
  })

  it('未知装备没有可用图片时提供可读的简称和完整名称', () => {
    const cap = { ...items['3089'], id: 'new-cap', name: '灭世者的死亡之帽', iconUrl: '' }
    const html = renderToStaticMarkup(<ItemLine ids={['new-cap']} items={{ 'new-cap': cap }} />)
    expect(html).toContain('>大帽</i>')
    expect(html).toContain('aria-label="灭世者的死亡之帽"')
  })

  it('按当前胜率排序，平局按样本量，使用相同的默认榜单', () => {
    const rows = [
      { ...heroes['157'], rank: 1, smoothedWinRate: 0.53 },
      { ...heroes['99'], rank: 2, smoothedWinRate: 0.54, games: 500 },
      { ...heroes['4'], rank: 3, smoothedWinRate: 0.54, games: 800 }
    ]
    const html = renderToStaticMarkup(
      <DataDesk
        heroes={Object.fromEntries(rows.map((h) => [h.id, h]))}
        augments={augments}
        meta={meta}
        favorites={[]}
        onHero={noop}
        onAugment={noop}
        onSync={noop}
        syncing={false}
      />
    )
    expect(rows.sort(byHeroWinRate).map((h) => h.id)).toEqual(['4', '99', '157'])
    expect([...html.matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1])).toEqual(
      rows.map((h) => h.title)
    )
  })

  it('展示双方十人，己方只计一次，阵亡时明确提示击杀来源', () => {
    const gs = makeGameState({
      connectionMode: 'live-in-game',
      myHeroId: '99',
      allyHeroIds: ['99', '157', '4', '11', '22'],
      enemyHeroIds: ['240', '41', '777', '13', '40'],
      isDead: true,
      lastKillerHeroId: '240'
    })
    const html = renderToStaticMarkup(
      <MatchDesk heroes={heroes} items={items} gameState={gs} onSelectHero={noop} />
    )
    expect(html.match(/等待战绩/g)).toHaveLength(10)
    expect(html).toContain('阵亡提示')
    expect(html).toContain('最近击杀你的英雄 · ' + heroes['240'].name)
    expect(html).toContain(heroes['99'].name + ' · 我')
  })
})
