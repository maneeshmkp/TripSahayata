"use client"

import { useState, useEffect } from "react"
import { CheckCircle, AlertCircle, X } from "lucide-react"

const Toast = ({ type = "success", message, onClose, duration = 5000 }) => {
  const [isVisible, setIsVisible] = useState(true)

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsVisible(false)
      setTimeout(onClose, 300) // Allow fade out animation
    }, duration)

    return () => clearTimeout(timer)
  }, [duration, onClose])

  const handleClose = () => {
    setIsVisible(false)
    setTimeout(onClose, 300)
  }

  const icons = {
    success: CheckCircle,
    error: AlertCircle,
  }

  const tones = {
    success: "border-success/30 [&_svg.toast-icon]:text-success",
    error: "border-destructive/30 [&_svg.toast-icon]:text-destructive",
  }

  const Icon = icons[type] || CheckCircle

  return (
    <div
      role={type === "error" ? "alert" : "status"}
      className={`fixed right-4 top-20 z-[60] flex max-w-[calc(100vw-2rem)] items-start gap-3 rounded-xl border bg-card px-4 py-3 text-foreground shadow-lg transition-all duration-300 sm:max-w-md ${
        tones[type] || tones.success
      } ${isVisible ? "translate-x-0 opacity-100" : "translate-x-4 opacity-0"}`}
    >
      <Icon className="toast-icon mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 break-words text-left text-sm font-medium leading-snug">{message}</span>
      <button
        type="button"
        onClick={handleClose}
        aria-label="Dismiss notification"
        className="-my-2 -mr-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  )
}

export default Toast
