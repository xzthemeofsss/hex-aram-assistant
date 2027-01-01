import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpCircle,
  Copy,
  Eye,
  ChartNoAxesColumn,
  History,
  Layers,
  Settings2,
  Swords,
  Minus,
  Moon,
  RefreshCw,
  ScanEye,
  Search,
  Square,
  Sun,
  X
} from 'lucide-react'
import type { SimulatorBarProps } from '../../components/SimulatorBar'
import { modeRestriction } from '@shared/gameMode'
import type { MainViewTab } from '@shared/types'

const sections = [
  ['heroes', '推荐', Layers],
  ['data', '数据', ChartNoAxesColumn],
  ['history', '历史', History],
  ['match', '对局', Swords],
  ['settings', '设置', Settings2]
] as const
const scenes = [
  ['champ-select', '选人推荐'],
  ['level-7-pick', '三选一评分'],
  ['fountain-buy', '泉水出装'],
  ['off', '退出校准']
] as const
export function DeskTitle({
  mainView,
  onChangeMainView,
  gameState,
  onOpenCommandPalette,
  commandShortcut,
  onLaunchSimDemo,
  onToggleHud,
  onChangeSimple,
  onJumpToUpdateSection,
  onRefreshChampSelectHud,
  champSelectRefreshBusy,
  updateLabel,
  isMaximized,
  dark,
  onTheme
}: SimulatorBarProps & { isMaximized: boolean; updateLabel: string }) {
  const [open, setOpen] = useState(false)
  const calibration = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const active: MainViewTab =
    mainView === 'quick' ? 'heroes' : mainView === 'augments' ? 'data' : mainView
  const mode = gameState.connectionMode
  const warning = modeRestriction(gameState)
  const shortcut = commandShortcut.replace('CommandOrControl', 'Ctrl')
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        calibration.current?.focus()
      }
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <header className="desk-head">
      <div
        className="desk-title app-drag"
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).closest('button'))
            void window.hexbuddy.toggleMaximizeMain()
        }}
      >
        <div className="desk-logo">
          <svg width="26" height="28" viewBox="0 0 26 28" fill="none" aria-hidden="true">
            <path fill="currentColor" d="M13 0 25 7v14l-12 7-12-7V7z" />
            <path stroke="var(--card)" strokeWidth="3" d="M8.5 7v14M17.5 7v14M8 14h10" />
          </svg>
          <span translate="no">HexBuddy</span>
          <small>对局版</small>
        </div>
        <nav className="app-no-drag" aria-label="主导航">
          {sections.map(([view, text, Icon]) => (
            <button
              key={view}
              type="button"
              aria-current={active === view ? 'page' : undefined}
              onClick={() => onChangeMainView(view)}
            >
              <Icon size={16} aria-hidden="true" />
              {text}
            </button>
          ))}
        </nav>
        <div className="desk-win app-no-drag">
          <button
            title={dark ? '切换浅色' : '切换深色'}
            aria-label="切换明暗主题"
            aria-pressed={dark}
            onClick={() => onTheme?.(!dark)}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button title="最小化" aria-label="最小化" onClick={() => window.hexbuddy.minimizeMain()}>
            <Minus />
          </button>
          <button
            title={isMaximized ? '向下还原' : '最大化'}
            aria-label={isMaximized ? '向下还原' : '最大化'}
            onClick={() => window.hexbuddy.toggleMaximizeMain()}
          >
            {isMaximized ? <Copy /> : <Square />}
          </button>
          <button title="关闭" aria-label="关闭" onClick={() => window.hexbuddy.closeMain()}>
            <X />
          </button>
        </div>
      </div>
      <div className="app-titlebar desk-tools">
        <button
          type="button"
          className="titlebar-search app-no-drag"
          onClick={onOpenCommandPalette}
          title={'全局速查 · ' + shortcut}
        >
          <Search aria-hidden="true" />
          <span>搜索英雄、海克斯、装备…</span>
          {shortcut && <kbd>{shortcut}</kbd>}
        </button>
        {warning && (
          <strong role="status" title={warning}>
            {warning}
          </strong>
        )}
        <div className="app-no-drag">
          {onRefreshChampSelectHud && mode !== 'live-in-game' && (
            <button
              onClick={onRefreshChampSelectHud}
              disabled={champSelectRefreshBusy}
              aria-label="刷新选人 HUD"
              title="重新读取选人信息"
            >
              <RefreshCw className={champSelectRefreshBusy ? 'animate-spin' : ''} />
              <span className="titlebar-action-label">刷新</span>
            </button>
          )}
          {updateLabel && (
            <button onClick={onJumpToUpdateSection} title={updateLabel} aria-label={updateLabel}>
              <ArrowUpCircle />
              <span className="titlebar-action-label">{updateLabel}</span>
            </button>
          )}
          {onLaunchSimDemo && (
            <div className="relative" ref={pop}>
              <button
                ref={calibration}
                onClick={() => setOpen(!open)}
                aria-expanded={open}
                aria-label="HUD 位置校准"
              >
                <ScanEye />
                位置校准
              </button>
              {open && (
                <div className="desk-pop">
                  {scenes.map(([scene, title]) => (
                    <button
                      key={scene}
                      disabled={mode === 'live-in-game' || mode === 'lcu-champ-select'}
                      onClick={() => {
                        onLaunchSimDemo(scene)
                        setOpen(false)
                      }}
                    >
                      {title}
                    </button>
                  ))}
                  {(mode === 'live-in-game' || mode === 'lcu-champ-select') && (
                    <small>对局结束后可校准</small>
                  )}
                </div>
              )}
            </div>
          )}
          <button onClick={onToggleHud} aria-label="开关原位 HUD">
            <Eye />
            局内浮窗
          </button>
          <button onClick={() => onChangeSimple?.(false)} title="切回 HexBuddy 完整界面">
            完整模式
          </button>
        </div>
      </div>
    </header>
  )
}
