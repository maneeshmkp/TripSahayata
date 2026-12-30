import { Plus } from "lucide-react"
import { Link } from "react-router-dom"
import { tpButtonClass } from "./ui/buttonStyles"

const EmptyState = ({
  icon: Icon,
  title,
  description,
  actionText = "Get Started",
  actionLink = "/create",
  showAction = true,
}) => {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
      {Icon ? (
        <span className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-info-soft text-secondary">
          <Icon className="h-6 w-6" aria-hidden />
        </span>
      ) : null}
      <h3 className="tp-h3 mb-2">{title}</h3>
      <p className="mb-6 max-w-md text-[0.9375rem] text-muted-foreground">{description}</p>
      {showAction && (
        <Link to={actionLink} className={tpButtonClass()}>
          <Plus className="h-4 w-4" aria-hidden />
          {actionText}
        </Link>
      )}
    </div>
  )
}

export default EmptyState
