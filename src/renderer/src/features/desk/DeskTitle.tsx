import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpCircle,
  Copy,
  Eye,
  Hexagon,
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
  ['heroes', '推荐'],
  ['data', '数据'],
  ['history', '历史'],
  ['match', '对局'],
  ['settings', '设置']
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
  const pop = useRef<HTMLDivElement>(null)
  const active: MainViewTab =
    mainView === 'quick' ? 'heroes' : mainView === 'augments' ? 'data' : mainView
  const mode = gameState.connectionMode
  const online = mode !== 'disconnected' || gameState.lcuClientConnected
  const warning = modeRestriction(gameState)
  const label =
    mode === 'simulator'
      ? '浮窗校准'
      : mode === 'lcu-champ-select'
        ? '选人中'
        : mode === 'live-in-game'
          ? '对局中'
          : online
            ? '已连接'
            : '未连接'
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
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
          <Hexagon size={21} strokeWidth={2.5} />
          HexBuddy<span data-online={online && !warning}>{label}</span>
        </div>
        <nav className="app-no-drag" aria-label="主导航">
          {sections.map(([view, text], i) => (
            <button
              key={view}
              type="button"
              aria-current={active === view ? 'page' : undefined}
              onClick={() => onChangeMainView(view)}
            >
              <b>0{i + 1}</b>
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
        <strong role="status" title={warning ?? undefined}>
          {warning ||
            (mode === 'disconnected'
              ? online
                ? '客户端已连接，等待选人'
                : '客户端未连接'
              : mode === 'simulator'
                ? '浮窗校准中'
                : mode === 'lcu-champ-select'
                  ? '英雄选择'
                  : '对局进行中')}
        </strong>
        <div className="app-no-drag">
          <button
            type="button"
            className="titlebar-search"
            onClick={onOpenCommandPalette}
            title={'全局速查 · ' + commandShortcut}
          >
            <Search />
            速查
          </button>
          {onRefreshChampSelectHud && mode !== 'live-in-game' && (
            <button
              onClick={onRefreshChampSelectHud}
              disabled={champSelectRefreshBusy}
              aria-label="刷新选人 HUD"
              title="重新读取选人信息"
            >
              <RefreshCw className={champSelectRefreshBusy ? 'animate-spin' : ''} />
              <span className="titlebar-action-label">刷新 HUD</span>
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
              <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="HUD 位置校准">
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
