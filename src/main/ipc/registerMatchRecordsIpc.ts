import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { runtime } from '../state/runtimeStore'
import { createMatchRecordService } from '../records/matchRecordService'

function sentBy(event: IpcMainInvokeEvent, window: BrowserWindow | null): boolean {
  return Boolean(
    window &&
    !window.isDestroyed() &&
    event.sender === window.webContents &&
    event.senderFrame &&
    event.senderFrame === event.sender.mainFrame &&
    !event.senderFrame.detached
  )
}

export function registerMatchRecordsIpc(): void {
  const service = createMatchRecordService(runtime)
  ipcMain.handle('records:history', (event) =>
    sentBy(event, runtime.mainWindow) ? service.getMatchRecords() : { status: 'unavailable' }
  )
  ipcMain.handle('records:review', (event, index: unknown) =>
    sentBy(event, runtime.mainWindow) ? service.getMatchReview(index) : null
  )
  ipcMain.handle('records:team-form', (event) =>
    sentBy(event, runtime.mainWindow) || sentBy(event, runtime.hudWindow)
      ? service.getTeamForm()
      : { status: 'unavailable', byHero: {} }
  )
}
