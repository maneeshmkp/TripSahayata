"use client"

import { useState } from "react"
import { Link } from "react-router-dom"
import { FolderLock, ArrowLeft, Loader2 } from "lucide-react"
import { useDocumentVault } from "../hooks/useDocumentVault"
import { useToast } from "../hooks/useToast"
import Toast from "../components/Toast"
import DocumentCard from "../components/documents/DocumentCard"
import DocumentUpload from "../components/documents/DocumentUpload"
import DocumentPreview from "../components/documents/DocumentPreview"
import DocumentSearch from "../components/documents/DocumentSearch"
import DocumentFilters from "../components/documents/DocumentFilters"
import ExpiryTimeline from "../components/documents/ExpiryTimeline"
import FavoriteDocuments from "../components/documents/FavoriteDocuments"
import DocumentTrash from "../components/documents/DocumentTrash"
import { useI18n } from "../context/I18nContext"

export default function DocumentsHub() {
  const { toasts, showSuccess, showError, removeToast } = useToast()
  const { t } = useI18n()
  const [search, setSearch] = useState("")
  const [showUpload, setShowUpload] = useState(false)

  const {
    items,
    stats,
    timeline,
    trashItems,
    trashLoading,
    loading,
    saving,
    error,
    filters,
    selected,
    pagination,
    load,
    previewDocumentImport,
    confirmDocumentImport,
    cancelDocumentImport,
    updateDocument,
    deleteDocument,
    restoreDocument,
    permanentlyDeleteDocument,
    toggleFavorite,
    downloadDocument,
    searchDocuments,
    openDocument,
    setSelected,
  } = useDocumentVault({ enabled: true })

  const handleConfirm = async (importId, payload) => {
    try {
      await confirmDocumentImport(importId, payload)
      showSuccess("Document saved to your vault")
      setShowUpload(false)
    } catch (e) {
      if (e.code !== "DOCUMENT_DUPLICATE") {
        showError(e.message || "Save failed")
      }
      throw e
    }
  }

  const confirmMoveToTrash = async (doc) => {
    const ok = window.confirm(
      "Move to Recently Deleted?\n\nThis document will be removed from your Document Vault.\n\nYou can restore it from Recently Deleted within 30 days.\nAfter 30 days, it will be permanently deleted.",
    )
    if (!ok) return
    try {
      await deleteDocument(doc.id || doc._id)
      showSuccess("Moved to Recently Deleted")
      setSelected(null)
    } catch (e) {
      showError(e.message || "Could not move to trash")
    }
  }

  const handleRestore = async (doc) => {
    try {
      await restoreDocument(doc.id || doc._id)
      showSuccess("Document restored")
    } catch (e) {
      showError(e.message || "Could not restore document")
    }
  }

  const handlePermanentDelete = async (doc) => {
    const ok = window.confirm(
      "Delete Permanently?\n\nThis document will be permanently removed from your account.\n\nIt will be deleted from the database and cloud storage and cannot be recovered.",
    )
    if (!ok) return
    try {
      await permanentlyDeleteDocument(doc.id || doc._id)
      showSuccess("Document permanently deleted")
    } catch (e) {
      showError(e.message || "Could not permanently delete")
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      {toasts.map((toast) => (
        <Toast key={toast.id} type={toast.type} message={toast.message} onClose={() => removeToast(toast.id)} />
      ))}

      <Link to="/itineraries" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft className="h-4 w-4 mr-1" />
        {t("documents.back")}
      </Link>

      <header className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-bold flex items-center gap-2">
            <FolderLock className="h-7 w-7 text-primary" />
            {t("documents.title")}
          </h1>
          <p className="text-muted-foreground mt-1">{t("documents.description")}</p>
        </div>
        <button
          type="button"
          onClick={() => setShowUpload((v) => !v)}
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
        >
          {showUpload ? t("documents.hideUpload") : t("documents.upload")}
        </button>
      </header>

      {stats ? (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
          {[
            { label: t("documents.total"), value: stats.total },
            { label: t("documents.favorites"), value: stats.favorites },
            { label: t("documents.expiring"), value: stats.expiring },
            { label: t("documents.expired"), value: stats.expired },
            { label: t("documents.trash"), value: stats.trash ?? trashItems.length },
          ].map((s) => (
            <div key={s.label} className="rounded-lg border border-border bg-card p-4">
              <p className="text-2xl font-bold text-foreground">{s.value}</p>
              <p className="text-xs text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </div>
      ) : null}

      {showUpload ? (
        <div className="mb-6">
          <DocumentUpload
            onPreview={previewDocumentImport}
            onConfirm={handleConfirm}
            onCancelPreview={cancelDocumentImport}
            saving={saving}
          />
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <div className="lg:col-span-2 space-y-4">
          <DocumentSearch value={search} onChange={setSearch} onSubmit={searchDocuments} />
          <DocumentFilters filters={filters} onChange={(patch) => load({ ...filters, ...patch, page: 1 })} />
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : items.length ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {items.map((doc) => (
                <DocumentCard
                  key={doc.id || doc._id}
                  doc={doc}
                  onOpen={(d) => openDocument(d.id || d._id)}
                  onFavorite={(d) => toggleFavorite(d.id || d._id)}
                  onDownload={(d) => downloadDocument(d.id || d._id)}
                  onDelete={confirmMoveToTrash}
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground py-12 text-center border border-dashed border-border rounded-lg">
              Your vault is empty. Upload your first travel document.
            </p>
          )}
          {pagination.pages > 1 ? (
            <div className="flex justify-center gap-2 pt-2">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => load({ ...filters, page: pagination.page - 1 })}
                className="px-3 py-1.5 text-sm border border-border rounded-lg disabled:opacity-50"
              >
                Previous
              </button>
              <span className="text-sm text-muted-foreground self-center">
                Page {pagination.page} of {pagination.pages}
              </span>
              <button
                type="button"
                disabled={pagination.page >= pagination.pages}
                onClick={() => load({ ...filters, page: pagination.page + 1 })}
                className="px-3 py-1.5 text-sm border border-border rounded-lg disabled:opacity-50"
              >
                Next
              </button>
            </div>
          ) : null}
        </div>
        <aside className="space-y-6">
          <div className="rounded-lg border border-border bg-card p-4">
            <h2 className="font-heading font-semibold mb-3">Favorites</h2>
            <FavoriteDocuments
              items={items}
              onOpen={(d) => openDocument(d.id)}
              onFavorite={(d) => toggleFavorite(d.id)}
              onDownload={(d) => downloadDocument(d.id)}
            />
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <h2 className="font-heading font-semibold mb-3">Expiry timeline</h2>
            <ExpiryTimeline items={timeline} loading={loading} />
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <h2 className="font-heading font-semibold mb-3">Recently Deleted</h2>
            <p className="text-xs text-muted-foreground mb-3">
              Items stay here for 30 days, then are permanently removed from storage.
            </p>
            <DocumentTrash
              items={trashItems}
              loading={trashLoading}
              saving={saving}
              onRestore={handleRestore}
              onPermanentDelete={handlePermanentDelete}
            />
          </div>
        </aside>
      </div>

      {selected ? (
        <DocumentPreview
          doc={selected}
          saving={saving}
          onClose={() => setSelected(null)}
          onDownload={(d) => downloadDocument(d.id)}
          onFavorite={(d) => toggleFavorite(d.id)}
          onRename={(d, title) => updateDocument(d.id, { title })}
          onUnlinkTrip={async (d) => {
            try {
              await updateDocument(d.id, { tripId: null })
              showSuccess("Document unlinked from trip")
            } catch (e) {
              showError(e.message || "Could not unlink")
            }
          }}
          onDelete={confirmMoveToTrash}
        />
      ) : null}
    </div>
  )
}
