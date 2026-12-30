"use client"

import { useEffect, useState } from "react"
import { Ticket, Plus } from "lucide-react"
import { useBookings } from "../hooks/useBookings"
import { useToast } from "../hooks/useToast"
import Toast from "../components/Toast"
import BookingDashboard from "../components/bookings/BookingDashboard"
import BookingSearch from "../components/bookings/BookingSearch"
import BookingFilters from "../components/bookings/BookingFilters"
import BookingCard from "../components/bookings/BookingCard"
import BookingForm from "../components/bookings/BookingForm"
import UpcomingBookings from "../components/bookings/UpcomingBookings"
import { bookingAPI } from "../services/api"
import { useSearchParams } from "react-router-dom"
import { AppPage, PageHeader, TpButton, StatPill } from "../components/ui"
import { useI18n } from "../context/I18nContext"
import { subscribeDomainEvents } from "../services/notificationSocket"

export default function BookingsHub() {
  const { toasts, showSuccess, showError, removeToast } = useToast()
  const { t } = useI18n()
  const [search, setSearch] = useState("")
  const [upcoming, setUpcoming] = useState([])
  const [searchParams, setSearchParams] = useSearchParams()
  const [formOpen, setFormOpen] = useState(searchParams.get("add") === "1")

  const {
    items,
    dashboard,
    loading,
    saving,
    error,
    filters,
    load,
    createBooking,
    deleteBooking,
    search: runSearch,
    setFilters,
  } = useBookings({ enabled: true })

  useEffect(() => {
    bookingAPI.upcoming({ days: 14 }).then((res) => setUpcoming(res.data?.data?.items || []))
  }, [items])

  useEffect(() => {
    return subscribeDomainEvents((message) => {
      if (/Booking/i.test(String(message?.eventName || ""))) load()
    })
  }, [load])

  useEffect(() => {
    if (searchParams.get("add") === "1") {
      setFormOpen(true)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const handleFilter = (patch) => {
    const next = { ...filters, ...patch }
    setFilters(next)
    load(next)
  }

  return (
    <AppPage>
      {toasts.map((toast) => (
        <Toast key={toast.id} type={toast.type} message={toast.message} onClose={() => removeToast(toast.id)} />
      ))}

      <PageHeader
        eyebrow={t("bookings.eyebrow")}
        title={t("bookings.title")}
        description={t("bookings.description")}
        actions={
          <TpButton type="button" variant="secondary" onClick={() => setFormOpen((v) => !v)}>
            <Plus className="h-4 w-4" aria-hidden />
            {t("bookings.addManual")}
          </TpButton>
        }
      />

      {dashboard ? (
        <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatPill label={t("bookings.upcoming")} value={dashboard.upcoming ?? 0} />
          <StatPill label={t("bookings.pending")} value={dashboard.pending ?? 0} />
          <StatPill label={t("bookings.completed")} value={dashboard.completed ?? 0} />
          <StatPill label={t("bookings.cancelled")} value={dashboard.cancelled ?? 0} />
        </div>
      ) : null}

      <div className="space-y-6">
        <BookingDashboard stats={dashboard} />

        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <BookingSearch
              value={search}
              onChange={setSearch}
              onSubmit={(q) => (q.trim() ? runSearch(q) : load())}
            />
            <BookingFilters filters={filters} onChange={handleFilter} />

            {formOpen ? (
              <div className="rounded-2xl border border-[color:var(--tp-border)] p-4 bg-[color:var(--tp-surface)] shadow-[var(--tp-shadow-subtle)]">
                <p className="text-sm font-semibold mb-3 flex items-center gap-2">
                  <Ticket className="h-4 w-4 text-[color:var(--tp-ocean)]" aria-hidden />
                  {t("bookings.manualImport")}
                </p>
                <BookingForm
                  saving={saving}
                  onSubmit={async (payload) => {
                    try {
                      if (!payload.tripId) {
                        showError(t("bookings.selectTrip"))
                        return
                      }
                      await createBooking(payload)
                      showSuccess(t("bookings.saved"))
                      setFormOpen(false)
                    } catch {
                      showError(t("bookings.saveError"))
                    }
                  }}
                  onCancel={() => setFormOpen(false)}
                />
              </div>
            ) : null}

            {loading ? (
              <p className="text-sm text-muted-foreground" role="status">{t("bookings.loading")}</p>
            ) : items.length ? (
              <div className="grid sm:grid-cols-2 gap-3">
                {items.map((b) => (
                  <BookingCard
                    key={b.id}
                    booking={b}
                    onDelete={(x) => {
                      if (window.confirm(t("bookings.deleteConfirm"))) deleteBooking(x.id)
                    }}
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-2xl border border-dashed border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] px-4 py-8 text-sm text-muted-foreground">
                Bookings made through TravelPlan appear here automatically. Reservations made on another website can be added with “Add a booking manually.”
              </p>
            )}
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
          </div>

          <aside className="rounded-2xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] p-5 h-fit shadow-[var(--tp-shadow-subtle)]">
            <h2 className="tp-h3 mb-3">Coming up</h2>
            <UpcomingBookings items={upcoming} />
          </aside>
        </div>
      </div>
    </AppPage>
  )
}
