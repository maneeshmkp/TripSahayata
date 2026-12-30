"use client"

import { SearchX } from "lucide-react"
import EmptyTravelState from "../ui/EmptyTravelState"
import ErrorState from "../ui/ErrorState"
import Skeleton from "../ui/Skeleton"
import { useI18n } from "../../context/I18nContext"

export function DiscoverySkeleton() {
  const { t } = useI18n()
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" role="status" aria-live="polite">
      <span className="sr-only">{t("discovery.searching")}</span>
      {[0, 1, 2, 3].map((key) => (
        <div key={key} className="tp-card flex flex-col overflow-hidden sm:flex-row" aria-hidden>
          <div className="tp-skeleton h-44 w-full rounded-none sm:h-auto sm:min-h-[11rem] sm:w-48" />
          <div className="flex-1 space-y-2.5 p-4">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-1/3" />
            <div className="flex gap-2 pt-3">
              <Skeleton className="h-11 w-28" />
              <Skeleton className="h-11 w-20" />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function DiscoveryEmpty({ message, onClear, onBrowse }) {
  const { t } = useI18n()
  return (
    <EmptyTravelState
      icon={SearchX}
      title={t("discovery.noMatches")}
      description={message || t("discovery.empty")}
      actionLabel={onBrowse ? t("discovery.explorePopular") : undefined}
      onAction={onBrowse}
      secondaryLabel={onClear ? t("discovery.clear") : undefined}
      onSecondary={onClear}
    />
  )
}

export function DiscoveryError({ message, onRetry }) {
  const { t } = useI18n()
  const unavailable = t("discovery.unavailable")
  return (
    <ErrorState
      title={unavailable}
      message={message && message !== unavailable ? message : t("discovery.retry")}
      onRetry={onRetry}
    />
  )
}
