export function hotelCardImageUrl(url) {
  const value = String(url || "").trim()
  return value.startsWith("https://") ? value : ""
}

const DESKTOP_MIN_WIDTH = 220
const DESKTOP_MAX_WIDTH = 280
const FRAME_HEIGHT_RATIO = 0.75

/**
 * Every stay card is image-left, details-right.
 * The left frame is about 220–280px on a typical results column, narrower when
 * that column shrinks, and never larger than the source bitmap.
 */
export function hotelCardLayout({ naturalWidth, naturalHeight, cardWidth, boxWidth } = {}) {
  const width = Number(naturalWidth)
  const height = Number(naturalHeight)
  const card = Number(cardWidth ?? boxWidth)
  const known = Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
  const targetWidth = targetFrameWidth(card)
  const targetHeight = Math.max(1, Math.round(targetWidth * FRAME_HEIGHT_RATIO))
  if (!known) {
    return {
      layout: "horizontal",
      fit: "cover",
      imageWidth: targetWidth,
      imageHeight: targetHeight,
      measured: false,
    }
  }
  const scale = Math.min(1, width / targetWidth, height / targetHeight)
  return {
    layout: "horizontal",
    fit: "cover",
    imageWidth: Math.min(width, Math.max(1, Math.round(targetWidth * scale))),
    imageHeight: Math.min(height, Math.max(1, Math.round(targetHeight * scale))),
    measured: true,
  }
}

/** Grow a large photo to the row height. A small bitmap stays at its own frame. */
export function hotelCardImageSize(frame, { naturalWidth, naturalHeight, rowHeight } = {}) {
  const row = Number(rowHeight)
  const width = Number(naturalWidth)
  const height = Number(naturalHeight)
  const baseWidth = frame?.imageWidth || 0
  const baseHeight = frame?.imageHeight || 0
  const canFill = Boolean(frame?.measured)
    && baseWidth > 0
    && Number.isFinite(row)
    && row > baseHeight
    && width >= baseWidth
    && height >= row
  return {
    imageWidth: baseWidth,
    imageHeight: canFill ? Math.round(row) : baseHeight,
    fillRow: canFill,
  }
}

function targetFrameWidth(card) {
  const known = Number.isFinite(card) && card > 0
  if (!known) return 240
  const reserve = card >= 520 ? 200 : 156
  const room = card - reserve
  const preferred = card >= 520
    ? Math.min(DESKTOP_MAX_WIDTH, Math.max(DESKTOP_MIN_WIDTH, room))
    : Math.min(DESKTOP_MIN_WIDTH, Math.max(96, room))
  const fitted = room < 96 ? Math.max(72, Math.min(96, Math.floor(card * 0.38))) : preferred
  return Math.max(1, Math.min(fitted, card - 1))
}
