import { useState } from 'react'

interface CatalogIconProps {
  src?: string
  name: string
  decorative?: boolean
}

// A missing CDN image must occupy exactly the same slot as a loaded icon.
export function CatalogIcon({ src, name, decorative = true }: CatalogIconProps) {
  const [failedUrl, setFailedUrl] = useState<string>()
  return src && failedUrl !== src ? (
    <img
      className="catalog-icon"
      loading="lazy"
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
      {name.slice(0, 1)}
    </i>
  )
}
