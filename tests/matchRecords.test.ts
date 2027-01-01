import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HexBuddyApi } from '../src/preload'
import type { GameLiveState } from '../src/shared/types'
import type { LcuCredentials } from '../src/main/game/lcuCredentials'
import { registerMatchRecordsIpc } from '../src/main/ipc/registerMatchRecordsIpc'
import { rawCnMatch } from './helpers/cnStatsFixtures'

const mocks = vi.hoisted(() => {
  const window = () => ({
    isDestroyed: () => false,
    webContents: { mainFrame: { detached: false } }
  })
  const mainWindow = window()
  const hudWindow = window()
  return {
    runtime: {
      mainWindow,
      hudWindow,
      gameState: <Pick<GameLiveState, 'connectionMode' | 'modeSupport' | 'allyHeroIds'>>{
        connectionMode: 'disconnected',
        allyHeroIds: []
      },
      latestLcuCredentials: null as LcuCredentials | null
    },
    sender: mainWindow.webContents,
    handlers: new Map<string, (...args: unknown[]) => unknown>(),
    read: vi.fn<(credentials: LcuCredentials, path: string) => Promise<unknown>>(),
    expose: vi.fn()
  }
})

vi.mock('../src/main/game/lcuReadOnly', () => ({ lcuReadOnlyGet: mocks.read }))
vi.mock('../src/main/state/runtimeStore', () => ({ runtime: mocks.runtime }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (name: string, fn: (...args: unknown[]) => unknown) => mocks.handlers.set(name, fn)
  },
  contextBridge: { exposeInMainWorld: mocks.expose },
  ipcRenderer: {
    invoke: async (name: string, ...args: unknown[]) =>
      mocks.handlers.get(name)?.(
        { sender: mocks.sender, senderFrame: mocks.sender.mainFrame },
        ...args
      )
  },
  webFrame: {}
}))

const base = '/lol-match-history/v1/products/lol/'
const sessionPath = '/lol-champ-select/v1/session'
const teammate = '10a765fc-87ef-42ca-b0ae-571242802500'
const secret = '846952b3-b7cc-49e7-be57-f5d255d84149'
const sample = rawCnMatch()
const participants = sample.participants.map((member, index) => ({
  ...member,
  stats: {
    ...member.stats,
    kills: 7 + index,
    deaths: index,
    assists: 12,
    totalDamageDealtToChampions: 30215,
    totalDamageTaken: 11577,
    goldEarned: 12100,
    champLevel: 16
  }
}))
const match = { ...sample, participants: participants.slice(0, 1) }
const detail = { ...sample, participants }
const history = (...games: unknown[]) => ({ accountId: 'PRIVATE', games: { games } })
const select = {
  gameId: 555,
  localPlayerCellId: 0,
  myTeam: [
    { cellId: 0, championId: 22 },
    { cellId: 1, championId: 40, nameVisibilityType: 'VISIBLE', puuid: teammate },
    { cellId: 2, championId: 60, nameVisibilityType: 'HIDDEN', puuid: secret },
    { cellId: 3, championId: 51, puuid: secret },
    { cellId: 4, championId: 31, nameVisibilityType: 'VISIBLE', puuid: secret, privacy: 'PRIVATE' }
  ],
  theirTeam: [{ championId: 67, nameVisibilityType: 'VISIBLE', puuid: secret }]
}

function enterSelect(): void {
  mocks.runtime.gameState = {
    connectionMode: 'lcu-champ-select',
    modeSupport: {
      queueId: 2400,
      gameId: '555',
      status: 'supported',
      ruleset: 'unverified',
      reason: ''
    },
    allyHeroIds: ['22', '40', '60', '51', '31']
  }
}

let api: HexBuddyApi
beforeAll(async () => {
  await import('../src/preload')
  api = mocks.expose.mock.calls[0][1]
})

beforeEach(() => {
  mocks.sender = mocks.runtime.mainWindow.webContents
  mocks.runtime.latestLcuCredentials = { port: '1234', token: 'PRIVATE' }
  mocks.runtime.gameState = { connectionMode: 'disconnected', allyHeroIds: [] }
  mocks.read.mockReset()
  registerMatchRecordsIpc()
})

describe('local match history via preload and main IPC', () => {
  it('returns only anonymous, valid Mayhem matches and opens a verified ten-player review on demand', async () => {
    mocks.read
      .mockResolvedValueOnce(
        history(
          { ...match, queueId: 450 },
          null,
          { ...match, gameId: 12, participants: [] },
          match,
          match,
          detail
        )
      )
      .mockResolvedValueOnce(detail)
    const result = await api.getMatchRecords()
    if (result.status !== 'ready') throw new Error(result.status)
    expect(result.matches).toHaveLength(1)
    expect(result.matches[0]).toMatchObject({
      heroId: '22',
      win: true,
      itemIds: ['3031', '3006', '3085', '3072'],
      augmentIds: ['1048', '1205', '3134', '2157'],
      damage: 30215,
      level: 16,
      gold: 12100,
      durationSec: 1300,
      kills: 7,
      deaths: 0,
      assists: 12
    })
    expect(result.matches[0].startedAt).toEqual(Math.floor(sample.gameCreation / 60000) * 60000)
    expect(mocks.read.mock.calls.map(([, path]) => path)).toEqual([
      `${base}current-summoner/matches?begIndex=0&endIndex=20`
    ])
    const [review, repeated] = await Promise.all([api.getMatchReview(0), api.getMatchReview(0)])
    expect(review?.player.heroId).toBe('22')
    expect(review?.teammates.map((p) => p.heroId)).toEqual(['31', '32', '33', '34'])
    expect(review?.opponents.map((p) => p.heroId)).toEqual(['35', '36', '37', '38', '39'])
    expect(repeated).toEqual(review)
    expect(mocks.read).toHaveBeenCalledTimes(2)
    expect(mocks.read.mock.calls[1][1]).toBe('/lol-match-history/v1/games/987654321123')
    expect(JSON.stringify([result, review])).not.toMatch(
      /PRIVATE|summonerName|accountId|puuid|riotId|gameId|987654321123|220013/
    )
  })

  it('refuses arbitrary indices, wrong games and ambiguous players, and invalidates details on refresh', async () => {
    mocks.read
      .mockResolvedValueOnce(history(match))
      .mockResolvedValueOnce({ ...detail, gameId: 56 })
      .mockResolvedValueOnce({ ...detail, participants: [participants[0], participants[0]] })
      .mockResolvedValueOnce(history())
    await api.getMatchRecords()
    for (const index of [-1, NaN, 0.5, 1, 987654321123])
      expect(await api.getMatchReview(index)).toBeNull()
    expect(mocks.read).toHaveBeenCalledTimes(1)
    expect(await api.getMatchReview(0)).toBeNull()
    expect(await api.getMatchReview(0)).toBeNull()
    expect(await api.getMatchRecords()).toEqual({ status: 'ready', matches: [] })
    expect(await api.getMatchReview(0)).toBeNull()
    expect(mocks.read).toHaveBeenCalledTimes(4)
  })

  it('bounds untrusted input and leaves missing optional stats empty', async () => {
    const invalidStats = { ...participants[0].stats, kills: -1 }
    const minimal = { championId: 88, stats: { win: false, kills: 0, deaths: 7, assists: 5 } }
    mocks.read.mockResolvedValueOnce(
      history(
        { ...match, participants: [{ championId: 22, stats: invalidStats }] },
        { ...match, gameId: '../private', gameDuration: -1, participants: [minimal] },
        ...Array.from({ length: 19 }, (_, i) => ({ ...match, gameId: i + 1 }))
      )
    )
    const result = await api.getMatchRecords()
    if (result.status !== 'ready') throw new Error(result.status)
    expect(result.matches).toHaveLength(19)
    expect(result.matches[0]).toMatchObject({
      durationSec: null,
      itemIds: [],
      augmentIds: [],
      damage: null,
      level: null,
      gold: null
    })
    expect(await api.getMatchReview(0)).toBeNull()
    expect(mocks.read).toHaveBeenCalledOnce()
  })

  it('keeps the same review when a new result is prepended during settlement', async () => {
    const fresh = { ...match, gameId: 89999, gameCreation: match.gameCreation + 2_000_000 }
    mocks.read
      .mockResolvedValueOnce(history(match))
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(history(fresh, match))
      .mockResolvedValueOnce(null)
    await api.getMatchRecords()
    const first = await api.getMatchReview(0)
    expect(first?.player.heroId).toBe('22')
    await api.getMatchRecords()
    expect(await api.getMatchReview(1)).toEqual(first)
    expect(await api.getMatchReview(0)).toBeNull()
    expect(mocks.read.mock.calls.at(-1)?.[1]).toBe('/lol-match-history/v1/games/89999')
  })

  it('discards stale responses and never exposes read exceptions', async () => {
    mocks.read.mockResolvedValueOnce(history(match)).mockRejectedValueOnce(new Error('PRIVATE'))
    const pending = api.getMatchRecords()
    mocks.runtime.latestLcuCredentials = { port: '5566', token: 'new' }
    expect(await pending).toEqual({ status: 'offline' })
    expect(await api.getMatchReview(0)).toBeNull()
    expect(await api.getMatchRecords()).toEqual({ status: 'unavailable' })
    mocks.runtime.gameState.connectionMode = 'live-in-game'
    expect(await api.getMatchRecords()).toEqual({ status: 'in-game' })
    mocks.runtime.latestLcuCredentials = null
    expect(await api.getMatchRecords()).toEqual({ status: 'offline' })
    expect(await api.getTeamForm()).toEqual({ status: 'offline', byHero: {} })
    expect(mocks.read).toHaveBeenCalledTimes(2)
  })
})

describe('visible team form', () => {
  it('shares desktop and HUD requests, skips hidden players and rechecks visibility before reusing cached totals', async () => {
    enterSelect()
    mocks.read.mockImplementation(async (_, path) => {
      if (path === sessionPath) return select
      if (path.includes(teammate))
        return history(match, { ...match, gameId: 42, participants: [participants[5]] })
      return history(match)
    })
    const desktop = api.getTeamForm()
    mocks.sender = mocks.runtime.hudWindow.webContents
    const hud = await api.getTeamForm()
    expect(await desktop).toEqual(hud)
    expect(hud).toEqual({
      status: 'ready',
      byHero: {
        '22': { games: 1, wins: 1, kills: 7, deaths: 0, assists: 12, kda: 19 },
        '40': { games: 2, wins: 1, kills: 19, deaths: 5, assists: 24, kda: 8.6 }
      }
    })
    expect(mocks.read.mock.calls.map(([, path]) => path)).toEqual([
      sessionPath,
      `${base}current-summoner/matches?begIndex=0&endIndex=10`,
      `${base}${teammate}/matches?begIndex=0&endIndex=10`
    ])
    expect(await api.getMatchRecords()).toEqual({ status: 'unavailable' })
    expect(await api.getTeamForm()).toEqual(hud)
    const hidden = { ...select.myTeam[1], nameVisibilityType: 'HIDDEN' }
    mocks.read.mockResolvedValueOnce({ ...select, myTeam: [hidden] })
    expect(await api.getTeamForm()).toEqual({ status: 'ready', byHero: {} })
    expect(mocks.read).toHaveBeenCalledTimes(5)
  })

  it('refuses invalid paths, anonymous members and sessions outside verified select', async () => {
    expect(await api.getTeamForm()).toEqual({ status: 'unavailable', byHero: {} })
    expect(mocks.read).not.toHaveBeenCalled()
    enterSelect()
    const ally = select.myTeam[1]
    mocks.read.mockResolvedValueOnce({
      ...select,
      myTeam: [
        { ...ally, puuid: '../' + secret },
        { ...ally, isAnonymous: true },
        { ...ally, puuid: '00000000-0000-0000-0000-000000000000' }
      ]
    })
    expect(await api.getTeamForm()).toEqual({ status: 'ready', byHero: {} })
    mocks.read.mockResolvedValueOnce({ ...select, gameId: 556 })
    expect(await api.getTeamForm()).toEqual({ status: 'unavailable', byHero: {} })
    mocks.read.mockResolvedValueOnce(select)
    const stale = api.getTeamForm()
    mocks.runtime.gameState.connectionMode = 'live-in-game'
    expect(await stale).toEqual({ status: 'unavailable', byHero: {} })
    expect(mocks.read).toHaveBeenCalledTimes(3)
  })
})
