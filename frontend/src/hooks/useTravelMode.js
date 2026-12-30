import { useCallback, useEffect, useRef, useState } from "react"
import { itineraryAPI } from "../services/api"
import { subscribeDomainEvents } from "../services/notificationSocket"
import { useNotificationRealtime } from "../context/NotificationRealtimeContext"
import { deviceTimeZone, isRelevantDomainEvent } from "../utils/travelMode"

const EVENT_DEBOUNCE_MS = 1500
const VISIBLE_REFRESH_MS = 2 * 60_000

/**
 * Travel Mode read model with realtime refresh.
 * Reuses the shared notification socket; no extra connection per widget.
 * Owned once per trip workspace; `poll` is on only while the Travel tab is open.
 */
export function useTravelMode(tripId, { enabled = true, poll = true } = {}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(Boolean(enabled))
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState("")
  const debounceRef = useRef(null)
  const inFlightRef = useRef(false)
  const { notifications } = useNotificationRealtime()
  const latestNotificationId = notifications?.[0]?.id || null
  const latestNotificationTrip = notifications?.[0]?.tripId || notifications?.[0]?.trip || null

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!tripId || !enabled || inFlightRef.current) return
      inFlightRef.current = true
      if (silent) setRefreshing(true)
      try {
        const res = await itineraryAPI.getTravelMode(tripId, deviceTimeZone())
        setData(res.data?.data || null)
        setError("")
      } catch (err) {
        const status = err?.response?.status
        if (status === 404) setError("This trip could not be found.")
        else if (status === 403) setError("You do not have access to this trip.")
        else if (status === 429) setError("Travel Mode is refreshing too often. It will update again shortly.")
        else setError("Travel Mode could not be loaded.")
      } finally {
        inFlightRef.current = false
        setLoading(false)
        setRefreshing(false)
      }
    },
    [tripId, enabled],
  )

  const scheduleRefresh = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => load({ silent: true }), EVENT_DEBOUNCE_MS)
  }, [load])

  useEffect(() => {
    setData(null)
    setError("")
  }, [tripId])

  useEffect(() => {
    if (!tripId || !enabled) {
      setLoading(false)
      return
    }
    setLoading(true)
    load()
  }, [load, tripId, enabled])

  useEffect(() => {
    if (!enabled) return undefined
    const unsubscribe = subscribeDomainEvents((message) => {
      if (isRelevantDomainEvent(message, tripId)) scheduleRefresh()
    })
    return () => {
      unsubscribe()
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [tripId, enabled, scheduleRefresh])

  useEffect(() => {
    if (!latestNotificationId || !enabled) return
    if (latestNotificationTrip && String(latestNotificationTrip) !== String(tripId)) return
    scheduleRefresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestNotificationId])

  useEffect(() => {
    if (!enabled || !poll || typeof document === "undefined") return undefined
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load({ silent: true })
    }, VISIBLE_REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === "visible") load({ silent: true })
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [enabled, poll, load])

  return { data, loading, refreshing, error, refresh: () => load({ silent: true }) }
}
