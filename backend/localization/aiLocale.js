import { AsyncLocalStorage } from "node:async_hooks"
import { isShippedLanguage } from "./languages.js"

const store = new AsyncLocalStorage()

export function runWithAiLanguage(language, fn) {
  const code = isShippedLanguage(language) ? String(language).toLowerCase() : "en"
  return store.run(code, fn)
}

export function currentAiLanguage() {
  const value = store.getStore()
  return isShippedLanguage(value) ? value : "en"
}
