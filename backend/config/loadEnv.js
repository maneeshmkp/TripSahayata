/**
 * Load backend/.env, then fill any missing keys from the repo .env.docker file.
 * `npm run dev` does not receive Docker Compose environment, so Razorpay and
 * other secrets configured for Compose were invisible to the local API.
 * Existing non-empty backend/.env values always win. An empty GOOGLE_CLIENT_ID
 * is treated as unset so the matching public client id in .env.docker is used.
 */
import dotenv from "dotenv"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const here = path.dirname(fileURLToPath(import.meta.url))
const dockerPath = path.join(here, "../../.env.docker")

dotenv.config({ path: path.join(here, "../.env") })
dotenv.config({ path: dockerPath, override: false })

if (!String(process.env.GOOGLE_CLIENT_ID || "").trim() && fs.existsSync(dockerPath)) {
  const clientId = String(dotenv.parse(fs.readFileSync(dockerPath)).GOOGLE_CLIENT_ID || "").trim()
  if (clientId) process.env.GOOGLE_CLIENT_ID = clientId
}
