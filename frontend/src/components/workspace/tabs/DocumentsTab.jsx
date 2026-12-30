"use client"

import DocumentVaultPanel from "../../documents/DocumentVaultPanel"
import { useI18n } from "../../../context/I18nContext"

export default function DocumentsTab({ ctx }) {
  const { itinerary } = ctx
  const { t } = useI18n()

  return (
    <div className="space-y-6">
      <div>
        <h2 className="tp-h2">{t("workspace.documents")}</h2>
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("workspace.documentsLead")}</p>
      </div>

      <div id="documents" className="tp-card p-4 sm:p-5">
        <DocumentVaultPanel tripId={itinerary._id} tripTitle={itinerary.title} />
      </div>
    </div>
  )
}
