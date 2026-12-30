"use client"

import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { savedDiscoveryAPI } from "../services/api"
import { useAuth } from "../context/AuthContext"
import { saveBody } from "../utils/discoveryPlan"
import { readCompare, toggleCompare, writeCompare } from "../utils/discoveryCompare"

export function useDiscoveryLibrary() {
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()
  const [savedIds, setSavedIds] = useState(() => new Set())
  const [compare, setCompare] = useState(() => readCompare())
  const [notice, setNotice] = useState("")
  const [detail, setDetail] = useState(null)
  const [adding, setAdding] = useState(null)

  useEffect(() => {
    if (!isAuthenticated) return undefined
    let cancelled = false
    savedDiscoveryAPI
      .list({ limit: 20 })
      .then((res) => {
        if (cancelled) return
        setSavedIds(new Set((res.data?.data?.items || []).map((item) => item.sourceId)))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isAuthenticated])

  function updateCompare(next) {
    setCompare(next)
    writeCompare(next)
  }

  async function toggleSave(item) {
    if (!isAuthenticated) {
      navigate("/login")
      return
    }
    const sourceId = item.sourceId || item.id
    try {
      if (savedIds.has(sourceId)) {
        const list = await savedDiscoveryAPI.list({ limit: 20 })
        const match = (list.data?.data?.items || []).find((row) => row.sourceId === sourceId)
        if (match) await savedDiscoveryAPI.remove(match.id)
        setSavedIds((current) => {
          const next = new Set(current)
          next.delete(sourceId)
          return next
        })
        setNotice("Removed from saved")
        return
      }
      const res = await savedDiscoveryAPI.create(saveBody(item))
      setSavedIds((current) => new Set(current).add(res.data?.data?.item?.sourceId || sourceId))
      setNotice(res.data?.data?.duplicate ? "Already saved" : "Saved")
    } catch (err) {
      setNotice(err?.response?.data?.message || "Could not update saved items")
    }
  }

  function onCompare(item) {
    try {
      updateCompare(toggleCompare(compare, item))
      setNotice("")
    } catch (err) {
      setNotice(err.message)
    }
  }

  return {
    savedIds,
    compare,
    notice,
    detail,
    adding,
    setDetail,
    setAdding,
    toggleSave,
    onCompare,
    removeCompare: (item) => updateCompare(toggleCompare(compare, item)),
  }
}
