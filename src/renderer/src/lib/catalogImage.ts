import type { AugmentMeta, HeroMeta, ItemMeta } from '@shared/types'

// Keep only URLs in the renderer bundle. Chromium decodes individual files on demand.
const images = import.meta.glob<string>('../assets/catalog/*/*.webp', {
  eager: true,
  import: 'default',
  query: '?url&no-inline'
})

type CatalogEntry = HeroMeta | AugmentMeta | ItemMeta

export function augmentImage(id: string, fallback?: string): string {
  return images[`../assets/catalog/augments/${id}.webp`] ?? fallback ?? ''
}

// Numeric IDs overlap between the three catalogs. A future ID keeps its upstream
// URL until its art is bundled. Never replace URLs used by the OCR or sync code.
export function catalogImage(entry: CatalogEntry | undefined): string {
  if (!entry) return ''
  if ('avatarUrl' in entry) {
    return images[`../assets/catalog/heroes/${entry.id}.webp`] ?? entry.avatarUrl
  }
  if ('rarity' in entry) return augmentImage(entry.id, entry.iconUrl)
  return images[`../assets/catalog/items/${entry.id}.webp`] ?? entry.iconUrl
}
