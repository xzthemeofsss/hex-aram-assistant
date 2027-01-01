import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { HeroDetailGuide } from '../src/shared/types'
import { HeroOverview } from '../src/renderer/src/components/HeroOverview'
import { SpatialCardBadge } from '../src/renderer/src/features/hud/components/SpatialCardBadge'
import {
  PREVIEW_AUGMENT,
  PREVIEW_CANDIDATE
} from '../src/renderer/src/features/settings/components/HudAppearancePreview'
import { sanitizeUserPreferences } from '../src/shared/configSchema'
import { readSeedBundle } from './helpers/regressionFixtures'

describe('simple workspace', () => {
  it('uses the simple view on upgrade and remembers an explicit choice of full view', () => {
    const prefs = sanitizeUserPreferences({
      favoriteHeroIds: ['157'],
      enableCnStatsContribution: false,
      enableAutomaticDiagnostics: false,
      schemaVersion: 9
    })
    expect(prefs.simpleUi).toBe(true)
    expect(sanitizeUserPreferences({ ...prefs, simpleUi: false })).toEqual({
      ...prefs,
      simpleUi: false
    })
    expect(prefs.favoriteHeroIds).toEqual(['157'])
    expect(prefs.enableCnStatsContribution).toBe(false)
    expect(prefs.enableAutomaticDiagnostics).toBe(false)
  })

  it('limits each rarity separately and respects the sample filter for both filter settings', () => {
    const seed = readSeedBundle()
    const guide: HeroDetailGuide = {
      hero: seed.heroes['157'],
      bestSpells: [],
      trapAugments: [],
      augmentPivotBuilds: [],
      situationalItems: [],
      archetypes: [],
      coreBuilds: [{ items: ['3032'], ordered: true, games: 40000, winRate: 0.6, pickRate: 0.15 }],
      augments: ['prismatic', 'gold', 'silver'].flatMap((rarity) =>
        Object.values(seed.augments)
          .filter((a) => a.rarity === rarity)
          .slice(0, 7)
          .map((a, i) => ({
            augmentId: a.id,
            games: i === 6 ? 200 : 40000,
            wins: 100,
            rawWinRate: 0.5,
            smoothedWinRate: 0.5 + i / 100,
            deltaWinRate: i / 100,
            pickShare: 0.1,
            lowSample: i === 6,
            verdict: 'A' as const,
            verdictLabel: '可用'
          }))
      )
    }
    const render = (threshold: 0 | 30000) =>
      renderToStaticMarkup(
        <HeroOverview
          guide={guide}
          augments={seed.augments}
          items={seed.items}
          isFavorite={false}
          minSampleThreshold={threshold}
          onToggleFavorite={vi.fn()}
          onOpenInAugmentDex={vi.fn()}
        />
      )
    for (const threshold of [0, 30000] as const) {
      const html = render(threshold)
      expect(html).toContain('核心出装')
      for (const rarity of ['prismatic', 'gold', 'silver']) {
        const rows = guide.augments
          .filter((a) => seed.augments[a.augmentId]?.rarity === rarity && a.games >= threshold)
          .sort((a, b) => b.smoothedWinRate - a.smoothedWinRate)
        for (const row of rows.slice(0, 5))
          expect(html).toContain('>' + seed.augments[row.augmentId].name + '</span>')
        if (rows[5])
          expect(html).not.toContain('>' + seed.augments[rows[5].augmentId].name + '</span>')
      }
    }
  })

  it('keeps insufficient-sample, reroll and conflict warnings visible without the extra badges', () => {
    const card = renderToStaticMarkup(
      <SpatialCardBadge
        simple
        densityMode="compact"
        opacityMode="solid"
        isBest={false}
        isTrap
        meta={PREVIEW_AUGMENT}
        ev={{
          ...PREVIEW_CANDIDATE,
          lowSampleRelative: true,
          hasConflict: true,
          primaryTag: '机制冲突',
          rerollAction: 'reroll'
        }}
      />
    )
    for (const label of ['低样本', '避坑', '机制冲突', '建议重随', '+2.4 个百分点'])
      expect(card).toContain(label)
    expect(card).not.toContain('爽局质变')
    const detailed = renderToStaticMarkup(
      <SpatialCardBadge
        simple
        densityMode="detailed"
        opacityMode="solid"
        isBest
        isTrap={false}
        meta={PREVIEW_AUGMENT}
        ev={PREVIEW_CANDIDATE}
      />
    )
    expect(detailed).toContain(PREVIEW_CANDIDATE.situationReasons[0])
  })
})
