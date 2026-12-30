import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App.jsx"
import "./index.css"
import { registerServiceWorker } from "./registerServiceWorker.js"
import api from "./services/api.js"
import { attachOfflineInterceptors } from "./offline/offlineApiBridge.js"

// Google treats 127.0.0.1 and localhost as different JavaScript origins.
// Local sign-in is set up for http://localhost:3000 (FRONTEND_URL).
if (import.meta.env.DEV && window.location.hostname === "127.0.0.1") {
  const next = new URL(window.location.href)
  next.hostname = "localhost"
  window.location.replace(next.toString())
}

attachOfflineInterceptors(api)
if (import.meta.env.PROD) registerServiceWorker()

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
