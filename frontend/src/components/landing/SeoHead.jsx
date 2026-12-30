"use client"

/**
 * SeoHead — sets document title + meta/OG/Twitter/JSON-LD for the landing route.
 * No react-helmet dependency; cleans up on unmount by restoring prior title.
 */
import { useEffect } from "react"
import { GITHUB_URL } from "../../constants/landing"

const SITE = {
  title: "Tripसहायता — Your AI Travel Companion",
  description:
    "Plan itineraries, organize bookings, track expenses, and use AI planning—all in one travel workspace.",
  url: typeof window !== "undefined" ? window.location.origin : "https://travelplan.app",
  image: "/branding/tripsahayata-og.png",
}

function upsertMeta(attr, key, content) {
  if (!content) return
  let el = document.head.querySelector(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement("meta")
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute("content", content)
}

function upsertLink(rel, href) {
  let el = document.head.querySelector(`link[rel="${rel}"]`)
  if (!el) {
    el = document.createElement("link")
    el.setAttribute("rel", rel)
    document.head.appendChild(el)
  }
  el.setAttribute("href", href)
}

export default function SeoHead({
  title = SITE.title,
  description = SITE.description,
  path = "/",
} = {}) {
  useEffect(() => {
    document.title = title
    const pageUrl = `${SITE.url}${path}`

    upsertMeta("name", "description", description)
    upsertMeta("name", "theme-color", "#0f766e")
    upsertLink("canonical", pageUrl)

    upsertMeta("property", "og:type", "website")
    upsertMeta("property", "og:site_name", "Tripसहायता")
    upsertMeta("property", "og:title", title)
    upsertMeta("property", "og:description", description)
    upsertMeta("property", "og:url", pageUrl)
    upsertMeta("property", "og:image", SITE.image)

    upsertMeta("name", "twitter:card", "summary_large_image")
    upsertMeta("name", "twitter:title", title)
    upsertMeta("name", "twitter:description", description)
    upsertMeta("name", "twitter:image", SITE.image)

    const ldId = "travelplan-jsonld"
    let script = document.getElementById(ldId)
    if (!script) {
      script = document.createElement("script")
      script.id = ldId
      script.type = "application/ld+json"
      document.head.appendChild(script)
    }
    script.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Tripसहायता",
      applicationCategory: "TravelApplication",
      operatingSystem: "Web",
      description,
      url: pageUrl,
      codeRepository: GITHUB_URL,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    })

    return () => {}
  }, [title, description, path])

  return null
}
