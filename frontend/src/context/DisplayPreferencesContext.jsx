import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react"
import { useAuth } from "./AuthContext"
import { authAPI } from "../services/api"
import { languageFromNavigator } from "../i18n/languages.js"
import {
  applyPreferencePatch,
  commitPreference,
  PREFERENCE_SAVE_ERROR,
  publicPreferences,
} from "../utils/displayPreferences"

const STORAGE_KEY = "travelplan-display-preferences"
const DisplayPreferencesContext = createContext(null)

function firstVisitPreferences() {
  const languages =
    typeof navigator === "undefined"
      ? []
      : navigator.languages?.length
        ? navigator.languages
        : [navigator.language]
  return publicPreferences({
    region: "IN",
    language: languageFromNavigator(languages),
    currency: "INR",
    languageChosen: false,
    currencyChosen: false,
  })
}

function readGuestPreferences() {
  if (typeof localStorage === "undefined") return publicPreferences(null)
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return firstVisitPreferences()
    return publicPreferences(JSON.parse(raw))
  } catch {
    return publicPreferences(null)
  }
}

function writeGuestPreferences(preferences) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    /* storage can be unavailable in private mode */
  }
}

export function DisplayPreferencesProvider({ children }) {
  const { user, isAuthenticated, setUser } = useAuth()
  const [guest, setGuest] = useState(readGuestPreferences)
  const userRef = useRef(user)
  const seq = useRef(0)
  userRef.current = user

  const preferences = isAuthenticated ? publicPreferences(user?.preferences) : guest

  const updatePreferences = useCallback(
    async (patch) => {
      const id = ++seq.current
      const previous = isAuthenticated ? publicPreferences(userRef.current?.preferences) : guest
      const draft = applyPreferencePatch(previous, patch)
      if (!draft.ok) return { ok: false, message: draft.message, preferences: previous }

      if (!isAuthenticated) {
        writeGuestPreferences(draft.preferences)
        setGuest(draft.preferences)
        return { ok: true, preferences: draft.preferences, message: "" }
      }

      setUser({ ...userRef.current, preferences: draft.preferences })
      const result = await commitPreference({
        current: previous,
        patch,
        persist: async (body) => {
          const res = await authAPI.updatePreferences(body)
          return res.data?.preferences
        },
      })
      if (seq.current !== id) return result
      const account = userRef.current
      if (!result.ok) {
        setUser({ ...account, preferences: previous })
        return { ok: false, message: result.message || PREFERENCE_SAVE_ERROR, preferences: previous }
      }
      setUser({ ...account, preferences: result.preferences })
      return { ok: true, preferences: result.preferences, message: "" }
    },
    [guest, isAuthenticated, setUser],
  )

  const value = useMemo(
    () => ({ preferences, updatePreferences, isAuthenticated }),
    [preferences, updatePreferences, isAuthenticated],
  )

  return <DisplayPreferencesContext.Provider value={value}>{children}</DisplayPreferencesContext.Provider>
}

export function useDisplayPreferences() {
  const ctx = useContext(DisplayPreferencesContext)
  if (!ctx) throw new Error("useDisplayPreferences must be used within DisplayPreferencesProvider")
  return ctx
}
