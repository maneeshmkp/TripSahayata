import mongoose from "mongoose"
import { assertHttpUrl, assertSourceKey } from "../services/knowledge/guideText.js"

/**
 * Indexes are declared here and are not auto-built. The live collection still
 * has its existing sourceUrl index. Do not sync that index from application startup.
 */
const knowledgeSourceSchema = new mongoose.Schema(
  {
    sourceUrl: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
      validate: {
        validator(value) {
          if (value == null || value === "") return true
          try {
            assertHttpUrl(value)
            return true
          } catch {
            return false
          }
        },
        message: "Guide source URL must be http or https",
      },
    },
    sourceKey: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
      validate: {
        validator(value) {
          if (value == null || value === "") return true
          try {
            assertSourceKey(value)
            return true
          } catch {
            return false
          }
        },
        message: "Guide source key is invalid",
      },
    },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    destination: { type: String, required: true, trim: true, maxlength: 80, index: true },
    language: { type: String, required: true, trim: true, lowercase: true, maxlength: 12, default: "en" },
    licenseNote: { type: String, required: true, trim: true, maxlength: 500 },
    extractedAt: { type: Date, required: true },
    contentHash: { type: String, required: true },
    sourceText: { type: String, default: "", select: false },
    verificationStatus: {
      type: String,
      enum: ["pending", "verified", "rejected"],
      default: "pending",
      index: true,
    },
    publicationStatus: {
      type: String,
      enum: ["unpublished", "published"],
      default: "unpublished",
    },
    chunkCount: { type: Number, default: 0 },
  },
  { timestamps: true, autoIndex: false },
)

knowledgeSourceSchema.pre("validate", function rejectMixedIdentity(next) {
  const sourceUrl = String(this.sourceUrl || "").trim()
  const sourceKey = String(this.sourceKey || "").trim()
  if (!sourceUrl) this.sourceUrl = undefined
  if (!sourceKey) this.sourceKey = undefined
  if ((sourceUrl && sourceKey) || (!sourceUrl && !sourceKey)) {
    this.invalidate("sourceUrl", "A guide needs a source URL or a source key, not both.")
  }
  next()
})

export default mongoose.model("KnowledgeSource", knowledgeSourceSchema)
