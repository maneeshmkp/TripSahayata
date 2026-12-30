/** First provider amount on a hotel offer. Missing or zero amounts stay unavailable. */
export function listedHotelPrice(hotel) {
  for (const value of [hotel?.price, hotel?.pricePerNight, hotel?.totalPrice]) {
    const amount = Number(value)
    if (Number.isFinite(amount) && amount > 0) return amount
  }
  return null
}

export function hotelPriceBasis(hotel) {
  if (hotel?.priceBasis === "per_night" || hotel?.priceBasis === "total_stay") return hotel.priceBasis
  const amount = listedHotelPrice(hotel)
  if (amount == null) return null
  if (Number(hotel?.pricePerNight) > 0 && Number(hotel.pricePerNight) === amount) return "per_night"
  if (Number(hotel?.totalPrice) > 0 && Number(hotel.totalPrice) === amount) return "total_stay"
  return null
}

export function hotelPriceBasisLabel(hotel) {
  const basis = hotelPriceBasis(hotel)
  if (basis === "per_night") return "per night"
  if (basis === "total_stay") return "for the stay"
  return ""
}
