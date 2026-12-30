import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig, loadEnv } from "vite"
import react from "@vitejs/plugin-react"
import { VitePWA } from "vite-plugin-pwa"

const frontendDir = path.dirname(fileURLToPath(import.meta.url))

/** Public Vite vars from the repo Docker env, used when frontend/.env leaves them blank. */
function readDockerViteEnv() {
  const file = path.join(frontendDir, "..", ".env.docker")
  if (!fs.existsSync(file)) return {}
  const out = {}
  for (const line of fs.readFileSync(file, "utf8").split(/\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const index = trimmed.indexOf("=")
    if (index < 1) continue
    const key = trimmed.slice(0, index).trim()
    if (!key.startsWith("VITE_")) continue
    const value = trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/g, "")
    if (value) out[key] = value
  }
  return out
}

/** Replaces a dev worker left over from an older build so it cannot keep serving a blank shell. */
function devServiceWorkerReset() {
  const source = `self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.map((key) => caches.delete(key)))
    await self.registration.unregister()
    const clients = await self.clients.matchAll({ type: "window" })
    await Promise.all(clients.map((client) => client.navigate(client.url)))
  })())
})
`
  return {
    name: "dev-service-worker-reset",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url || "").split("?")[0]
        if (path !== "/dev-sw.js" && path !== "/service-worker.js" && path !== "/sw.js") {
          next()
          return
        }
        res.setHeader("Content-Type", "text/javascript")
        res.setHeader("Cache-Control", "no-store")
        res.end(source)
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const localEnv = loadEnv(mode, frontendDir, "VITE_")
  const dockerEnv = readDockerViteEnv()
  const googleClientId = String(
    localEnv.VITE_GOOGLE_CLIENT_ID || dockerEnv.VITE_GOOGLE_CLIENT_ID || "",
  ).trim()

  return {
  plugins: [
    devServiceWorkerReset(),
    react(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "service-worker.js",
      registerType: "autoUpdate",
      injectRegister: false,
      manifest: false,
      includeAssets: ["offline.html", "manifest.json", "pwa/**/*"],
      devOptions: {
        enabled: false,
      },
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2,woff}"],
        additionalManifestEntries: [
          { url: "/offline.html", revision: null },
          { url: "/manifest.json", revision: null },
        ],
      },
    }),
  ],
  test: {
    environment: "node",
    include: ["src/**/*.test.{js,jsx}"],
  },
  server: {
    host: true,
    port: 3000,
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.VITE_DEV_API_TARGET || "http://127.0.0.1:5000",
        changeOrigin: true,
        timeout: 180000,
        proxyTimeout: 180000,
        configure: (proxy) => {
          proxy.on("error", (err, _req, res) => {
            if (res && !res.headersSent) {
              res.writeHead(503, { "Content-Type": "application/json" })
              res.end(
                JSON.stringify({
                  success: false,
                  message: "API server unavailable. Start the backend: cd backend && npm run dev",
                }),
              )
            }
          })
        },
      },
    },
  },
  preview: {
    port: 3000,
    strictPort: true,
  },
  ...(googleClientId
    ? { define: { "import.meta.env.VITE_GOOGLE_CLIENT_ID": JSON.stringify(googleClientId) } }
    : {}),
  }
})
