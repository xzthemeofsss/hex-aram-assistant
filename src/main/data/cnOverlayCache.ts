import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { cnRecord, parseCnStatsOverlay } from '@shared/cnStatsSchema'
import type { CnStatsOverlay } from '@shared/cnStatsTypes'
import { MAX_WINDOW } from './cnRecent'

export const CN_OVERLAY_MAX_BYTES = 8 * 1024 * 1024
export type SnapshotSlot = 'legacy' | 'primary' | 'fallback'
export interface CnSnapshot {
  overlay: CnStatsOverlay
  path: string
  etag: string
}
const historySlots = ['window-0', 'window-1', 'window-2'] as const
type CacheSlot = SnapshotSlot | (typeof historySlots)[number]
const bucket = (snapshot: CnStatsOverlay) =>
  Math.floor(Date.parse(snapshot.generatedAt) / (3 * 86_400_000))
const filename = (slot: CacheSlot) => (slot === 'legacy' ? 'cn-overlay' : `cn-overlay-${slot}`)
const digest = (body: string) => createHash('sha256').update(body).digest('hex')

/** Separate endpoint/seed/path keys prevent ETags and old patches leaking across snapshots. */
export class CnOverlayCache {
  constructor(private directory: string) {}
  async load(slot: CacheSlot, endpoint: string, targetPatch: string): Promise<CnSnapshot | null> {
    try {
      const stem = filename(slot),
        metaPath = join(this.directory, `${stem}-meta.json`)
      if ((await stat(metaPath)).size > 2048) return null
      const meta: unknown = JSON.parse(await readFile(metaPath, 'utf8'))
      if (
        !cnRecord(meta) ||
        meta.endpoint !== endpoint ||
        (slot !== 'legacy' && meta.targetPatch !== targetPatch)
      )
        return null
      const path = join(this.directory, `${stem}.json`)
      if ((await stat(path)).size > CN_OVERLAY_MAX_BYTES) return null
      const body = await readFile(path, 'utf8')
      // A crash between the two renames must never pair another endpoint's body with stale metadata.
      if (meta.digest !== undefined ? meta.digest !== digest(body) : slot !== 'legacy') return null
      const overlay = parseCnStatsOverlay(JSON.parse(body))
      if (!overlay) return null
      const remotePath = slot === 'legacy' ? 'latest.json' : `${overlay.patch}/cn-overlay.json`
      if (slot !== 'legacy' && meta.path !== remotePath) return null
      return {
        overlay,
        path: remotePath,
        etag: typeof meta.etag === 'string' && meta.etag.length <= 256 ? meta.etag : ''
      }
    } catch {
      return null /* Optional disk evidence; the embedded prior remains available. */
    }
  }
  async save(
    slot: CacheSlot,
    endpoint: string,
    targetPatch: string,
    snapshot: CnSnapshot,
    allowed: () => boolean
  ): Promise<void> {
    const stem = filename(slot),
      path = join(this.directory, `${stem}.json`),
      meta = join(this.directory, `${stem}-meta.json`)
    await mkdir(this.directory, { recursive: true })
    try {
      const body = JSON.stringify(snapshot.overlay)
      await writeFile(`${path}.tmp`, body)
      await writeFile(
        `${meta}.tmp`,
        JSON.stringify({
          endpoint,
          targetPatch,
          path: snapshot.path,
          etag: snapshot.etag,
          digest: digest(body)
        })
      )
      if (!allowed()) return
      await rename(`${path}.tmp`, path)
      if (!allowed()) return
      await rename(`${meta}.tmp`, meta)
    } finally {
      await Promise.all([path, meta].map((file) => rm(`${file}.tmp`, { force: true })))
    }
  }
  // Keep one compact, anonymous snapshot per three-day bucket. Reads at startup
  // never write to disk and cannot extend the window of an expired checkpoint.
  async checkpoint(
    endpoint: string,
    patch: string,
    current: CnStatsOverlay,
    previous: CnStatsOverlay | null,
    allowed: () => boolean,
    readOnly = false
  ): Promise<CnStatsOverlay | null> {
    const time = Date.parse(current.generatedAt)
    const valid = (o: CnStatsOverlay) =>
      o.patch === patch &&
      o.matchesCount < current.matchesCount &&
      Date.parse(o.generatedAt) < time &&
      time - Date.parse(o.generatedAt) <= MAX_WINDOW
    const candidate = previous && valid(previous) ? previous : current
    const target = historySlots[bucket(candidate) % historySlots.length]
    let oldest: CnStatsOverlay | null = null
    for (const slot of historySlots) {
      if (!allowed()) return null
      let saved = (await this.load(slot, endpoint, patch))?.overlay
      if (
        !readOnly &&
        slot === target &&
        (!saved || bucket(saved) !== bucket(candidate)) &&
        allowed()
      ) {
        const {
          schemaVersion,
          generatedAt,
          matchesCount,
          playerSamples,
          heroes,
          heroAugments,
          heroItems
        } = candidate
        saved = {
          schemaVersion,
          patch,
          generatedAt,
          matchesCount,
          playerSamples,
          heroes,
          heroAugments,
          heroItems,
          heroBoots: {},
          heroAugmentStages: {},
          heroAugmentCombos: {},
          heroSpells: {},
          coreBuilds: {}
        }
        await this.save(
          slot,
          endpoint,
          patch,
          { overlay: saved, path: patch + '/cn-overlay.json', etag: '' },
          allowed
        )
      }
      if (
        saved &&
        valid(saved) &&
        (!oldest || Date.parse(saved.generatedAt) < Date.parse(oldest.generatedAt))
      )
        oldest = saved
    }
    return oldest
  }
  async remove(slot: SnapshotSlot): Promise<void> {
    const stem = filename(slot)
    await Promise.all(
      [`${stem}.json`, `${stem}-meta.json`].map((name) =>
        rm(join(this.directory, name), { force: true })
      )
    )
  }
  async clear(): Promise<void> {
    await Promise.all(
      (['legacy', 'primary', 'fallback', ...historySlots] as const)
        .flatMap((slot) => {
          const stem = filename(slot)
          return [`${stem}.json`, `${stem}-meta.json`].flatMap((name) => [name, `${name}.tmp`])
        })
        .map((name) => rm(join(this.directory, name), { force: true }))
    )
  }
}
