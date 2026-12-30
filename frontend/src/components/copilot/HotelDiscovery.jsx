"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useFx } from "../../context/FxContext"
import { hotelPriceBasisLabel, listedHotelPrice } from "../../utils/copilotPrice"
import { hotelCardImageSize, hotelCardImageUrl, hotelCardLayout } from "../../utils/hotelPhoto"
import { compareHotelRows, discoveryGridColumns, discoveryMapLayoutKey, discoveryPresentation, discoveryResizeEnabled, discoveryResultTitle, hotelMapMarkers, markerForHotel, readDiscoveryColumns, resizeDiscoveryColumns, writeDiscoveryColumns } from "../../utils/hotelDiscoveryView"
import HotelDiscoveryMap from "./HotelDiscoveryMap"

function stayImage(hotel) {
  return hotelCardImageUrl(hotel?.image)
}

function StayDetails({ hotel, data, amount, basis, link, reason, selected, compared, onSelect, onCompare }) {
  const { formatDisplay } = useFx()
  return (
      <div className="min-w-0 flex-1 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="min-w-0 flex-1 break-words font-heading text-base font-semibold leading-snug text-foreground">{hotel.name}</h3>
          {amount != null ? (
            <p className="shrink-0 text-right text-base font-semibold text-[#14532d]">
              {formatDisplay(amount, hotel.currency || data.currency || "INR").label}
              {basis ? <span className="block text-xs font-medium text-muted-foreground">{basis}</span> : null}
            </p>
          ) : (
            <p className="shrink-0 text-xs text-muted-foreground">Price not returned</p>
          )}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {Number(hotel.rating) > 0 ? `★ ${hotel.rating}` : "Rating not returned"}
          {hotel.reviewCount ? ` · ${hotel.reviewCount} reviews` : ""}
          {hotel.hotelClass ? ` · ${hotel.hotelClass}-star` : ""}
          {hotel.propertyType ? ` · ${hotel.propertyType}` : ""}
        </p>
        {hotel.amenities?.length ? <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{hotel.amenities.join(" · ")}</p> : null}
        {reason ? <p className="mt-2 text-sm leading-relaxed text-foreground">{reason}</p> : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {link.startsWith("https://") ? (
            <a href={link} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-full bg-[#14532d] px-4 text-sm font-semibold text-white hover:bg-[#0b3b24]">
              View source
            </a>
          ) : (
            <span className="text-xs text-muted-foreground">Source link not returned</span>
          )}
          <button type="button" className="min-h-10 rounded-full px-2 text-sm font-semibold text-[#14532d]" onClick={() => onSelect?.(hotel.id)}>
            {selected ? "Selected on map" : "Show on map"}
          </button>
          <button type="button" className="min-h-10 rounded-full px-2 text-sm font-semibold text-[#14532d]" aria-pressed={compared} onClick={() => onCompare?.(hotel.id)}>
            {compared ? "In compare" : "Compare"}
          </button>
        </div>
      </div>
  )
}

function StayCard({ hotel, data, selected, compared, onSelect, onCompare }) {
  const [imageFailed, setImageFailed] = useState(false)
  const [natural, setNatural] = useState({ width: 0, height: 0 })
  const [cardWidth, setCardWidth] = useState(0)
  const [rowHeight, setRowHeight] = useState(0)
  const cardRef = useRef(null)
  const detailsRef = useRef(null)
  const amount = listedHotelPrice(hotel)
  const basis = hotelPriceBasisLabel(hotel)
  const image = stayImage(hotel)
  const link = String(hotel.bookingLink || hotel.bookingUrl || "")
  const reason = hotel.reason && hotel.reason !== data?.limitation ? hotel.reason : ""
  const frame = hotelCardLayout({ naturalWidth: natural.width, naturalHeight: natural.height, cardWidth })
  const photoSize = hotelCardImageSize(frame, { naturalWidth: natural.width, naturalHeight: natural.height, rowHeight })
  const showImage = Boolean(image) && !imageFailed

  useEffect(() => {
    setImageFailed(false)
    setNatural({ width: 0, height: 0 })
  }, [image])

  useEffect(() => {
    const node = cardRef.current
    if (!node || typeof ResizeObserver === "undefined") return undefined
    const measure = () => {
      const next = node.clientWidth
      setCardWidth((current) => (current === next ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const node = detailsRef.current
    if (!node || typeof ResizeObserver === "undefined") return undefined
    const measure = () => {
      const next = node.offsetHeight
      setRowHeight((current) => (current === next ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [image, reason])

  return (
    <article
      ref={cardRef}
      data-layout="horizontal"
      className={`flex min-w-0 items-stretch overflow-hidden rounded-2xl border bg-card ${selected ? "border-[#14532d] ring-2 ring-[#14532d]" : "border-border"}`}
      id={`hotel-${hotel.id || hotel.name}`}
    >
      {showImage ? (
        <div className="relative shrink-0 self-start overflow-hidden" style={{ width: photoSize.imageWidth, height: photoSize.imageHeight }}>
          <img
            src={image}
            alt={hotel.name ? `Photo of ${hotel.name}` : ""}
            width={photoSize.imageWidth}
            height={photoSize.imageHeight}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover object-center"
            onLoad={(event) => {
              const photoNode = event.currentTarget
              setNatural({ width: photoNode.naturalWidth, height: photoNode.naturalHeight })
            }}
            onError={() => setImageFailed(true)}
          />
        </div>
      ) : null}
      <div ref={detailsRef} className="min-w-0 flex-1">
        <StayDetails
          hotel={hotel}
          data={data}
          amount={amount}
          basis={basis}
          link={link}
          reason={reason}
          selected={selected}
          compared={compared}
          onSelect={onSelect}
          onCompare={onCompare}
        />
      </div>
    </article>
  )
}

function ComparisonTable({ hotels }) {
  const table = compareHotelRows(hotels)
  if (table.names.length < 2) {
    return <p className="text-sm text-muted-foreground">Select at least two stays to compare. Only returned fields are shown.</p>
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[280px] text-left text-xs">
        <thead>
          <tr>
            <th className="p-2 font-medium text-muted-foreground">Field</th>
            {table.names.map((name) => (
              <th key={name} className="p-2 font-semibold text-foreground">{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.label} className="border-t border-border">
              <th className="p-2 font-medium text-muted-foreground">{row.label}</th>
              {row.values.map((value, index) => (
                <td key={`${row.label}-${index}`} className="p-2 text-foreground">{value || "Not returned"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Results({ data, selectedId, compareIds, compareOn, onCompareToggle, onSelect, onCompare, mapToggle, earlier, onShowLatest, priceNotice }) {
  const hotels = data?.hotels || []
  const compared = hotels.filter((hotel) => compareIds.includes(hotel.id))
  const title = discoveryResultTitle(data?.preference, data?.destination)
  useEffect(() => {
    if (!selectedId) return
    document.getElementById(`hotel-${selectedId}`)?.scrollIntoView({ block: "nearest" })
  }, [selectedId])
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="shrink-0 border-b border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="break-words font-heading text-lg font-semibold leading-tight text-foreground">{data?.preference ? `Results for “${title}”` : title}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {data?.source || "provider"}
              {data?.checkIn && data?.checkOut ? ` · ${data.checkIn} to ${data.checkOut}` : ""}
              {data?.guests ? ` · ${data.guests} adults` : ""}
            </p>
            {priceNotice ? <p className="mt-2 text-sm font-medium text-[#14532d]">{priceNotice}</p> : null}
            {earlier ? (
              <button type="button" onClick={onShowLatest} className="mt-2 text-sm font-semibold text-[#14532d]">
                Show latest results
              </button>
            ) : null}
          </div>
          <button
            type="button"
            aria-pressed={compareOn}
            onClick={onCompareToggle}
            className={`shrink-0 rounded-full border px-3 py-2 text-sm font-semibold ${compareOn ? "border-[#14532d] bg-[#14532d] text-white" : "border-border text-foreground"}`}
          >
            Compare
          </button>
        </div>
        {mapToggle}
        {data?.limitation ? <p className="mt-2 text-sm leading-relaxed text-foreground">{data.limitation}</p> : null}
        {compareOn ? (
          <div className="mt-3 max-h-40 overflow-auto">
            {compared.length >= 2 ? <ComparisonTable hotels={compared} /> : <p className="text-sm text-muted-foreground">Select at least two stays. Only returned fields are shown.</p>}
          </div>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {hotels.length === 0 ? (
          <p className="text-sm text-muted-foreground">No stay matched this refinement. Nothing was invented to fill the list.</p>
        ) : (
          hotels.map((hotel) => (
            <StayCard
              key={hotel.id || hotel.name}
              hotel={hotel}
              data={data}
              selected={selectedId === hotel.id}
              compared={compareIds.includes(hotel.id)}
              onSelect={onSelect}
              onCompare={onCompare}
            />
          ))
        )}
      </div>
    </div>
  )
}

function columnStorage() {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

function ColumnHandle({ label, value, min, max, onBegin, onMove }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      className="z-10 w-2 shrink-0 cursor-col-resize bg-[#e6e8ee] hover:bg-[#14532d]/35 focus:outline-none focus-visible:bg-[#14532d]"
      onPointerDown={(event) => {
        event.preventDefault()
        onBegin()
        const startX = event.clientX
        event.currentTarget.setPointerCapture(event.pointerId)
        const move = (ev) => onMove(ev.clientX - startX, false)
        const up = (ev) => {
          onMove(ev.clientX - startX, true)
          event.currentTarget.removeEventListener("pointermove", move)
          event.currentTarget.removeEventListener("pointerup", up)
        }
        event.currentTarget.addEventListener("pointermove", move)
        event.currentTarget.addEventListener("pointerup", up)
      }}
      onKeyDown={(event) => {
        const step = event.key === "ArrowRight" ? 16 : event.key === "ArrowLeft" ? -16 : 0
        if (!step) return
        event.preventDefault()
        onBegin()
        onMove(step, true)
      }}
    />
  )
}

export default function HotelDiscoveryFrame({ hotelCard, onDiscovery, presentation = "workspace", className = "", earlier = false, onShowLatest, priceNotice = "", resultKey = "", children }) {
  const frameRef = useRef(null)
  const [width, setWidth] = useState(() => (typeof window === "undefined" ? 1280 : window.innerWidth))
  const [tab, setTab] = useState("chat")
  const [selectedId, setSelectedId] = useState(null)
  const [compareIds, setCompareIds] = useState([])
  const [compareOn, setCompareOn] = useState(false)
  const [selectionKey, setSelectionKey] = useState(resultKey)
  if (selectionKey !== resultKey) {
    setSelectionKey(resultKey)
    setSelectedId(null)
    setCompareIds([])
  }
  const [showMap, setShowMap] = useState(false)
  const [columns, setColumns] = useState(() => readDiscoveryColumns(columnStorage()) || { chat: 360, map: 320, results: 600 })
  const columnsRef = useRef(columns)
  const dragRef = useRef(null)
  columnsRef.current = columns
  const data = hotelCard?.data
  const hotels = data?.hotels || []
  const markers = useMemo(() => hotelMapMarkers(hotels), [hotels])
  const viewportWidth = typeof window === "undefined" ? width : window.innerWidth
  const mode = presentation === "embedded"
    ? "embedded"
    : discoveryPresentation({ workspaceMode: "full", viewportWidth: presentation === "workspace" ? viewportWidth : width }).mode

  useEffect(() => {
    onDiscovery?.(presentation !== "embedded" && Boolean(data))
  }, [data, onDiscovery, presentation])

  useEffect(() => {
    const node = frameRef.current
    if (!node) return undefined
    const measure = () => {
      const next = node.getBoundingClientRect().width
      if (next > 0) setWidth(next)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [data])

  useEffect(() => {
    setSelectedId(null)
    setCompareIds([])
  }, [resultKey])

  useEffect(() => {
    if (selectedId && !markerForHotel(markers, selectedId)) setSelectedId(null)
  }, [markers, selectedId])

  useEffect(() => {
    setCompareOn(data?.preference === "compare")
  }, [data?.preference])

  function columnViewport() {
    return Math.max(0, (frameRef.current?.clientWidth || 0) - 16)
  }

  function applyColumns(base, divider, delta, commit) {
    const next = resizeDiscoveryColumns({
      chat: base.chat,
      map: base.map,
      viewport: columnViewport() || 1280,
      divider,
      delta,
    })
    setColumns(next)
    if (commit) writeDiscoveryColumns(columnStorage(), next)
  }

  function toggleCompare(id) {
    if (!id) return
    setCompareIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(0, 4)))
  }

  if (!data || mode === "embedded") return <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${className}`}>{children}</div>

  const mapToggle = mode === "split" ? (
    <button type="button" className="mt-2 text-sm font-semibold text-[#14532d]" onClick={() => setShowMap(true)}>
      Open map
    </button>
  ) : null
  const results = (
    <Results
      data={data}
      selectedId={selectedId}
      compareIds={compareIds}
      compareOn={compareOn}
      onCompareToggle={() => setCompareOn((current) => !current)}
      onSelect={setSelectedId}
      onCompare={toggleCompare}
      mapToggle={mapToggle}
      earlier={earlier}
      priceNotice={priceNotice}
      onShowLatest={onShowLatest}
    />
  )
  const map = (
    <HotelDiscoveryMap
      markers={markers}
      selectedId={selectedId}
      onSelect={setSelectedId}
      layoutKey={discoveryResizeEnabled(mode) ? discoveryMapLayoutKey(columns) : ""}
    />
  )

  if (mode === "columns") {
    return (
      <div ref={frameRef} className={`flex h-full min-h-0 min-w-0 flex-1 overflow-hidden ${className}`}>
        <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden" style={{ width: columns.chat }}>{children}</div>
        <ColumnHandle
          label="Resize chat and results"
          value={columns.chat}
          min={280}
          max={560}
          onBegin={() => { dragRef.current = { divider: "chat", chat: columnsRef.current.chat, map: columnsRef.current.map } }}
          onMove={(delta, commit) => dragRef.current && applyColumns(dragRef.current, dragRef.current.divider, delta, commit)}
        />
        <div className="h-full min-h-0 min-w-0 flex-1 overflow-hidden">{results}</div>
        <ColumnHandle
          label="Resize results and map"
          value={columns.map}
          min={240}
          max={720}
          onBegin={() => { dragRef.current = { divider: "map", chat: columnsRef.current.chat, map: columnsRef.current.map } }}
          onMove={(delta, commit) => dragRef.current && applyColumns(dragRef.current, dragRef.current.divider, delta, commit)}
        />
        <div className="relative h-full min-h-0 overflow-hidden" style={{ width: columns.map }}>{map}</div>
      </div>
    )
  }

  if (mode === "split") {
    return (
      <div ref={frameRef} className={`grid h-full min-h-0 min-w-0 flex-1 overflow-hidden ${className}`} style={{ gridTemplateColumns: discoveryGridColumns("split") }}>
        <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-r border-border">{children}</div>
        {showMap ? (
          <div className="relative h-full min-h-0 min-w-0 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMap(false)}
              className="absolute left-3 top-3 z-[3] rounded-full bg-white px-3 py-2 text-sm font-semibold text-[#14532d] shadow"
            >
              Show stays
            </button>
            {map}
          </div>
        ) : (
          <div className="h-full min-h-0 min-w-0 overflow-hidden">{results}</div>
        )}
      </div>
    )
  }

  return (
    <div ref={frameRef} className={`flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${className}`}>
      <div role="tablist" aria-label="Hotel discovery" className="flex shrink-0 gap-1 border-b border-border p-2">
        {[
          ["chat", "Chat"],
          ["results", "Stays"],
          ["map", "Map"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`min-h-11 flex-1 rounded-full text-sm font-semibold ${tab === id ? "bg-[#14532d] text-white" : "text-muted-foreground"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === "chat" ? <div className="flex h-full min-h-0 flex-col">{children}</div> : tab === "map" ? map : results}
      </div>
    </div>
  )
}
