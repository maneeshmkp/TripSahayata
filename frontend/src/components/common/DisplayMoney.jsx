import { useFx } from "../../context/FxContext"

/** Shows a stored amount in the preferred currency when a real rate exists. */
export default function DisplayMoney({ amount, currency, className = "" }) {
  const { formatDisplay } = useFx()
  return <span className={className}>{formatDisplay(amount, currency).label}</span>
}
