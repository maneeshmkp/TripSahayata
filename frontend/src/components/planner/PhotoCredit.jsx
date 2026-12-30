/** Required photo credit, overlaid on the image so the card does not grow an extra row. */
export default function PhotoCredit({ image }) {
  const credit = typeof image?.credit === "string" ? image.credit.trim() : ""
  if (!credit) return null
  const className =
    "pointer-events-auto line-clamp-2 text-[0.6875rem] font-medium leading-snug text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
  return (
    <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-2.5 pt-8">
      {image.source ? (
        <a href={image.source} target="_blank" rel="noreferrer" className={`${className} underline-offset-2 hover:underline`}>
          {credit}
        </a>
      ) : (
        <span className={className}>{credit}</span>
      )}
    </figcaption>
  )
}
