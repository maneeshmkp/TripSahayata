"use client"

import { ChevronLeft, ChevronRight, Building2, Compass, Landmark, List, Map, MapPin, Plane, Search, Utensils, X } from "lucide-react"
import { tpButtonClass } from "../ui/buttonStyles"
import { useI18n } from "../../context/I18nContext"
import { fill } from "../../i18n/translate.js"

const KINDS = [
  { id: "destinations", labelKey: "discovery.destinations", icon: MapPin },
  { id: "hotels", labelKey: "navigation.hotels", icon: Building2 },
  { id: "activities", labelKey: "discovery.experiences", icon: Compass },
  { id: "restaurants", labelKey: "navigation.restaurants", icon: Utensils },
  { id: "attractions", labelKey: "discovery.attractions", icon: Landmark },
  { id: "flights", labelKey: "navigation.flights", icon: Plane },
]

const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"

export function DiscoverySearchBar({ value, onChange, onSubmit, onClear, pending }) {
  const { t } = useI18n()
  return (
    <form
      role="search"
      className="tp-card flex flex-col gap-2 p-2 sm:flex-row sm:items-center sm:rounded-full sm:p-1.5"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <label className="sr-only" htmlFor="discovery-q">
        {t("discovery.where")}
      </label>
      <div className="relative flex min-w-0 flex-1 items-center">
        <Search className="pointer-events-none absolute left-4 h-5 w-5 text-muted-foreground" aria-hidden />
        <input
          id="discovery-q"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t("discovery.placePlaceholder")}
          autoComplete="off"
          className="h-12 w-full min-w-0 rounded-full bg-transparent pl-12 pr-12 text-base text-foreground placeholder:text-[hsl(var(--placeholder))] focus:outline-none"
        />
        {value ? (
          <button
            type="button"
            onClick={onClear}
            aria-label={t("discovery.clear")}
            className={`absolute right-1 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground ${FOCUS}`}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </div>
      <button type="submit" disabled={pending} className={tpButtonClass({ size: "lg", className: "rounded-full sm:min-w-[8rem]" })}>
        {pending ? t("navigation.searching") : t("navigation.search")}
      </button>
    </form>
  )
}

export function DiscoveryKindBar({ kind, onChange }) {
  const { t } = useI18n()
  return (
    <div className="no-scrollbar -mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist" aria-label={t("discovery.searchType")}>
      {KINDS.map((item) => {
        const Icon = item.icon
        const active = kind === item.id
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-[0.9375rem] font-medium ${FOCUS} ${
              active ? "border-primary bg-primary text-[#062810]" : "border-border bg-card text-foreground hover:border-foreground/30"
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {t(item.labelKey)}
          </button>
        )
      })}
    </div>
  )
}

export function DiscoveryViewSwitch({ view, onChange }) {
  const { t } = useI18n()
  const options = [
    { id: "list", label: t("discovery.list"), icon: List },
    { id: "map", label: t("discovery.map"), icon: Map },
  ]
  return (
    <div className="inline-flex rounded-xl border border-border bg-card p-1" role="group" aria-label={t("discovery.resultView")}>
      {options.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          aria-pressed={view === id}
          className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm ${FOCUS} ${
            view === id ? "bg-muted font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground"
          }`}
        >
          <Icon className="h-4 w-4" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  )
}

export function DiscoverySort({ value, options = ["default"], onChange }) {
  const { t } = useI18n()
  return (
    <label className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
      {t("discovery.sortBy")}
      <select
        value={options.includes(value) ? value : "default"}
        onChange={(event) => onChange(event.target.value)}
        className={`min-h-11 rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground ${FOCUS}`}
      >
        {options.includes("default") ? <option value="default">{t("discovery.relevance")}</option> : null}
        {options.includes("rating") ? <option value="rating">{t("discovery.ratingSort")}</option> : null}
        {options.includes("price") ? <option value="price">{t("discovery.providerPrice")}</option> : null}
      </select>
    </label>
  )
}

export function DiscoveryPagination({ page, hasMore, onPage }) {
  const { t } = useI18n()
  return (
    <nav className="flex items-center justify-between gap-3" aria-label={t("discovery.resultPages")}>
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={tpButtonClass({ variant: "secondary" })}>
        <ChevronLeft className="h-4 w-4" aria-hidden />
        {t("discovery.previous")}
      </button>
      <span className="text-sm text-muted-foreground">{fill(t("discovery.page"), { page })}</span>
      <button type="button" disabled={!hasMore} onClick={() => onPage(page + 1)} className={tpButtonClass({ variant: "secondary" })}>
        {t("discovery.next")}
        <ChevronRight className="h-4 w-4" aria-hidden />
      </button>
    </nav>
  )
}
