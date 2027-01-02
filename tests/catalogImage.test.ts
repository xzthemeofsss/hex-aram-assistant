import { describe, expect, it } from 'vitest'
import { catalogImage, augmentImage, catalogThumbnail } from '../src/renderer/src/lib/catalogImage'
import { readSeedBundle } from './helpers/regressionFixtures'

const seed = readSeedBundle()

describe('catalog image packaging', () => {
  it.each(['heroes', 'items', 'augments'] as const)(
    'covers every seeded %s entry without a network request',
    (group) => {
      for (const entry of Object.values(seed[group])) {
        const url = catalogImage(entry)
        expect(url).toContain('/' + group + '/' + entry.id + '.webp')
        expect(url).not.toMatch(/^https?:/)
      }
    }
  )

  it('keeps the dedicated desktop glyphs separate from item art and the full-size icons', () => {
    for (const entry of Object.values(seed.augments)) {
      const thumbnail = catalogThumbnail(entry)
      // 惊惧 only has one large asset in both catalogs.
      if (entry.id === '2065') expect(thumbnail).toBe(catalogImage(entry))
      else expect(thumbnail).toContain('/augment-list/' + entry.id + '.png')
    }
    expect(catalogThumbnail(seed.items['1001'])).toBe(catalogImage(seed.items['1001']))
    expect(catalogThumbnail(seed.heroes['157'])).toBe(catalogImage(seed.heroes['157']))
    expect(catalogThumbnail(undefined)).toBe('')
  })

  it('disambiguates item and augment IDs and keeps the original sync metadata', () => {
    const item = seed.items['1001']
    const original = item.iconUrl
    const augment = seed.augments[item.id]
    expect(catalogImage(item)).not.toBe(catalogImage(augment))
    expect(augmentImage(item.id)).toBe(catalogImage(augment))
    expect(item.iconUrl).toBe(original)
    expect(original).toMatch(/^https:/)
  })

  it('keeps a new entry usable and lets callers fall back to text without a URL', () => {
    const remote = 'https://example.test/new.webp'
    expect(catalogImage({ ...seed.heroes['157'], id: '999999', avatarUrl: remote })).toBe(remote)
    expect(catalogImage({ ...seed.items['1001'], id: '999999', iconUrl: remote })).toBe(remote)
    expect(catalogThumbnail({ ...seed.augments['3048'], id: '999999', iconUrl: remote })).toBe(
      remote
    )
    expect(augmentImage('999999', remote)).toBe(remote)
    expect(augmentImage('999999')).toBe('')
    expect(catalogImage(undefined)).toBe('')
    expect(catalogImage({ ...seed.heroes['157'], avatarUrl: '' })).toContain('/heroes/157.webp')
  })
})
