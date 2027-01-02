import { catalogThumbnail, type CatalogEntry } from '../lib/catalogImage'
import { useState } from 'react'

interface CatalogIconProps {
  entry?: CatalogEntry
  name: string
  decorative?: boolean
  fallback?: string
}

// A missing CDN image must occupy exactly the same slot as a loaded icon.
export function CatalogIcon({ entry, name, decorative = true, fallback }: CatalogIconProps) {
  const src = catalogThumbnail(entry)
  const [failedUrl, setFailedUrl] = useState<string>()
  return src && failedUrl !== src ? (
    <img
      className="catalog-icon"
      data-augment={entry && 'rarity' in entry ? entry.rarity : undefined}
      loading="lazy"
      width={32}
      height={32}
      src={src}
      alt={decorative ? '' : name}
      onError={() => setFailedUrl(src)}
    />
  ) : (
    <i
      className="catalog-icon"
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : name}
      title={name}
    >
      {fallback || name.slice(0, 1)}
    </i>
  )
}
