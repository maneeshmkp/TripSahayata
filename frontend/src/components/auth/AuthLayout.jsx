"use client"

import { Link } from "react-router-dom"
import { useI18n } from "../../context/I18nContext"

/**
 * Split auth layout — travel scene + form panel.
 */
export default function AuthLayout({ title, subtitle, children, footer }) {
  const { t } = useI18n()
  return (
    <div className="min-h-[calc(100vh-3.5rem)] grid lg:grid-cols-2 bg-[color:var(--tp-page)]">
      <aside className="relative hidden lg:block overflow-hidden">
        <img
          src="/landing/hero-travel-scene.png"
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-[center_40%]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[rgba(7,26,18,0.75)] via-[rgba(7,26,18,0.35)] to-[rgba(7,26,18,0.2)]" />
        <div className="relative z-10 flex h-full flex-col justify-end p-10 xl:p-14">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-sky-200">{t("home.companion")}</p>
          <h2 className="mt-3 max-w-md font-heading text-4xl font-bold leading-tight text-white">
            {t("auth.asideTitle")}
          </h2>
          <p className="mt-4 max-w-sm text-sky-50/90 leading-relaxed">
            {t("auth.asideLead")}
          </p>
        </div>
      </aside>

      <div className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <Link
            to="/"
            className="mb-8 inline-flex rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <img src="/branding/tripsahayata-logo.png" alt="Tripसहायता" className="h-16 w-auto" />
          </Link>
          <div className="mb-8">
            <h1 className="tp-h1">{title}</h1>
            {subtitle ? <p className="tp-lead mt-2">{subtitle}</p> : null}
          </div>
          <div className="rounded-3xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] p-6 shadow-[var(--tp-shadow-medium)] sm:p-8">
            {children}
          </div>
          {footer ? <div className="mt-6">{footer}</div> : null}
        </div>
      </div>
    </div>
  )
}
