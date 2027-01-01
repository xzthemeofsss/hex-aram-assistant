import { registerDataAndGameplayIpc } from './registerDataAndGameIpc'
import { registerSystemAndPrefsIpc } from './registerSystemAndPrefsIpc'
import { registerCnStatsIpc } from './registerCnStatsIpc'
import { registerDiagnosticReportsIpc } from './registerDiagnosticReportsIpc'
import { registerExperimentalIpc } from './registerExperimentalIpc'
import { registerMatchRecordsIpc } from './registerMatchRecordsIpc'

export function registerIpcHandlers(): void {
  registerDataAndGameplayIpc()
  registerSystemAndPrefsIpc()
  registerCnStatsIpc()
  registerDiagnosticReportsIpc()
  registerExperimentalIpc()
  registerMatchRecordsIpc()
}
