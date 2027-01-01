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
    expect(html).toMatch(/01.*推荐.*02.*数据.*03.*历史.*04.*对局.*05.*设置/)
    expect(html).toContain('aria-current="page"><b>02</b>')
    expect(html).toContain('客户端未连接')
    expect(html).toContain('切换深色')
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
