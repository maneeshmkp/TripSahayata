import mongoose from "mongoose"
import { DOCUMENT_TYPE_IDS } from "../constants/documentTypes.js"
import { tenantScopePlugin } from "../utils/tenantScope.js"

const importOcrFieldsSchema = new mongoose.Schema(
  {
    travelerName: { type: String, trim: true, default: "" },
    passportNumber: { type: String, trim: true, default: "" },
    visaNumber: { type: String, trim: true, default: "" },
    flightNumber: { type: String, trim: true, default: "" },
    airline: { type: String, trim: true, default: "" },
    origin: { type: String, trim: true, default: "" },
    destination: { type: String, trim: true, default: "" },
    departureAt: { type: String, trim: true, default: "" },
    trainNumber: { type: String, trim: true, default: "" },
    trainName: { type: String, trim: true, default: "" },
    busOperator: { type: String, trim: true, default: "" },
    boardingPoint: { type: String, trim: true, default: "" },
    dropPoint: { type: String, trim: true, default: "" },
    bookingReference: { type: String, trim: true, default: "" },
    hotelName: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    checkIn: { type: String, trim: true, default: "" },
    checkOut: { type: String, trim: true, default: "" },
    issueDate: { type: Date },
    expiryDate: { type: Date },
  },
  { _id: false },
)

const documentImportIntentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: {
      type: String,
      enum: ["pending", "confirmed", "cancelled", "expired"],
      default: "pending",
      index: true,
    },
    documentType: { type: String, enum: DOCUMENT_TYPE_IDS, default: "other" },
    title: { type: String, trim: true, maxlength: 200, default: "" },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    country: { type: String, trim: true, maxlength: 120, default: "" },
    issuer: { type: String, trim: true, maxlength: 200, default: "" },
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Itinerary", default: null },
    storageProvider: { type: String, enum: ["local", "cloudinary", "s3", "azure"], default: "local" },
    storageKey: { type: String, required: true, trim: true },
    thumbnailKey: { type: String, default: "" },
    mimeType: { type: String, required: true, trim: true, maxlength: 120 },
    fileSize: { type: Number, min: 0, default: 0 },
    fileHash: { type: String, required: true, trim: true, index: true },
    originalFileName: { type: String, trim: true, maxlength: 255, default: "" },
    importSource: {
      type: String,
      enum: ["uploaded_file", "email", "provider"],
      default: "uploaded_file",
    },
    extractionStatus: {
      type: String,
      enum: ["pending", "completed", "failed", "skipped"],
      default: "pending",
    },
    extractionSource: {
      type: String,
      enum: ["gemini", "regex", "pdf-text", "none"],
      default: "none",
    },
    bookingVerification: {
      type: String,
      enum: ["not_verified", "provider_verified"],
      default: "not_verified",
    },
    ocrText: { type: String, default: "", maxlength: 50000 },
    ocrFields: { type: importOcrFieldsSchema, default: () => ({}) },
    missingFields: [{ type: String, trim: true }],
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true },
)

documentImportIntentSchema.index({ userId: 1, status: 1, createdAt: -1 })
documentImportIntentSchema.index({ status: 1, expiresAt: 1 })
documentImportIntentSchema.plugin(tenantScopePlugin)

export default mongoose.model("DocumentImportIntent", documentImportIntentSchema)
