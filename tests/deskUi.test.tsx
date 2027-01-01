import { CatalogIcon } from '../src/renderer/src/components/CatalogIcon'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DeskTitle } from '../src/renderer/src/features/desk/DeskTitle'
import { MatchDesk } from '../src/renderer/src/features/desk/MatchDesk'
import { makeGameState, readSeedBundle } from './helpers/regressionFixtures'

const { heroes, items } = readSeedBundle()
const noop = vi.fn()
describe('对局桌面', () => {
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
