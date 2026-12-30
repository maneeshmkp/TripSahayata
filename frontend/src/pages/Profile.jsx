"use client"
import { useFx } from "../context/FxContext"

import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { Briefcase, Calendar, Camera, Crown, FileText, Globe, Heart, LogOut, Luggage, MapPin, Pencil, Wallet } from "lucide-react"
import { useAuth } from "../context/AuthContext"
import { useAskAi } from "../context/AskAiContext"
import { authAPI, bookingAPI, documentAPI, itineraryAPI, premiumAPI, savedDiscoveryAPI, travelAnalyticsAPI } from "../services/api"
import { PROFILE_RAIL, profileMenuCurrent, userInitials } from "../components/nav/navConfig"
import CopilotDock from "../components/askAi/CopilotDock"
import { DEFAULT_CURRENCY } from "../utils/budgetCalculations"
import { analyticsGlance, memberSinceLabel, premiumSummary, savedTypeCounts, shortDate, signInMethods } from "../utils/profileSummary"
import { validateAvatarFile } from "../utils/avatarUpload"

function ownTrips(rows, userId) {
  if (!userId) return []
  return (rows || []).filter((trip) => {
    const owner = trip?.ownerId?._id || trip?.ownerId
    return owner && String(owner) === String(userId)
  })
}

function profileFromUser(user) {
  const saved = user?.travelProfile || {}
  return {
    location: saved.location || "",
    travelStyle: saved.travelStyle || "",
    budgetPreference: saved.budgetPreference || "",
    pace: saved.pace || "",
    companions: saved.companions || "",
    interests: Array.isArray(saved.interests) ? saved.interests.join(", ") : "",
  }
}

export default function Profile() {
  const { formatDisplay } = useFx()
  const { user, setUser, logout, logoutAll } = useAuth()
  const { open, workspaceMode, profileDock, setProfileDock } = useAskAi()
  const { pathname, hash } = useLocation()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [glance, setGlance] = useState(null)
  const [analyticsMissing, setAnalyticsMissing] = useState(false)
  const [saved, setSaved] = useState(null)
  const [bookings, setBookings] = useState([])
  const [documents, setDocuments] = useState(null)
  const [trips, setTrips] = useState([])
  const [premium, setPremium] = useState(null)
  const [sessions, setSessions] = useState(null)
  const [sessionNote, setSessionNote] = useState("")
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(user?.name || "")
  const [draftProfile, setDraftProfile] = useState(() => profileFromUser(user))
  const [saveError, setSaveError] = useState("")
  const [saving, setSaving] = useState(false)
  const fileRef = useRef(null)
  const [photoFile, setPhotoFile] = useState(null)
  const [photoPreview, setPhotoPreview] = useState("")
  const [photoError, setPhotoError] = useState("")
  const [photoBusy, setPhotoBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const load = () => {
    setLoading(true)
    setError("")
    Promise.allSettled([
      travelAnalyticsAPI.getDashboard(),
      savedDiscoveryAPI.list({ limit: 8 }),
      bookingAPI.upcoming({ days: 90 }),
      documentAPI.stats(),
      itineraryAPI.getAll({ limit: 12 }),
      premiumAPI.status(),
      authAPI.listSessions(),
    ]).then(([analyticsRes, savedRes, bookingRes, documentRes, tripRes, premiumRes, sessionRes]) => {
      const core = [analyticsRes, savedRes, bookingRes, premiumRes]
      setError(core.every((item) => item.status === "rejected") ? "We couldn't load your profile right now." : "")
      setAnalyticsMissing(analyticsRes.status === "rejected")
      setGlance(analyticsRes.status === "fulfilled" ? analyticsGlance(analyticsRes.value.data?.data) : null)
      if (savedRes.status === "fulfilled") {
        const data = savedRes.value.data?.data || {}
        const items = data.items || []
        const total = Number(data.total) || 0
        setSaved({ total, items, counts: items.length === total ? savedTypeCounts(items) : {} })
      } else {
        setSaved(null)
      }
      const upcoming = bookingRes.status === "fulfilled" ? bookingRes.value.data?.data?.items || [] : []
      setBookings(upcoming.slice(0, 3))
      setDocuments(documentRes.status === "fulfilled" ? documentRes.value.data?.data || null : null)
      const rows = tripRes.status === "fulfilled" ? tripRes.value.data?.data || [] : []
      setTrips(ownTrips(rows, user?.id).slice(0, 3))
      setPremium(premiumRes.status === "fulfilled" ? premiumSummary(premiumRes.value.data?.data) : null)
      setSessions(sessionRes.status === "fulfilled" ? sessionRes.value.data?.data?.sessions || [] : null)
      setLoading(false)
    })
  }

  useEffect(() => {
    load()
    // The signed-in user id is stable for this page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  useEffect(() => {
    if (loading || !hash) return undefined
    document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" })
    return undefined
  }, [loading, hash])

  const since = memberSinceLabel(user?.createdAt)
  const methods = signInMethods(user)
  const location = user?.travelProfile?.location || ""
  const currency = glance?.currency || DEFAULT_CURRENCY
  const savedTotal = saved?.total ?? 0
  const tripCount = glance ? glance.trips : analyticsMissing ? null : 0
  const hasPreferences = Boolean(
    user?.travelProfile &&
      Object.values(user.travelProfile).some((value) => (Array.isArray(value) ? value.length : String(value || "").trim())),
  )

  const closePhoto = useCallback(() => {
    setPhotoPreview((current) => {
      if (current) URL.revokeObjectURL(current)
      return ""
    })
    setPhotoFile(null)
    setPhotoError("")
    setConfirmRemove(false)
  }, [])

  useEffect(() => {
    if (!photoPreview && !confirmRemove) return undefined
    const onKey = (event) => {
      if (event.key === "Escape" && !photoBusy) closePhoto()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [photoPreview, confirmRemove, photoBusy, closePhoto])

  function choosePhoto(event) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    const message = validateAvatarFile(file)
    if (message) {
      setPhotoError(message)
      return
    }
    if (photoPreview) URL.revokeObjectURL(photoPreview)
    setPhotoError("")
    setPhotoFile(file)
    setPhotoPreview(URL.createObjectURL(file))
  }

  async function savePhoto() {
    if (!photoFile) return
    setPhotoBusy(true)
    setPhotoError("")
    try {
      const res = await authAPI.uploadAvatar(photoFile)
      if (res.data?.user) setUser(res.data.user)
      closePhoto()
    } catch (err) {
      setPhotoError(err.response?.data?.message || "We couldn't update your profile photo. Please try again.")
    } finally {
      setPhotoBusy(false)
    }
  }

  async function removePhoto() {
    setPhotoBusy(true)
    setPhotoError("")
    try {
      const res = await authAPI.deleteAvatar()
      if (res.data?.user) setUser(res.data.user)
      closePhoto()
    } catch (err) {
      setPhotoError(err.response?.data?.message || "We couldn't update your profile photo. Please try again.")
    } finally {
      setPhotoBusy(false)
    }
  }

  async function saveProfile(event) {
    event.preventDefault()
    setSaving(true)
    setSaveError("")
    try {
      const res = await authAPI.updateProfile({
        name: draftName,
        travelProfile: {
          ...draftProfile,
          interests: draftProfile.interests.split(",").map((item) => item.trim()).filter(Boolean),
        },
      })
      const next = res.data?.user
      if (next) setUser(next)
      setEditing(false)
    } catch {
      setSaveError("We couldn't save your profile.")
    } finally {
      setSaving(false)
    }
  }

  async function revokeSession(id) {
    setSessionNote("")
    try {
      await authAPI.revokeSession(id)
      setSessions((current) => (current || []).filter((row) => String(row.id) !== String(id)))
    } catch {
      setSessionNote("We couldn't sign out that device.")
    }
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[color:var(--tp-page)]">
      <div className={`mx-auto flex w-full max-w-[1480px] items-start gap-5 px-4 py-6 lg:px-6 ${profileDock && !open && workspaceMode !== "full" ? "xl:pr-[416px]" : ""}`}>
        <aside className="sticky top-20 hidden w-[212px] shrink-0 self-start lg:block">
          <nav aria-label="Profile" className="rounded-2xl border border-[#ece7df] bg-white p-2 shadow-sm">
            {PROFILE_RAIL.map((item) => {
              const Icon = item.icon
              const current = profileMenuCurrent(pathname, hash, item.href)
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  aria-current={current ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d] ${
                    current ? "bg-[#e8eefc] font-semibold text-[#0b3b24]" : "text-[#667085] hover:bg-[#f7f5f1]"
                  }`}
                >
                  {Icon ? <Icon className="h-4 w-4" aria-hidden /> : null}
                  {item.name}
                </Link>
              )
            })}
            <div className="my-2 border-t border-[#eeeae4]" />
            <button
              type="button"
              onClick={() => logout()}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              Log out
            </button>
          </nav>
        </aside>

        <div className="min-w-0 flex-1 space-y-8">
          <nav aria-label="Profile" className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
            {PROFILE_RAIL.map((item) => {
              const Icon = item.icon
              const current = profileMenuCurrent(pathname, hash, item.href)
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  aria-current={current ? "page" : undefined}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] ${
                    current ? "bg-[color:var(--tp-blue)]/10 text-foreground ring-1 ring-[color:var(--tp-blue)]/30" : "text-muted-foreground hover:bg-card"
                  }`}
                >
                  {Icon ? <Icon className="h-4 w-4" aria-hidden /> : null}
                  {item.name}
                </Link>
              )
            })}
            <button
              type="button"
              onClick={() => logout()}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium text-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-700"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              Log out
            </button>
          </nav>

          {error ? (
            <div className="rounded-2xl border border-[color:var(--tp-border)] bg-card p-5" role="alert">
              <p className="font-semibold">{error}</p>
              <button type="button" onClick={load} className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810]">
                Try again
              </button>
            </div>
          ) : null}

          <section>
            <div className="flex items-start gap-4">
              <div className="relative h-[84px] w-[84px] shrink-0">
                {user?.avatarUrl ? (
                  <img src={user.avatarUrl} alt="" className="h-[84px] w-[84px] rounded-full object-cover" />
                ) : (
                  <span className="flex h-[84px] w-[84px] items-center justify-center rounded-full bg-[#0b3b24] text-lg font-semibold text-white" aria-hidden>
                    {userInitials(user)}
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Change profile photo"
                  onClick={() => fileRef.current?.click()}
                  className="absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-full border border-[#e6e8ee] bg-white text-[#344054] shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d] focus-visible:ring-offset-2"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden />
                </button>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={choosePhoto} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#98a2b3]">My profile</p>
                    <h1 className="truncate font-heading text-4xl font-semibold tracking-tight text-[#0b3b24]">{user?.name || "Traveler"}</h1>
                    {user?.email ? <p className="truncate text-sm text-[#667085]">{user.email}</p> : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftName(user?.name || "")
                      setDraftProfile(profileFromUser(user))
                      setSaveError("")
                      setEditing(true)
                    }}
                    className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-[#e6e8ee] bg-white px-4 text-sm font-semibold text-[#344054] shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]"
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                    Edit profile
                  </button>
                </div>
                <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[#667085]">
                  {since ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5" aria-hidden />
                      Joined {since}
                    </span>
                  ) : null}
                  {location ? (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" aria-hidden />
                      {location}
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1.5">
                    <Crown className="h-3.5 w-3.5 text-amber-500" aria-hidden />
                    {premium?.active ? (premium.trialing ? "Premium trial" : "Premium") : "Free Plan"}
                    {premium?.active ? null : (
                      <Link to="/premium" className="font-semibold text-[#14532d] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]">
                        Upgrade
                      </Link>
                    )}
                  </span>
                </p>
                {user?.hasUploadedAvatar ? (
                  <button
                    type="button"
                    aria-label="Remove profile photo"
                    onClick={() => {
                      setPhotoError("")
                      setConfirmRemove(true)
                    }}
                    className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-[#14532d] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]"
                  >
                    Remove photo
                  </button>
                ) : null}
              </div>
            </div>
            {photoError && !photoPreview && !confirmRemove ? (
              <p className="mt-3 text-sm text-red-700" role="alert">{photoError}</p>
            ) : null}
          </section>

          <section id="preferences" className="relative overflow-hidden rounded-2xl border border-[#e3edf6] bg-[#f3f8fc] px-6 py-5">
            <div className="relative z-10 max-w-md">
              <h2 className="font-heading text-[1.7rem] font-semibold italic text-[#0b3b24]">Travel profile</h2>
              <p className="mt-1 text-sm text-[#667085]">Tell us more about your travel style to get better recommendations.</p>
              <button
                type="button"
                onClick={() => {
                  setDraftName(user?.name || "")
                  setDraftProfile(profileFromUser(user))
                  setEditing(true)
                }}
                className="mt-4 inline-flex min-h-10 items-center rounded-full bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d] focus-visible:ring-offset-2"
              >
                {hasPreferences ? "Edit travel preferences" : "Add travel preferences"} →
              </button>
            </div>
            <LandscapeArt />
          </section>

          <section aria-busy={loading}>
            <h2 className="font-heading text-2xl font-semibold text-[#0b3b24]">Travel at a glance</h2>
            <p className="text-sm text-[#667085]">Your travel journey in numbers</p>
            {loading ? (
              <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-5" aria-hidden>
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />
                ))}
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-5">
                <Glance icon={Briefcase} to="/itineraries" label="Total trips" value={tripCount ?? "—"} />
                <Glance icon={Globe} to="/analytics" label="Countries visited" value={glance ? glance.countries : "—"} />
                <Glance icon={Calendar} to="/analytics" label="Travel days" value={glance ? glance.days : "—"} />
                <Glance icon={Wallet} to="/analytics" label="Total spent" value={glance ? formatDisplay(glance.spent ?? 0, currency).label : "—"} />
                <Glance icon={Heart} to="/profile#saved" label="Saved places" value={saved ? savedTotal : "—"} />
              </div>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="My recent trips" action="View all" to="/itineraries">
              {trips.length ? (
                <ul className="space-y-3">
                  {trips.map((trip) => (
                    <li key={trip._id || trip.id}>
                      <Link to={`/itineraries/${trip._id || trip.id}`} className="block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)]">
                        <p className="font-semibold">{trip.title || trip.destination || "Trip"}</p>
                        <p className="text-sm text-muted-foreground">
                          {[trip.destination, trip.numberOfNights ? `${trip.numberOfNights} nights` : ""].filter(Boolean).join(" · ")}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty icon={Luggage} title="No trips yet" detail="Start planning your first journey to see your trips here." action="Plan your first trip" to="/ai-itinerary" />
              )}
            </Card>

            <Card id="saved" title="Saved places" action="View all" to="/discover">
              {saved && savedTotal > 0 ? (
                <ul className="space-y-2">
                  {saved.items.slice(0, 4).map((item) => (
                    <li key={item.id} className="text-sm">
                      <span className="font-semibold">{item.name || item.title || "Saved place"}</span>
                      {item.type ? <span className="text-muted-foreground"> · {item.type}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty icon={Heart} title="No saved places yet" detail="Save hotels, activities, restaurants and more while exploring." action="Explore destinations" to="/discover" />
              )}
            </Card>

            <Card title="Travel documents" action="View all" to="/documents">
              {documents && documents.total > 0 ? (
                <p className="text-sm text-muted-foreground">{documents.total} documents in your vault.</p>
              ) : (
                <Empty icon={FileText} title="No documents yet" detail="Store your tickets, visas, itineraries and other travel documents." action="Upload a document" to="/documents" />
              )}
            </Card>

            <Card title="Upcoming bookings" action="View all" to="/bookings">
              {bookings.length ? (
                <ul className="space-y-3">
                  {bookings.map((booking) => (
                    <li key={booking.id}>
                      <Link to={`/bookings/${booking.id}`} className="block text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)]">
                        <span className="font-semibold capitalize">{booking.bookingType || "Booking"}</span>
                        <span className="text-muted-foreground"> · {booking.status || "pending"}</span>
                        <span className="block text-muted-foreground">
                          {[booking.locationName, shortDate(booking.primaryDate)].filter(Boolean).join(" · ")}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty icon={Calendar} title="No upcoming bookings" detail="Your flight, hotel and activity bookings will appear here." action="Explore travel ideas" to="/discover" />
              )}
            </Card>
          </div>

          <section id="security" className="rounded-[1.5rem] border border-[color:var(--tp-border)] bg-card p-5">
            <h2 className="font-heading text-xl">Account & security</h2>
            {user?.email ? <p className="mt-2 text-sm text-muted-foreground">{user.email}</p> : null}
            {methods.length ? <p className="text-sm text-muted-foreground">Sign-in: {methods.join(" · ")}</p> : null}
            {methods.includes("Email and password") ? (
              <Link to="/forgot-password" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tp-blue)]">
                Reset password
              </Link>
            ) : null}
            {sessions ? (
              <ul className="mt-3 space-y-2">
                {sessions.map((session) => (
                  <li key={session.id} className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      {session.deviceName || "Signed-in device"}
                      {session.current ? " · This device" : ""}
                    </span>
                    {session.current ? null : (
                      <button type="button" onClick={() => revokeSession(session.id)} className="min-h-11 text-sm font-semibold text-[color:var(--tp-blue)]">
                        Sign out
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            {sessionNote ? <p className="mt-2 text-sm text-muted-foreground">{sessionNote}</p> : null}
            <button type="button" onClick={() => logoutAll()} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-red-700">
              Log out of all devices
            </button>
            <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
              <Link to="/notifications" className="text-[color:var(--tp-blue)]">Notifications</Link>
              <Link to="/calendar-settings" className="text-[color:var(--tp-blue)]">Calendar sync</Link>
              <Link to="/offline-settings" className="text-[color:var(--tp-blue)]">Offline settings</Link>
              <Link to="/premium" className="text-[color:var(--tp-blue)]">{premium?.active ? "Manage Premium" : "Explore Premium"}</Link>
            </div>
          </section>
        </div>
        {profileDock && !open && workspaceMode !== "full" ? (
          <aside className="fixed bottom-0 right-0 top-16 z-30 hidden w-[400px] border-l border-[#ece7df] bg-white xl:block">
            <CopilotDock onClose={() => setProfileDock(false)} className="h-full" />
          </aside>
        ) : null}
      </div>

      {photoPreview ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => { if (!photoBusy) closePhoto() }}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="photo-preview-title"
            className="w-full max-w-sm rounded-2xl bg-card p-5 shadow-lg"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="photo-preview-title" className="font-heading text-2xl">Change photo</h2>
            <img src={photoPreview} alt="Selected profile photo preview" className="mx-auto mt-4 h-40 w-40 rounded-full object-cover" />
            {photoBusy ? <p className="mt-3 text-sm text-muted-foreground" role="status">Uploading photo</p> : null}
            {photoError ? <p className="mt-3 text-sm text-red-700" role="alert">{photoError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={closePhoto} disabled={photoBusy} className="min-h-11 rounded-xl px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)]">
                Cancel
              </button>
              <button type="button" onClick={savePhoto} disabled={photoBusy} className="min-h-11 rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] disabled:opacity-60">
                {photoBusy ? "Saving photo" : "Save photo"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmRemove ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div role="dialog" aria-modal="true" aria-labelledby="remove-photo-title" className="w-full max-w-sm rounded-2xl bg-card p-5 shadow-lg">
            <h2 id="remove-photo-title" className="font-heading text-2xl">Remove photo</h2>
            <p className="mt-2 text-sm text-muted-foreground">Your uploaded photo will be deleted. Your sign-in picture or initials will show instead.</p>
            {photoBusy ? <p className="mt-3 text-sm text-muted-foreground" role="status">Removing photo</p> : null}
            {photoError ? <p className="mt-3 text-sm text-red-700" role="alert">{photoError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={closePhoto} disabled={photoBusy} className="min-h-11 rounded-xl px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)]">
                Cancel
              </button>
              <button type="button" aria-label="Remove profile photo" onClick={removePhoto} disabled={photoBusy} className="min-h-11 rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] disabled:opacity-60">
                Remove photo
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {editing ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <form onSubmit={saveProfile} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-card p-5 shadow-lg" aria-labelledby="edit-profile-title">
            <h2 id="edit-profile-title" className="font-heading text-2xl">Edit profile</h2>
            <label className="mt-4 block text-sm font-semibold">
              Name
              <input value={draftName} onChange={(e) => setDraftName(e.target.value)} required minLength={2} maxLength={80} className="mt-1 w-full rounded-xl border border-[color:var(--tp-border)] bg-background px-3 py-2" />
            </label>
            {[
              ["location", "Location"],
              ["travelStyle", "Travel style"],
              ["budgetPreference", "Budget preference"],
              ["pace", "Trip pace"],
              ["companions", "Who you travel with"],
              ["interests", "Interests, separated by commas"],
            ].map(([key, label]) => (
              <label key={key} className="mt-3 block text-sm font-semibold">
                {label}
                <input
                  value={draftProfile[key]}
                  onChange={(e) => setDraftProfile((current) => ({ ...current, [key]: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-[color:var(--tp-border)] bg-background px-3 py-2"
                />
              </label>
            ))}
            {saveError ? <p className="mt-3 text-sm text-red-700" role="alert">{saveError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(false)} className="min-h-11 rounded-xl px-4 text-sm font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="min-h-11 rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] disabled:opacity-60">
                {saving ? "Saving" : "Save"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}

function Glance({ icon: Icon, to, label, value }) {
  return (
    <Link to={to} className="rounded-2xl border border-[#ece7df] bg-white px-4 py-4 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]">
      <Icon className="h-5 w-5 text-[#98a2b3]" aria-hidden />
      <p className="mt-3 font-heading text-[1.7rem] font-semibold leading-none text-[#0b3b24]">{value}</p>
      <p className="mt-2 text-sm text-[#667085]">{label}</p>
    </Link>
  )
}

function Card({ id, title, action, to, children }) {
  return (
    <section id={id} className="rounded-2xl border border-[#ece7df] bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-heading text-lg font-semibold text-[#0b3b24]">{title}</h2>
        <Link to={to} className="text-sm font-semibold text-[#14532d]">{action} →</Link>
      </div>
      {children}
    </section>
  )
}

function Empty({ icon: Icon, title, detail, action, to }) {
  return (
    <div className="rounded-2xl border border-dashed border-[#e4e7ec] bg-[#fafafa] px-4 py-8 text-center">
      <Icon className="mx-auto h-6 w-6 text-[#98a2b3]" aria-hidden />
      <p className="mt-3 font-semibold text-[#0b3b24]">{title}</p>
      <p className="mx-auto mt-1 max-w-xs text-sm text-[#667085]">{detail}</p>
      <Link to={to} className="mt-4 inline-flex min-h-10 items-center rounded-full bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]">
        {action}
      </Link>
    </div>
  )
}

function LandscapeArt() {
  return (
    <img
      src="/images/travel-profile-landscape.jpg"
      alt=""
      className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-[52%] object-cover object-center sm:block [mask-image:linear-gradient(to_right,transparent,black_28%)]"
    />
  )
}
