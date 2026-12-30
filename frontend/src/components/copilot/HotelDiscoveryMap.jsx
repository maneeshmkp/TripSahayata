"use client"

import { useEffect, useMemo } from "react"
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet"
import L from "leaflet"
import "leaflet/dist/leaflet.css"

function pinIcon(selected) {
  const size = selected ? 22 : 14
  const color = selected ? "#14532d" : "#0b3b24"
  return L.divIcon({
    className: "",
    html: `<div style="width:${size}px;height:${size}px;border-radius:999px;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

function FitAndFocus({ markers, selected, layoutKey }) {
  const map = useMap()
  const key = markers.map((marker) => marker.id).join("|")
  useEffect(() => {
    const id = window.setTimeout(() => map.invalidateSize(), 40)
    return () => window.clearTimeout(id)
  }, [map, layoutKey])
  useEffect(() => {
    if (!markers.length) return
    if (selected) {
      map.flyTo([selected.lat, selected.lng], 14, { duration: 0.35 })
      return
    }
    if (markers.length === 1) {
      map.setView([markers[0].lat, markers[0].lng], 13)
      return
    }
    map.fitBounds(L.latLngBounds(markers.map((marker) => [marker.lat, marker.lng])), { padding: [32, 32] })
  }, [map, key, selected, markers])
  return null
}

export default function HotelDiscoveryMap({ markers = [], selectedId, onSelect, layoutKey = "" }) {
  const selected = useMemo(() => markers.find((marker) => marker.id === selectedId) || null, [markers, selectedId])
  if (!markers.length) {
    return (
      <div className="flex h-full min-h-[240px] items-center justify-center p-4 text-center text-sm text-muted-foreground">
        The provider did not return coordinates for these stays, so there is no map pin.
      </div>
    )
  }
  const center = selected || markers[0]
  return (
    <div className="hotel-discovery-map relative z-0 h-full min-h-0 w-full isolate overflow-hidden">
    <MapContainer center={[center.lat, center.lng]} zoom={13} scrollWheelZoom className="h-full w-full" style={{ height: "100%", width: "100%" }}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitAndFocus markers={markers} selected={selected} layoutKey={layoutKey} />
      {markers.map((marker) => (
        <Marker
          key={marker.id}
          position={[marker.lat, marker.lng]}
          icon={pinIcon(marker.id === selectedId)}
          eventHandlers={{ click: () => onSelect?.(marker.id) }}
        >
          <Popup>
            <span className="font-medium">{marker.title}</span>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
    </div>
  )
}
