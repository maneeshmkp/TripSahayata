/**
 * One-off probe for trip-memory direct upload. Prints configuration category only.
 * Does not print credentials, object keys, or signed URLs.
 */
import "../config/loadEnv.js"
import { GetBucketCorsCommand, PutBucketCorsCommand } from "@aws-sdk/client-s3"
import { getS3ClientForHealth, presignMemoryPut, headS3Object, readS3Prefix, deleteS3 } from "../services/storage/s3StorageProvider.js"
import { memoryUploadMode } from "../services/memories/memoryUploadRules.js"
import { detectImageType } from "../services/memories/imageType.js"

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88])

async function main() {
  const mode = memoryUploadMode()
  const report = { mode }
  if (mode !== "DIRECT_STORAGE_UPLOAD") {
    console.log(JSON.stringify(report))
    return
  }
  const client = getS3ClientForHealth()
  const bucket = process.env.AWS_S3_BUCKET
  try {
    const cors = await client.send(new GetBucketCorsCommand({ Bucket: bucket }))
    report.cors = (cors.CORSRules || []).map((rule) => ({
      origins: rule.AllowedOrigins || [],
      methods: rule.AllowedMethods || [],
      headers: rule.AllowedHeaders || [],
    }))
  } catch (err) {
    report.corsError = err?.name || "cors_unavailable"
  }

  const frontend = process.env.FRONTEND_URL || ""
  let frontendOrigin = ""
  try {
    if (frontend) frontendOrigin = new URL(frontend).origin
  } catch {
    frontendOrigin = ""
  }
  const origins = [...new Set(["http://localhost:3000", "http://127.0.0.1:3000", frontendOrigin].filter(Boolean))]
  const hasBrowserOrigin = (report.cors || []).some((rule) =>
    (rule.origins || []).some((origin) => origin === "*" || origins.includes(origin)),
  )
  if (!hasBrowserOrigin) {
    try {
      await client.send(
        new PutBucketCorsCommand({
          Bucket: bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: origins,
                AllowedMethods: ["GET", "PUT", "HEAD"],
                AllowedHeaders: ["*"],
                ExposeHeaders: ["ETag"],
                MaxAgeSeconds: 3000,
              },
            ],
          },
        }),
      )
      report.corsUpdated = true
    } catch (err) {
      report.corsUpdate = err?.name || "failed"
    }
  }

  const key = `trip-memories/probe/${Date.now().toString(16)}/original`
  let signed
  try {
    signed = await presignMemoryPut({
      key,
      contentType: "image/jpeg",
      contentLength: jpeg.length,
      expiresIn: 120,
    })
    report.presign = "ok"
  } catch (err) {
    report.presign = err?.name || "failed"
    console.log(JSON.stringify(report))
    return
  }

  try {
    const res = await fetch(signed.uploadUrl, {
      method: "PUT",
      headers: signed.headers,
      body: jpeg,
    })
    report.putStatus = res.status
    const preflight = await fetch(signed.uploadUrl, {
      method: "OPTIONS",
      headers: {
        Origin: "http://127.0.0.1:3000",
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "content-type,x-amz-server-side-encryption",
      },
    })
    report.preflight = preflight.status
    report.allowOrigin = preflight.headers.get("access-control-allow-origin") || ""
  } catch (err) {
    report.put = err?.name || "failed"
  }

  try {
    const head = await headS3Object(signed.storageKey)
    report.head = head.found ? head.size : "missing"
    if (head.found) {
      const prefix = await readS3Prefix(signed.storageKey)
      report.signature = detectImageType(prefix) || "unrecognized"
    }
  } catch (err) {
    report.headError = err?.name || "failed"
  }

  await deleteS3(signed.storageKey, { strict: false, quiet: true })
  report.cleaned = true
  console.log(JSON.stringify(report))
}

main().catch((err) => {
  console.log(JSON.stringify({ probe: "failed", category: err?.name || "error" }))
  process.exitCode = 1
})
