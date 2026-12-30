const LoadingSpinner = ({ size = "md", text = "Loading..." }) => {
  const sizeClasses = {
    sm: "h-4 w-4",
    md: "h-7 w-7",
    lg: "h-10 w-10",
  }

  return (
    <div className="flex flex-col items-center justify-center py-10" role="status" aria-live="polite">
      {size !== "sm" ? (
        <img src="/branding/tripsahayata-mark.png" alt="" className="mb-3 h-9 w-auto opacity-90" />
      ) : null}
      <div
        className={`mb-2 animate-spin rounded-full border-2 border-border border-t-primary ${sizeClasses[size]}`}
        aria-hidden
      />
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  )
}

export default LoadingSpinner
