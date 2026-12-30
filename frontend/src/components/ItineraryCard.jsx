import { Calendar, MapPin, Clock, Tag, Eye } from "lucide-react"
import { Link } from "react-router-dom"
import DestinationHeroImage from "./DestinationHeroImage"
import { DEFAULT_CURRENCY } from "../utils/budgetCalculations"
import { useFx } from "../context/FxContext"

const ItineraryCard = ({ itinerary }) => {
  const { formatDisplay } = useFx()
  const {
    _id,
    title,
    destination,
    numberOfNights,
    totalDays,
    description,
    highlights = [],
    tags = [],
    budget,
    budgetInsight,
    totalBudget,
    bestTimeToVisit,
    createdAt,
    coverImage,
  } = itinerary

  const estActivities = budgetInsight?.totalBudget ?? totalBudget ?? 0
  const estCurrency = budgetInsight?.currency || budget?.currency || DEFAULT_CURRENCY

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    })
  }

  return (
    <div className="tp-card tp-card-interactive group flex flex-col overflow-hidden">
      <DestinationHeroImage
        itinerary={itinerary}
        destination={destination}
        title={title}
        tags={tags}
        coverImage={coverImage}
        heightClass="h-48"
        roundedClass="rounded-none"
        badge={
          <span className="absolute right-3 top-3 rounded-full bg-card/95 px-3 py-1 text-xs font-semibold text-foreground shadow-sm">
            {numberOfNights} nights
          </span>
        }
      />

      {/* Content */}
      <div className="flex flex-1 flex-col p-5">
        <div className="mb-3">
          <h3 className="mb-1.5 line-clamp-2 text-lg font-semibold leading-snug text-foreground">{title}</h3>
          <div className="flex items-center text-[0.9375rem] text-muted-foreground">
            <MapPin className="mr-1.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span className="truncate">{destination}</span>
          </div>
        </div>

        {/* Description */}
        {description && <p className="mb-4 line-clamp-3 text-[0.9375rem] leading-relaxed text-muted-foreground">{description}</p>}

        {/* Highlights */}
        {highlights.length > 0 && (
          <div className="mb-5">
            <h4 className="mb-2 text-sm font-semibold text-foreground">Highlights</h4>
            <ul className="space-y-1.5 text-sm text-muted-foreground">
              {highlights.slice(0, 3).map((highlight, index) => (
                <li key={index} className="flex items-start">
                  <span className="w-1.5 h-1.5 bg-primary rounded-full mt-1.5 mr-2 flex-shrink-0"></span>
                  <span>{highlight}</span>
                </li>
              ))}
              {highlights.length > 3 && <li className="text-sm font-medium text-primary">+{highlights.length - 3} more</li>}
            </ul>
          </div>
        )}

        {/* Tags */}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-5">
            {tags.slice(0, 3).map((tag, index) => (
              <span
                key={index}
                className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-secondary/10 text-secondary border border-secondary/20"
              >
                <Tag className="h-3 w-3 mr-1" />
                {tag}
              </span>
            ))}
            {tags.length > 3 && <span className="text-xs text-muted-foreground px-2.5 py-1">+{tags.length - 3}</span>}
          </div>
        )}

        {/* Meta Information */}
        <div className="mb-4 mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border pb-4 text-sm text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <Calendar className="h-4 w-4 flex-shrink-0" aria-hidden />
            <span>{totalDays} days</span>
          </div>
          {budget && (budget.min || budget.max) && (
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-foreground">{formatDisplay(budget.min || 0, budget.currency || DEFAULT_CURRENCY).label}</span>
              <span className="text-muted-foreground">–</span>
              <span className="font-semibold text-foreground">
                {budget.max != null && budget.max !== ""
                  ? formatDisplay(budget.max, budget.currency || DEFAULT_CURRENCY).label
                  : "—"}
              </span>
            </div>
          )}
          {estActivities > 0 && (
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <span className="text-muted-foreground">Activities est.</span>
              <span className="font-semibold text-foreground">{formatDisplay(estActivities, estCurrency).label}</span>
            </div>
          )}
          {bestTimeToVisit && (
            <div className="flex items-center gap-1.5">
              <Clock className="h-4 w-4 flex-shrink-0" aria-hidden />
              <span>{bestTimeToVisit}</span>
            </div>
          )}
        </div>

        {/* Action Button */}
        <Link
          to={`/itineraries/${_id}`}
          className="button-primary mb-3 w-full justify-center"
        >
          <Eye className="h-4 w-4" />
          <span>View Details</span>
        </Link>

        {/* Created Date */}
        <div className="text-center text-[0.8125rem] text-muted-foreground">Created {formatDate(createdAt)}</div>
      </div>
    </div>
  )
}

export default ItineraryCard

