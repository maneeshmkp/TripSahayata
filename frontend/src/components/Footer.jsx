import { Link } from "react-router-dom"
import { Mail, Github, Linkedin, Twitter, Instagram, Facebook } from "lucide-react"
import {
  CONTACT_EMAIL,
  FACEBOOK_URL,
  GITHUB_URL,
  INSTAGRAM_URL,
  LINKEDIN_URL,
  TWITTER_URL,
} from "../constants/landing"
import { useI18n } from "../context/I18nContext"

const social = [
  { href: FACEBOOK_URL, icon: Facebook, label: "Facebook" },
  { href: INSTAGRAM_URL, icon: Instagram, label: "Instagram" },
  { href: TWITTER_URL, icon: Twitter, label: "Twitter" },
  { href: LINKEDIN_URL, icon: Linkedin, label: "LinkedIn" },
  { href: GITHUB_URL, icon: Github, label: "GitHub" },
  { href: `mailto:${CONTACT_EMAIL}`, icon: Mail, labelKey: "footer.email" },
]

const productLinks = [
  { to: "/discover", labelKey: "navigation.discover" },
  { to: "/bookings", labelKey: "navigation.bookings" },
  { to: "/itineraries", labelKey: "footer.browse" },
  { to: "/ai-itinerary", labelKey: "footer.aiItinerary" },
  { to: "/chat", labelKey: "footer.copilot" },
  { to: "/premium", labelKey: "navigation.premium" },
  { to: "/blogs", labelKey: "footer.blog" },
  { to: "/#features", labelKey: "footer.features" },
]

const resourceLinks = [
  { href: GITHUB_URL + "/blob/main/docs/engineering/ENGINEERING.md", labelKey: "footer.engineering" },
  { href: GITHUB_URL + "/blob/main/ARCHITECTURE.md", labelKey: "footer.architecture" },
  { href: GITHUB_URL + "/blob/main/SECURITY.md", labelKey: "footer.security" },
  { href: GITHUB_URL + "/blob/main/TESTING.md", labelKey: "footer.testing" },
]

const legalLinks = [
  { to: "/privacy", labelKey: "footer.privacy" },
  { to: "/terms", labelKey: "footer.terms" },
]

const footerText = "text-[color:var(--tp-navy)] dark:text-foreground"

function FooterSectionTitle({ children }) {
  return (
    <h2 className={`mb-4 text-sm font-semibold ${footerText}`}>{children}</h2>
  )
}

function FooterLink({ to, children }) {
  return (
    <Link
      to={to}
      className={`block py-1.5 text-sm font-medium ${footerText} transition-colors hover:text-primary focus:outline-none focus-visible:text-primary focus-visible:underline`}
    >
      {children}
    </Link>
  )
}

function FooterExtLink({ href, children }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`block py-1.5 text-sm font-medium ${footerText} transition-colors hover:text-primary focus:outline-none focus-visible:text-primary focus-visible:underline`}
    >
      {children}
    </a>
  )
}

const Footer = () => {
  const year = new Date().getFullYear()
  const { t } = useI18n()

  return (
    <footer className="mt-auto border-t border-border bg-muted/25">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 py-14 sm:grid-cols-2 lg:grid-cols-12 lg:gap-8 lg:py-16">
          <div className="sm:col-span-2 lg:col-span-4 lg:pr-6">
            <Link
              to="/"
              className="mb-5 inline-flex rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <img src="/branding/tripsahayata-logo.png" alt="Tripसहायता" className="h-16 w-auto" />
            </Link>
            <p className={`max-w-sm text-sm font-medium leading-relaxed ${footerText}`}>
              {t("footer.blurb")}
            </p>
            <p className={`mt-6 text-sm font-semibold ${footerText}`}>{t("footer.follow")}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              {social.map(({ href, icon: Icon, label, labelKey }) => (
                <a
                  key={label || labelKey}
                  href={href}
                  target={href.startsWith("mailto:") ? undefined : "_blank"}
                  rel={href.startsWith("mailto:") ? undefined : "noopener noreferrer"}
                  aria-label={labelKey ? t(labelKey) : label}
                  className={`flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--tp-navy)]/20 bg-background ${footerText} transition hover:bg-[color:var(--tp-navy)] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
                >
                  <Icon className="h-4 w-4" aria-hidden />
                </a>
              ))}
            </div>
          </div>

          <div className="lg:col-span-2">
            <FooterSectionTitle>{t("footer.product")}</FooterSectionTitle>
            <nav aria-label={t("footer.product")}>
              <ul className="space-y-0">
                {productLinks.map(({ to, labelKey }) => (
                  <li key={to}>
                    <FooterLink to={to}>{t(labelKey)}</FooterLink>
                  </li>
                ))}
              </ul>
            </nav>
          </div>

          <div className="lg:col-span-3">
            <FooterSectionTitle>{t("footer.resources")}</FooterSectionTitle>
            <nav aria-label={t("footer.resources")}>
              <ul>
                {resourceLinks.map(({ href, labelKey }) => (
                  <li key={labelKey}>
                    <FooterExtLink href={href}>{t(labelKey)}</FooterExtLink>
                  </li>
                ))}
              </ul>
            </nav>
          </div>

          <div className="lg:col-span-3">
            <FooterSectionTitle>{t("footer.legal")}</FooterSectionTitle>
            <nav aria-label={t("footer.legal")} className="mb-4">
              <ul>
                {legalLinks.map(({ to, labelKey }) => (
                  <li key={to}>
                    <FooterLink to={to}>{t(labelKey)}</FooterLink>
                  </li>
                ))}
              </ul>
            </nav>
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className={`inline-flex items-center gap-2.5 text-sm font-medium ${footerText} transition hover:text-primary`}
            >
              <Mail className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span className="break-all">{CONTACT_EMAIL}</span>
            </a>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-border py-6 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <p className={`text-sm font-medium sm:order-1 ${footerText}`}>© {year} Tripसहायता. {t("footer.rights")}</p>
          <p className={`text-sm font-medium sm:order-2 sm:text-right ${footerText}`}>{t("footer.disclaimer")}</p>
        </div>
      </div>
    </footer>
  )
}

export default Footer
