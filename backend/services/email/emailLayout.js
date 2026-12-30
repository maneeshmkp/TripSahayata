import { EMAIL_BRAND, EMAIL_LOGO_WARNING, appBaseUrl, emailLogoForMessage, escapeHtml } from "./emailBrand.js"

function button(href, label) {
  if (!href || !label) return ""
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;">
      <tr>
        <td bgcolor="${EMAIL_BRAND.cta}" style="border-radius:12px;">
          <a href="${escapeHtml(href)}" style="display:inline-block;min-height:44px;line-height:44px;padding:0 22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:${EMAIL_BRAND.ctaText};text-decoration:none;">
            ${escapeHtml(label)}
          </a>
        </td>
      </tr>
    </table>`
}

export function emailButton(href, label) {
  return button(href, label)
}

export function emailCard(title, body) {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;">
      <tr>
        <td style="background:${EMAIL_BRAND.mint};border:1px solid ${EMAIL_BRAND.border};border-radius:16px;padding:16px 18px;">
          <p style="margin:0 0 6px;font-family:Georgia,serif;font-size:16px;line-height:1.4;color:${EMAIL_BRAND.forest};">${escapeHtml(title)}</p>
          <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:${EMAIL_BRAND.text};">${escapeHtml(body)}</p>
        </td>
      </tr>
    </table>`
}

export function renderEmail({ preheader = "", eyebrow = "", title = "", intro = "", bodyHtml = "", footerNote = "", preview = false }) {
  const base = appBaseUrl()
  const year = new Date().getFullYear()
  const logo = emailLogoForMessage({ preview })
  const warning = logo.warning
    ? `<p style="margin:0 0 12px;padding:10px 12px;background:#FFF7ED;border:1px solid #FDBA74;border-radius:10px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.45;color:#9A3412;">${escapeHtml(EMAIL_LOGO_WARNING)}</p>`
    : ""
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title || EMAIL_BRAND.name)}</title>
</head>
<body style="margin:0;padding:0;background:${EMAIL_BRAND.page};">
  <div style="display:none;max-height:0;overflow:hidden;color:${EMAIL_BRAND.page};">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${EMAIL_BRAND.page};">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
          <tr>
            <td bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid ${EMAIL_BRAND.border};border-radius:16px;padding:16px 18px;">
              ${warning}
              <img src="${escapeHtml(logo.src)}" alt="${EMAIL_BRAND.name}" width="240" height="83" style="display:block;width:240px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;">
              <p style="margin:10px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:${EMAIL_BRAND.muted};">${escapeHtml(EMAIL_BRAND.tagline)}</p>
            </td>
          </tr>
          <tr>
            <td style="background:${EMAIL_BRAND.card};border:1px solid ${EMAIL_BRAND.border};border-radius:20px;padding:28px 22px;">
              ${eyebrow ? `<p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${EMAIL_BRAND.emerald};">${escapeHtml(eyebrow)}</p>` : ""}
              <h1 style="margin:0 0 12px;font-family:Georgia,serif;font-size:28px;line-height:1.25;color:${EMAIL_BRAND.forest};">${escapeHtml(title)}</h1>
              ${intro ? `<p style="margin:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:${EMAIL_BRAND.text};">${escapeHtml(intro)}</p>` : ""}
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 8px 8px;">
              <p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:${EMAIL_BRAND.muted};">${escapeHtml(footerNote || `You're receiving this email because you have a ${EMAIL_BRAND.name} account.`)}</p>
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;">
                <a href="${escapeHtml(base)}" style="color:${EMAIL_BRAND.emerald};text-decoration:underline;">Website</a>
                &nbsp;·&nbsp;
                <a href="mailto:hello@travelplan.app" style="color:${EMAIL_BRAND.emerald};text-decoration:underline;">Support</a>
                &nbsp;·&nbsp;
                <a href="${escapeHtml(base)}/privacy" style="color:${EMAIL_BRAND.emerald};text-decoration:underline;">Privacy</a>
                &nbsp;·&nbsp;
                <a href="${escapeHtml(base)}/terms" style="color:${EMAIL_BRAND.emerald};text-decoration:underline;">Terms</a>
              </p>
              <p style="margin:10px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:${EMAIL_BRAND.muted};">© ${year} ${EMAIL_BRAND.name}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}
