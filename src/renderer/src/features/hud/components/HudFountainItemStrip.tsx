import { catalogImage } from '@/lib/catalogImage'
import React, { useState } from 'react'
import type { ItemMeta, TacticalAdvice } from '@shared/types'
import { inventoryHasItem, nextBuildStep } from '@shared/hudAdviceProjection'
import { shopItemSearchLabel } from '@shared/shopSearch'

interface HudFountainItemStripProps {
  advice: TacticalAdvice
  items: Record<string, ItemMeta>
  currentItemIds?: readonly string[]
  simple?: boolean
}

function ItemIcon({ item }: { item: ItemMeta }) {
  const [failedIcon, setFailedIcon] = useState('')
  const src = catalogImage(item)
  return src && failedIcon !== src ? (
    <img
      src={src}
      alt={item.name}
      className="h-7 w-7 shrink-0 rounded"
      onError={() => setFailedIcon(src)}
    />
  ) : (
    <span
      className="grid h-7 w-7 shrink-0 place-items-center rounded bg-white/10 text-[11px]"
      aria-label={item.name}
    >
      {item.name.slice(0, 2)}
    </span>
  )
}

export const HudFountainItemStrip: React.FC<HudFountainItemStripProps> = ({
  advice,
  items,
  currentItemIds = [],
  simple
}) => {
  const nextStep = nextBuildStep(advice, currentItemIds, items)
  const nextItem = nextStep ? items[nextStep.itemId] : undefined
  const remainingPlanSteps = advice.dynamicBuildPlan
    .filter((step) => step.itemId !== nextStep?.itemId && Boolean(items[step.itemId]))
    .map((step) =>
      !step.owned && inventoryHasItem(currentItemIds, step.itemId) ? { ...step, owned: true } : step
    )
  // Always prioritize unowned future items + shoe so late-game owned items never crowd out
  // route differences when switching styles.
  const unownedPlanSteps = remainingPlanSteps.filter((step) => !step.owned)
  const ownedPlanSteps = remainingPlanSteps.filter((step) => step.owned)
  const shoeStep =
    advice.recommendedShoe && advice.recommendedShoe.itemId !== nextStep?.itemId
      ? [advice.recommendedShoe]
      : []
  const routeSteps = [...shoeStep, ...unownedPlanSteps, ...ownedPlanSteps]

  const visibleRouteSteps = nextStep ? routeSteps.slice(0, 5) : routeSteps.slice(0, 6)

  return (
    <div
      data-hud-role="fountain-item-strip"
      className="flex min-w-0 items-center gap-2 overflow-hidden"
    >
      {nextStep && nextItem && (
        <div
          data-hud-role="fountain-next-item"
          title={nextStep.reason}
          className={`flex min-w-0 shrink items-center gap-1.5 border-2 px-1 ${
            simple
              ? 'flex-1 border-[#e3b95c] py-0.5 text-[#f1cc7b] bg-[#d6a950]/10'
              : 'rounded border-[#5CF2E5] text-[#5CF2E5]'
          }`}
        >
          {simple ? (
            <ItemIcon item={nextItem} />
          ) : (
            <img
              src={catalogImage(nextItem)}
              alt={nextItem.name}
              className="h-7 w-7 shrink-0 rounded"
            />
          )}
          <span className="min-w-0">
            {simple && (
              <span className="block text-[10px] leading-tight text-[#b9c4be]">
                {nextStep.sourceTag}
              </span>
            )}
            <span
              className={`block truncate font-semibold ${simple ? 'text-[12px]' : 'text-[11px]'}`}
            >
              下件：{nextItem.name}
            </span>
          </span>
        </div>
      )}
      <div
        data-hud-role="fountain-route-icons"
        className="flex min-w-0 shrink-0 items-center gap-1 overflow-hidden"
      >
        {visibleRouteSteps.map((step) => {
          const item = items[step.itemId]
          if (!item) return null

          let emphasis = 'border-white/20'
          if (step.owned) {
            emphasis = 'opacity-45 border-white/15'
          }

          return (
            <span
              key={step.itemId}
              data-item-id={step.itemId}
              title={`${shopItemSearchLabel(item.name)}；${step.reason}`}
              className={`relative shrink-0 rounded border-2 ${emphasis}`}
            >
              {simple ? (
                <ItemIcon item={item} />
              ) : (
                <img src={catalogImage(item)} alt={item.name} className="h-7 w-7 rounded" />
              )}
              {step.owned && (
                <span className="absolute bottom-0 right-0 text-xs text-emerald-200">✓</span>
              )}
            </span>
          )
        })}
      </div>
    </div>
  )
}
