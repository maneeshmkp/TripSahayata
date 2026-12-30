/**
 * Ingest an approved local guide file. Does not fetch URLs.
 * Usage: KNOWLEDGE_INGEST_ENABLED=true node scripts/ingestKnowledge.js knowledge/corpus.approved.json
 * Ingest writes publicationStatus "unpublished". It does not publish the guide.
 */
import fs from "fs"
import mongoose from "mongoose"
import "../config/loadEnv.js"
import KnowledgeSource from "../models/KnowledgeSource.js"
import { ingestGuide } from "../services/knowledge/guideKnowledge.js"

if (process.env.KNOWLEDGE_INGEST_ENABLED !== "true") {
  console.error("Guide ingest is disabled. Set KNOWLEDGE_INGEST_ENABLED=true for an approved file.")
  process.exit(1)
}

const file = process.argv[2]
if (!file) {
  console.error("Pass a JSON file with a sources array. This script does not download pages.")
  process.exit(1)
}

const parsed = JSON.parse(fs.readFileSync(file, "utf8"))
const sources = Array.isArray(parsed?.sources) ? parsed.sources : []
if (!sources.length) {
  console.error("The file has no sources.")
  process.exit(1)
}

const uri = process.env.MONGODB_URI || process.env.MONGO_URI
if (!uri) {
  console.error("MONGODB_URI is required to record guide sources.")
  process.exit(1)
}

await mongoose.connect(uri)
let ingested = 0
let unchanged = 0
try {
  for (const source of sources) {
    const result = await ingestGuide(source, {
      saveSource: (record) => {
        const filter = record.sourceKey ? { sourceKey: record.sourceKey } : { sourceUrl: record.sourceUrl }
        return KnowledgeSource.findOneAndUpdate(filter, record, { upsert: true, new: true })
      },
    })
    if (result.status === "unchanged") unchanged += 1
    else ingested += 1
  }
} finally {
  await mongoose.disconnect()
}

console.log(JSON.stringify({ ingested, unchanged, sources: sources.length, publicationStatus: "unpublished" }))
