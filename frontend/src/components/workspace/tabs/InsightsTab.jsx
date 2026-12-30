"use client"

import { Link } from "react-router-dom"
import { MapPin, Tag, Star, BarChart3, ArrowUpRight } from "lucide-react"
import { CardSkeleton } from "../../ui/Skeleton"
import ItineraryReviews from "../../ItineraryReviews"
import DestinationHeroImage from "../../DestinationHeroImage"
import CollapsibleSection from "../CollapsibleSection"
import { useI18n } from "../../../context/I18nContext"

export default function InsightsTab({ ctx }) {
  const { id, itinerary, similarItineraries, similarLoading, isAuthenticated } = ctx
  const { t } = useI18n()

  return (
    <div className="space-y-6">
      <div>
        <h2 className="tp-h2">{t("workspace.insights")}</h2>
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("workspace.insightsLead")}</p>
      </div>

      {/* Travel analytics cross-link */}
      <Link
        to="/analytics"
        className="tp-card tp-card-interactive flex items-center justify-between gap-3 p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <BarChart3 className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <p className="text-base font-semibold text-foreground">Your travel analytics</p>
            <p className="text-sm text-muted-foreground">Travel score, achievements, heatmap and recommendations across all trips.</p>
          </div>
        </div>
        <ArrowUpRight className="h-5 w-5 shrink-0 text-primary" aria-hidden />
      </Link>

      {/* Highlights */}
      {itinerary.highlights && itinerary.highlights.length > 0 ? (
        <div id="highlights" className="tp-card p-5">
          <h3 className="tp-h3 mb-4 flex items-center gap-2">
            <Star className="h-4 w-4 text-secondary" />
            Highlights
          </h3>
          <ul className="space-y-2">
            {itinerary.highlights.map((highlight, index) => (
              <li key={index} className="flex items-start">
                <span className="w-2 h-2 bg-primary rounded-full mt-2 mr-3 flex-shrink-0" />
                <span className="text-card-foreground">{highlight}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Tags */}
      {itinerary.tags && itinerary.tags.length > 0 ? (
        <div className="tp-card p-5">
          <h3 className="tp-h3 mb-4">Tags</h3>
          <div className="flex flex-wrap gap-2">
            {itinerary.tags.map((tag, index) => (
              <span
                key={index}
                className="inline-flex items-center px-3 py-1 rounded-full text-sm bg-secondary/10 text-secondary border border-secondary/20"
              >
                <Tag className="h-3 w-3 mr-1" />
                {tag}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* Reviews */}
      <CollapsibleSection title="Reviews & ratings" icon={Star} defaultOpen={false} allowFullscreen={false}>
        <div id="reviews">
          <ItineraryReviews itineraryId={id} isAuthenticated={isAuthenticated} />
        </div>
      </CollapsibleSection>

      {/* Similar trips */}
      <div id="similar" className="tp-card p-5">
        <h3 className="tp-h3 mb-4">Similar itineraries</h3>
        {similarLoading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-live="polite">
            <span className="sr-only">Loading similar trips…</span>
            {[0, 1, 2].map((key) => (
              <CardSkeleton key={key} />
            ))}
          </div>
        ) : similarItineraries.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {similarItineraries.slice(0, 6).map((similar) => (
              <Link
                key={similar._id}
                to={`/itineraries/${similar._id}`}
                className="tp-card tp-card-interactive group block overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <DestinationHeroImage
                  itinerary={similar}
                  destination={similar.destination}
                  title={similar.title}
                  tags={similar.tags}
                  coverImage={similar.coverImage}
                  heightClass="h-28"
                  roundedClass="rounded-t-xl"
                  badge={
                    <span className="absolute top-2 right-2 rounded-full bg-primary text-primary-foreground text-xs px-2 py-0.5 font-semibold shadow">
                      {similar.numberOfNights} nights
                    </span>
                  }
                />
                <div className="p-3">
                  <h4 className="mb-1 line-clamp-2 text-base font-semibold text-foreground group-hover:text-primary">{similar.title}</h4>
                  <div className="flex items-center text-sm text-muted-foreground">
                    <MapPin className="mr-1 h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{similar.destination}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">No similar itineraries found.</p>
        )}
      </div>
    </div>
  )
}
