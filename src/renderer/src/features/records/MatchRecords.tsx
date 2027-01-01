import { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, History, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HISTORY_LIMIT, summarizeMatches, type MatchRecord } from '@shared/matchRecords'
import { HeroLink, Kda, RecordBuild, type RecordCatalog } from './RecordCells'
import { RecordReview } from './RecordReview'
import { useMatchRecords } from './useMatchRecords'
import './records.css'

const messages = {
  offline: ['连接客户端后查看最近对局', '登录英雄联盟后，可查看胜负、KDA、强化和装备。'],
  'in-game': ['对局进行中', '本局结束后即可刷新战绩。'],
  ready: ['近期没有海克斯大乱斗对局', `客户端最近 ${HISTORY_LIMIT} 场中没有可显示的记录。`],
  loading: ['正在读取最近对局…', '从英雄联盟客户端获取当前账号的战绩。'],
  unavailable: ['暂时无法读取战绩', '请确认客户端已登录。刚结束的对局可能需要稍等片刻。']
}

function HistoryPlaceholder({
  status,
  refresh
}: {
  status: keyof typeof messages
  refresh: () => void
}) {
  const [title, subtitle] = messages[status]
  return (
    <div className="record-empty">
      <div role="status">
        <h2>{title}</h2>
        <p>{subtitle}</p>
        {status !== 'loading' && status !== 'in-game' && (
          <Button variant="ghost" className="desk-action" onClick={refresh}>
            {status === 'offline' ? '重新检测连接' : '重新读取'}
          </Button>
        )}
      </div>
      <div className="record-preview" aria-hidden="true">
        <div>
          <i />
          <i />
          <i />
        </div>
        {[0, 1, 2].map((row) => (
          <div key={row}>
            <span />
            <div>
              <i />
              <i />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function clock(seconds: number | null) {
  return seconds === null
    ? '—'
    : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const date = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
})

function MatchList({ catalog, matches }: { catalog: RecordCatalog; matches: MatchRecord[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const selectedRow = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: 'start' })
  }, [open])
  const total = summarizeMatches(matches)
  const mean = [total.kills, total.deaths, total.assists]
    .map((v) => (v / total.games).toFixed(1))
    .join(' / ')
  return (
    <>
      <div className="record-stats">
        <span>
          海克斯大乱斗 <b>{total.games} 场</b>
        </span>
        <span>
          <b data-win="true">{total.wins} 胜</b>{' '}
          <b data-win="false">{total.games - total.wins} 负</b>
        </span>
        <span>
          胜率 <b>{((100 * total.wins) / total.games).toFixed(1)}%</b>
        </span>
        <span title="总击杀与总助攻之和，除以总阵亡数。零阵亡按一次计算。">
          综合 KDA <b>{total.kda.toFixed(2)}</b>
        </span>
        <span title="场均击杀 / 阵亡 / 助攻">
          场均 <b>{mean}</b>
        </span>
      </div>
      <div className="record-scroll">
        <table className="record-list" aria-label="最近对局">
          <thead>
            <tr>
              <th>结果</th>
              <th>英雄</th>
              <th>开局时间</th>
              <th>时长</th>
              <th>击杀 / 阵亡 / 助攻</th>
              <th>强化选择</th>
              <th>最终装备</th>
              <th>复盘</th>
            </tr>
          </thead>
          <tbody>
            {matches.map((record, index) => {
              const key = `${record.heroId}-${record.startedAt ?? index}`
              const expanded = open === key
              const toggle = () => setOpen(expanded ? null : key)
              return (
                <Fragment key={key}>
                  <tr
                    ref={expanded ? selectedRow : null}
                    className="record-row"
                    data-stripe={index % 2 === 1}
                    data-open={expanded}
                    onClick={toggle}
                  >
                    <td>
                      <b data-win={record.win}>{record.win ? '胜利' : '失败'}</b>
                    </td>
                    <td>
                      <HeroLink id={record.heroId} catalog={catalog} />
                    </td>
                    <td>{record.startedAt ? date.format(record.startedAt) : '—'}</td>
                    <td>{clock(record.durationSec)}</td>
                    <td>
                      <Kda player={record} />
                    </td>
                    <td>
                      <RecordBuild ids={record.augmentIds} lookup={catalog.augments} />
                    </td>
                    <td>
                      <RecordBuild ids={record.itemIds} lookup={catalog.items} />
                    </td>
                    <td>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${expanded ? '收起' : '展开'}第 ${index + 1} 场复盘`}
                        aria-expanded={expanded}
                        onClick={(event) => {
                          event.stopPropagation()
                          toggle()
                        }}
                      >
                        {expanded ? <ChevronDown /> : <ChevronRight />}
                      </Button>
                    </td>
                  </tr>
                  {expanded && (
                    <tr>
                      <td colSpan={8} className="record-detail">
                        <RecordReview index={index} record={record} catalog={catalog} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function MatchRecords({
  postGame = false,
  ...catalog
}: RecordCatalog & { postGame?: boolean }) {
  const { state, refresh } = useMatchRecords(postGame)
  const [external, setExternal] = useState<'idle' | 'opening' | 'failed'>('idle')
  async function openScores() {
    setExternal('opening')
    try {
      await window.hexbuddy.openExternal('https://hexdata.com.cn/matchmaking-position')
      setExternal('idle')
    } catch {
      setExternal('failed')
    }
  }
  return (
    <main className="desk-pad match-records">
      <section className="desk-sheet record-sheet" aria-busy={state.status === 'loading'}>
        <header className="record-header">
          <h1>
            <History size={15} />
            当前账号<small>最近对局</small>
          </h1>
          <div>
            <span role="status">
              {external === 'failed'
                ? '浏览器打开失败，请重试'
                : `近 ${HISTORY_LIMIT} 场 · 海克斯大乱斗`}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="desk-action"
              disabled={external === 'opening'}
              onClick={openScores}
              title="在外部浏览器打开，需登录 Hexdata 查分"
            >
              海斗查分 ↗
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="desk-action"
              disabled={state.status === 'loading' || state.status === 'in-game'}
              onClick={refresh}
            >
              <RefreshCw className={state.status === 'loading' ? 'animate-spin' : ''} />
              刷新战绩
            </Button>
          </div>
        </header>
        {state.status === 'ready' && state.matches.length > 0 ? (
          <MatchList matches={state.matches} catalog={catalog} />
        ) : (
          <HistoryPlaceholder status={state.status} refresh={refresh} />
        )}
      </section>
    </main>
  )
}
