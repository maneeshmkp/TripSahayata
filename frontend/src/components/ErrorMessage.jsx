"use client"

import { RefreshCw } from "lucide-react"
import ErrorState from "./ui/ErrorState"

const ErrorMessage = ({
  title = "Something went wrong",
  message = "Please try again later",
  onRetry = null,
  showRetry = true,
}) => {
  return (
    <ErrorState
      title={title}
      message={message}
      onRetry={showRetry ? onRetry : null}
      retryLabel={
        <>
          <RefreshCw className="h-4 w-4" aria-hidden />
          Try again
        </>
      }
    />
  )
}

export default ErrorMessage
