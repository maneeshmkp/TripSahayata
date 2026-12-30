/**
 * Curated browsing facts. Not live inventory, prices, or ratings.
 * Photographs are local copies of files whose subject was checked against the
 * Wikimedia Commons description and by looking at the picture. The two Taj Mahal
 * files are Unsplash photographs that show the monument. See CATALOG_IMAGES.
 */

const photo = (file, alt, credit) => ({
  url: `/discovery/${file}`,
  alt,
  credit,
})

export const CATALOG_IMAGES = {
  manaliTown: photo(
    "manali-town.jpg",
    "Gurdwara and mountains in Manali, Himachal Pradesh",
    "Wikimedia Commons, CC BY-SA 4.0",
  ),
  srinagar: photo(
    "srinagar-dal-lake.jpg",
    "Srinagar and Dal Lake from Shankaracharya Hill",
    "KennyOMG, CC BY-SA 3.0, via Wikimedia Commons",
  ),
  hawaMahal: photo(
    "jaipur-hawa-mahal.jpg",
    "Hawa Mahal, the Palace of Winds, in Jaipur",
    "Chainwit, CC BY-SA 4.0, via Wikimedia Commons",
  ),
  johariBazaar: photo(
    "jaipur-johari-bazaar.jpg",
    "Johari Bazaar in the old city of Jaipur",
    "Ramesh Lalwani, CC BY 2.0, via Wikimedia Commons",
  ),
  jaipurFoodVendor: photo(
    "jaipur-food-vendor.jpg",
    "A snack vendor in Jaipur. Not a selected restaurant.",
    "Dudva, CC0, via Wikimedia Commons",
  ),
  amberFort: photo(
    "amber-fort.jpg",
    "Amber Fort, Jaipur",
    "A.Savin, Free Art License, via Wikimedia Commons",
  ),
  albertHall: photo(
    "albert-hall.jpg",
    "Albert Hall Museum, Jaipur",
    "A.Savin, Free Art License, via Wikimedia Commons",
  ),
  tajMahal: photo(
    "taj-mahal.jpg",
    "Taj Mahal, Agra, seen from the reflecting pool",
    "Unsplash",
  ),
  tajMahalGateway: photo(
    "taj-mahal-gateway.jpg",
    "Taj Mahal, Agra, seen through the main gateway",
    "Unsplash",
  ),
  candolim: photo(
    "candolim-beach.jpg",
    "Candolim Beach, North Goa",
    "Wikimedia Commons, CC BY-SA 4.0",
  ),
  baga: photo(
    "baga-beach.jpg",
    "Baga Beach, North Goa, at sunset",
    "Wikimedia Commons, CC BY-SA 4.0",
  ),
  rishikeshBridge: photo(
    "rishikesh-laxman-jhula.jpg",
    "Laxman Jhula and the welcome sign at Rishikesh",
    "Wikimedia Commons, CC BY-SA 3.0",
  ),
  rishikeshRiver: photo(
    "rishikesh-ganga.jpg",
    "The Ganga below Laxman Jhula in Rishikesh",
    "Dey.sandip, CC BY-SA 4.0, via Wikimedia Commons",
  ),
  dalShikara: photo(
    "dal-lake-shikara.jpg",
    "A shikara on Dal Lake, Srinagar",
    "Fulvio Spada, CC BY-SA 2.0, via Wikimedia Commons",
  ),
  houseboats: photo(
    "dal-lake-houseboats.jpg",
    "Houseboats on Dal Lake, Srinagar. An example of this stay type, not a reserved boat.",
    "Dashrathgoyal85, CC BY-SA 4.0, via Wikimedia Commons",
  ),
  solang: photo(
    "solang-valley.jpg",
    "Solang Valley, near Manali, Himachal Pradesh",
    "Wikimedia Commons, CC BY 4.0",
  ),
  gulmarg: photo(
    "gulmarg-gondola.jpg",
    "Gulmarg Gondola, Kashmir",
    "Skywayman9, CC BY-SA 3.0, via Wikimedia Commons",
  ),
  hotelRoom: photo(
    "example-hotel-room.jpg",
    "Example of a hotel bedroom. Not a listed property.",
    "Tess Mattew, CC BY-SA 4.0, via Wikimedia Commons",
  ),
  hostelDorm: photo(
    "example-hostel-dorm.jpg",
    "Example of a hostel dormitory. Not a listed property.",
    "Sgroey, CC BY 4.0, via Wikimedia Commons",
  ),
  resortPool: photo(
    "example-resort-pool.jpg",
    "Example of a resort swimming pool. Not a listed property.",
    "Timothy A. Gonsalves, CC BY-SA 4.0, via Wikimedia Commons",
  ),
}

/** Same file only where both cards are the same confirmed place and no second photo exists. */
export const INTENTIONAL_SHARED_IMAGES = [["manali", "manali-5"]]

/** Subjects with no photograph that actually shows that subject. */
export const CATALOG_IMAGE_GAPS = {}

export const CURATED_DESTINATIONS = [
  {
    id: "manali",
    name: "Manali",
    region: "Himachal Pradesh",
    description: "A Kullu valley town used as a base for mountain walks and Solang Valley.",
    category: "nature",
    image: CATALOG_IMAGES.manaliTown,
  },
  {
    id: "srinagar",
    name: "Srinagar",
    region: "Kashmir",
    description: "The city on Dal Lake, used as a base for the Kashmir valley.",
    category: "nature",
    image: CATALOG_IMAGES.srinagar,
  },
  {
    id: "jaipur",
    name: "Jaipur",
    region: "Rajasthan",
    description: "Rajasthan's capital, known for its old city and Amber Fort.",
    category: "culture",
    image: CATALOG_IMAGES.hawaMahal,
  },
  {
    id: "agra",
    name: "Agra",
    region: "Uttar Pradesh",
    description: "The city of the Taj Mahal, beside the Yamuna.",
    category: "culture",
    image: CATALOG_IMAGES.tajMahal,
  },
  {
    id: "goa",
    name: "Goa",
    region: "India",
    description: "A coastal state with beaches along the Arabian Sea.",
    category: "nature",
    image: CATALOG_IMAGES.candolim,
  },
  {
    id: "rishikesh",
    name: "Rishikesh",
    region: "Uttarakhand",
    description: "A town on the Ganges known for its riverbank and ashrams.",
    category: "temples",
    image: CATALOG_IMAGES.rishikeshBridge,
  },
]

export const STAY_CATEGORIES = [
  {
    id: "hotels",
    name: "Hotels",
    description: "Search live hotel results for a city you choose. A price is shown only when the provider returns one. The photograph is an example of a hotel room, not a listed property.",
    kind: "hotels",
    image: CATALOG_IMAGES.hotelRoom,
  },
  {
    id: "hostels",
    name: "Hostels",
    description: "Search live stays, then look for hostel-style properties in those results. This card is not a vacancy list. The photograph is an example of a dormitory.",
    kind: "hotels",
    image: CATALOG_IMAGES.hostelDorm,
  },
  {
    id: "resorts",
    name: "Resorts",
    description: "Search live stays, then look for resort-style properties in those results. Availability is not confirmed here. The photograph is an example of a resort pool.",
    kind: "hotels",
    image: CATALOG_IMAGES.resortPool,
  },
  {
    id: "houseboats",
    name: "Houseboats",
    description: "Houseboats are a common stay around Dal Lake. Search live stays in Srinagar; this card does not reserve one.",
    kind: "hotels",
    destination: "Srinagar",
    image: CATALOG_IMAGES.houseboats,
  },
]

export const CURATED_ATTRACTIONS = [
  {
    id: "taj-mahal",
    name: "Taj Mahal",
    destination: "Agra",
    category: "culture",
    description: "A marble mausoleum on the Yamuna in Agra. Hours and ticket prices are not listed here.",
    image: CATALOG_IMAGES.tajMahalGateway,
  },
  {
    id: "amber-fort",
    name: "Amber Fort",
    destination: "Jaipur",
    category: "culture",
    description: "A hill fort above Jaipur. Confirm hours and tickets before you go.",
    image: CATALOG_IMAGES.amberFort,
  },
  {
    id: "dal-lake",
    name: "Dal Lake",
    destination: "Srinagar",
    category: "nature",
    description: "A lake in Srinagar. Boat rides and stay availability are not confirmed here.",
    image: CATALOG_IMAGES.dalShikara,
  },
  {
    id: "solang",
    name: "Solang Valley",
    destination: "Manali",
    category: "adventure",
    description: "A valley near Manali used for mountain activities. Conditions change with the season.",
    image: CATALOG_IMAGES.solang,
  },
  {
    id: "baga",
    name: "Baga Beach",
    destination: "Goa",
    category: "nature",
    description: "A beach in North Goa. This card does not list services or conditions.",
    image: CATALOG_IMAGES.baga,
  },
  {
    id: "ganga",
    name: "Ganga riverbank",
    destination: "Rishikesh",
    category: "temples",
    description: "The Ganges riverbank in Rishikesh, known for evening aarti. Times are not confirmed here.",
    image: CATALOG_IMAGES.rishikeshRiver,
  },
  {
    id: "albert-hall",
    name: "Albert Hall Museum",
    destination: "Jaipur",
    category: "museums",
    description: "A public museum in Jaipur. Opening hours are not listed here.",
    image: CATALOG_IMAGES.albertHall,
  },
  {
    id: "jaipur-food",
    name: "Old city food lanes",
    destination: "Jaipur",
    category: "food",
    description: "A suggestion to look for food in Jaipur's old city. No restaurant is selected.",
    image: CATALOG_IMAGES.jaipurFoodVendor,
  },
]

export const TRIP_IDEAS = [
  {
    id: "jaipur-3",
    title: "3-day Jaipur getaway",
    destination: "Jaipur",
    days: 3,
    highlights: ["Old city", "Amber Fort area", "Departure day"],
    image: CATALOG_IMAGES.johariBazaar,
  },
  {
    id: "manali-5",
    title: "5-day Manali adventure",
    destination: "Manali",
    days: 5,
    highlights: ["Arrival in the valley", "Solang Valley or a local walk", "Open day", "Departure"],
    image: CATALOG_IMAGES.manaliTown,
  },
  {
    id: "kashmir-4",
    title: "Kashmir scenic escape",
    destination: "Srinagar",
    days: 4,
    highlights: ["Dal Lake area", "A day around Srinagar", "Departure"],
    image: CATALOG_IMAGES.gulmarg,
  },
]

export const ATTRACTION_CATEGORIES = ["nature", "culture", "food", "temples", "museums", "adventure"]
