const PERMANENT_CODES = new Set([501, 550, 551, 552, 553, 554])

/**
 * Gmail/SMTP: mailbox missing and bad addresses must not be retried.
 * Timeouts, greylisting, and 4xx responses can be retried a few times.
 */
export function classifySmtpError(error) {
  const responseCode = Number(error?.responseCode || error?.code || 0)
  const text = `${error?.response || ""} ${error?.message || ""}`.toLowerCase()
  const permanentText = /address not found|user unknown|mailbox unavailable|mailbox does not exist|no such user|invalid recipient|recipient address rejected|5\.1\.1/.test(text)
  if (permanentText || PERMANENT_CODES.has(responseCode)) {
    return { permanent: true, code: responseCode || "permanent" }
  }
  const transient = [421, 450, 451, 452, 429].includes(responseCode) || /timeout|econn|etimedout|eai_again|temporar|try again|rate/.test(text)
  return { permanent: false, transient: transient || responseCode === 0, code: responseCode || "transient" }
}

export function deliveryFromSmtp(info) {
  const accepted = Array.isArray(info?.accepted) ? info.accepted.length : 0
  const rejected = Array.isArray(info?.rejected) ? info.rejected.length : 0
  return {
    messageId: info?.messageId || "",
    accepted,
    rejected,
    responseCode: info?.responseCode || null,
  }
}
