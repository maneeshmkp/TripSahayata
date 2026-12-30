/**
 * Explicit publication approval for one already stored guide.
 * Does not ingest, embed, or call Qdrant.
 * Usage: KNOWLEDGE_PUBLISH_ENABLED=true node scripts/publishKnowledgeSource.js https://approved.example/guide
 * A first-party source key is accepted in place of a URL. This script does not ingest or embed.
 */
import mongoose from "mongoose"
import "../config/loadEnv.js"
import KnowledgeSource from "../models/KnowledgeSource.js"
import { publishIdentity } from "../services/knowledge/guideText.js"

if (process.env.KNOWLEDGE_PUBLISH_ENABLED !== "true") {
  console.error("Publication is disabled. Set KNOWLEDGE_PUBLISH_ENABLED=true only for a guide you have approved.")
  process.exit(1)
}

const rawUrl = process.argv[2]
if (!rawUrl) {
  console.error("Pass one canonical guide URL.")
  process.exit(1)
}

let query = null
try {
  query = publishIdentity(rawUrl)
} catch {
  console.error("Pass one http(s) guide URL or a tripsahayata:guide source key.")
  process.exit(1)
}

const uri = process.env.MONGODB_URI || process.env.MONGO_URI
if (!uri) {
  console.error("MONGODB_URI is required.")
  process.exit(1)
}

await mongoose.connect(uri)
try {
  const doc = await KnowledgeSource.findOne(query).select("sourceUrl sourceKey verificationStatus publicationStatus contentHash")
  if (!doc) {
    console.error(query.sourceKey ? "No stored guide matches that source key." : "No stored guide matches that URL.")
    process.exit(1)
  }
  if (doc.verificationStatus !== "verified") {
    console.error("Refusing to publish a guide that is not verified.")
    process.exit(1)
  }
  doc.publicationStatus = "published"
  await doc.save()
  console.log(JSON.stringify({
    ...(doc.sourceKey ? { sourceKey: doc.sourceKey } : { sourceUrl: doc.sourceUrl }),
    verificationStatus: doc.verificationStatus,
    publicationStatus: doc.publicationStatus,
    contentHash: doc.contentHash,
  }))
} finally {
  await mongoose.disconnect()
}
