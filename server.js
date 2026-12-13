import express from "express";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

if (!process.env.GEMINI_API_KEY) {
  console.error("ERROR: GEMINI_API_KEY is missing in .env");
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const REFUSAL_MESSAGE =
  "I'm RASA NAIC, and I can only suggest travel destinations, itineraries, food spots, and travel guidance inside Naic, Cavite. What would you like to explore in Naic?";

// ===== ACTIONABLE LOCATION — NEW =====
// Town proper = fixed reference for ALL travel times. Every suggestion is measured from here.
// Coordinates below are verified pins. NEVER invent a street/house number — Naic does not use them.
const TOWN_PROPER = { lat: 14.3178, lng: 120.7675, name: "Naic Town Plaza / town proper" };
function haversineKm(aLat, aLng, bLat, bLng) {
  const R = 6371, dLat = (bLat - aLat) * Math.PI / 180, dLng = (bLng - aLng) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function travelFromTown(lat, lng) {
  const km = haversineKm(TOWN_PROPER.lat, TOWN_PROPER.lng, lat, lng);
  const triMin = Math.max(3, Math.round((km / 20) * 60)); // tricycle ~20 km/h in town, estimate
  const how = km < 0.8 ? "Walkable from town proper" : km < 3 ? "Short tricycle ride" : "Tricycle / jeep ride";
  return { km: km.toFixed(1), triMin, how };
}
// Verified pins: name -> { lat, lng, barangay, road }
const PLACE_COORDS = {
  "Naic Church": { lat: 14.3180, lng: 120.7685, barangay: "Brgy. Poblacion", road: "Antero Soriano Highway, in front of Naic Town Plaza" },
  "Diocesan Shrine and Parish of the Immaculate Conception (Naic Church)": { lat: 14.3180, lng: 120.7685, barangay: "Brgy. Poblacion", road: "Antero Soriano Highway, in front of Naic Town Plaza" },
  "Casa Hacienda de Naic": { lat: 14.3225, lng: 120.7650, barangay: "Brgy. Poblacion", road: "Antero Soriano Highway, near Naic Church" },
  "Naic Town Plaza & Poblacion": { lat: 14.3178, lng: 120.7675, barangay: "Brgy. Poblacion", road: "Antero Soriano Highway, beside Naic Church" },
  "Naic Municipal Hall & Naic Public Library": { lat: 14.3170, lng: 120.7692, barangay: "Brgy. Poblacion", road: "Antero Soriano Highway, beside Town Plaza" },
  "Naic Public Market Eateries": { lat: 14.3160, lng: 120.7660, barangay: "Brgy. Poblacion", road: "Antero Soriano Highway, behind Town Plaza" },
  "Torres Farm Hotel and Resort": { lat: 14.3020, lng: 120.7730, barangay: "Brgy. Timalan", road: "Governor's Drive, from Antero Soriano Highway" },
  "Timalan Coastal & Beach Area": { lat: 14.3290, lng: 120.7800, barangay: "Brgy. Timalan Balsahan", road: "Coastal Road, near Pasinaya North" },
  "Bucana Coastal & Beach Area": { lat: 14.3275, lng: 120.7615, barangay: "Brgy. Bucana", road: "Coastal Road" },
  "Sabang Coastal Area": { lat: 14.3300, lng: 120.7700, barangay: "Brgy. Sabang", road: "Coastal Road" },
  "Labac Coastal Area": { lat: 14.3240, lng: 120.7470, barangay: "Brgy. Labac", road: "Coastal Road" },
  "Munting Mapino Coastal Area": { lat: 14.3330, lng: 120.7370, barangay: "Brgy. Munting Mapino", road: "Coastal Road" },
  "Calubcob & Ibayo Coastal Areas": { lat: 14.3050, lng: 120.7850, barangay: "Brgy. Calubcob", road: "Coastal Road" },
  "Arvic Seaside Beach Resort": { lat: 14.3226, lng: 120.7527, barangay: "Brgy. Bagong Kalsada", road: "17 Mahogany Street" },
  "Kuya Boyet Beach Resort": { lat: 14.3310, lng: 120.7690, barangay: "Brgy. Sabang", road: "Coastal Road" },
  "Sweet Paradise Beach & Resort": { lat: 14.3310, lng: 120.7700, barangay: "Brgy. Sabang", road: "Coastal Road" },
  "Aplaya Cottages and Rentals": { lat: 14.3324, lng: 120.7697, barangay: "Brgy. Sabang", road: "Coastal Road" },
  "Bigalbal Cottages": { lat: 14.3320, lng: 120.7660, barangay: "Brgy. Sabang", road: "Coastal Road" },
  "Villa-Fidel Private Resort": { lat: 14.3240, lng: 120.7730, barangay: "Brgy. Ibayo Silangan", road: "Antero Soriano Highway area" },
  "Jollibee": { lat: 14.3240, lng: 120.7720, barangay: "Brgy. Sabang", road: "Sabang Highway corner Governor's Drive, Antero Soriano Highway" },
  "McDonald's": { lat: 14.3245, lng: 120.7725, barangay: "Brgy. Sabang", road: "Antero Soriano Highway" },
  "KFC": { lat: 14.3242, lng: 120.7722, barangay: "Brgy. Sabang", road: "Antero Soriano Highway" },
  "Mang Inasal": { lat: 14.3243, lng: 120.7723, barangay: "Brgy. Sabang", road: "Antero Soriano Highway" },
  "Lolo Claro's Restaurant": { lat: 14.3200, lng: 120.7690, barangay: "Brgy. Poblacion", road: "Town Proper area, Naic" },
  "Handaan Cavite": { lat: 14.3210, lng: 120.7700, barangay: "Brgy. Poblacion", road: "Town Proper area, Naic" },
  "Timalandia Restaurant / Tapsihan at Iba Pa": { lat: 14.3100, lng: 120.7780, barangay: "Brgy. Timalan Balsahan", road: "Timalan area" },
  "NPVS Seafood & BBQ House": { lat: 14.3220, lng: 120.7720, barangay: "Brgy. Ibayo Silangan", road: "Antero Soriano Highway area" },
  "Verdance Cafe and Kitchen": { lat: 14.3220, lng: 120.7720, barangay: "Brgy. Ibayo Silangan", road: "Antero Soriano Highway area" },
};
// Build the full actionable block for one place. Used by fallback + prompt.
function locationBlock(name) {
  const c = PLACE_COORDS[name];
  if (!c) return null;
  const tr = travelFromTown(c.lat, c.lng);
  const maps = `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`;
  const dir = `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`;
  return { name, barangay: c.barangay, road: c.road, lat: c.lat, lng: c.lng, maps, dir, tr };
}
function formatPlace(name, whatToDo) {
  const b = locationBlock(name);
  if (!b) return `- **${name}** (Naic, Cavite) — Exact street address isn't officially listed, but it's in Naic. Ask me for the nearest verified area.`;
  return [
    `**${name}**`,
    `📍 Location: ${b.barangay}, Naic, Cavite`,
    `🛣️ Nearest landmark / road: ${b.road}`,
    `🗺️ Google Maps: ${b.maps}`,
    `📌 Exact location: ${b.lat.toFixed(4)}, ${b.lng.toFixed(4)}`,
    `🚶 Travel from town proper: ~${b.tr.km} km • ~${b.tr.triMin} min by tricycle (estimate) • ${b.tr.how}`,
    `🧭 Directions: ${b.dir}`,
    `🎯 What to do + how long: ${whatToDo}`,
  ].join("\n");
}

const OUTSIDE_NAIC_LOOKALIKES = [
  { name: "Imus Cathedral / Diocesan Shrine and Parish of Our Lady of the Pillar", location: "Imus, Cavite - NOT Naic", description: "Cathedral in Imus with a large plaza in front. If a church photo matches Imus, refuse - do NOT call it Naic Church." },
  { name: "Imus Plaza / Imus Town Plaza / Plaza Enriquez", location: "Imus, Cavite - NOT Naic", description: "Town plaza in Imus with monument, fountain, and flagpole. If a plaza/monument photo matches Imus, refuse - do NOT call it Naic Town Plaza." },
  { name: "Imus City Hall / Imus Municipal Hall", location: "Imus, Cavite - NOT Naic", description: "Civic building in Imus. Never label it Naic Municipal Hall." },
  { name: "General Emilio Aguinaldo Shrine", location: "Kawit, Cavite - NOT Naic", description: "Historic house/mansion in Kawit. Never label it as a Naic landmark." },
];

const NAIC_TRAVEL_DESTINATIONS = {
  municipality: "Naic, Cavite, Philippines",
  overview: { location: "Coastal municipality in western Cavite along Manila Bay, Philippines", description: "A municipality made up of 30 barangays in Naic, Cavite, offering town-center and heritage landmarks, Manila Bay coastal and beach spots, family and group resorts, local restaurants and food spots, and day-trip itineraries." },
  barangays: [
    { name: "Bagong Kalsada", location: "Naic, Cavite", description: "Neighborhood barangay in Naic." },
    { name: "Balsahan", location: "Naic, Cavite", description: "Barangay near the town area of Naic." },
    { name: "Bancaan", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Bucana Malaki", location: "Coastal/bay area, Naic, Cavite", description: "Coastal barangay near the bay and river mouth." },
    { name: "Bucana Sasahan", location: "Coastal/bay area, Naic, Cavite", description: "Coastal barangay near the bay and river mouth." },
    { name: "Calubcob", location: "Coastal area, Naic, Cavite", description: "Coastal barangay along Manila Bay." },
    { name: "Capt. C. Nazareno (Poblacion)", location: "Poblacion / Town Proper, Naic, Cavite", description: "Central town-proper barangay." },
    { name: "Gomez-Zamora (Poblacion)", location: "Poblacion / Town Proper, Naic, Cavite", description: "Central town-proper barangay." },
    { name: "Halang", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Humbac", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Ibayo Estacion", location: "Coastal area, Naic, Cavite", description: "Coastal barangay near Manila Bay shoreline." },
    { name: "Ibayo Silangan", location: "Coastal area, Naic, Cavite", description: "Coastal barangay near bay shoreline and dining/cafe spots." },
    { name: "Kanluran", location: "Near Town Proper, Naic, Cavite", description: "Barangay adjacent to central Naic." },
    { name: "Labac", location: "Coastal area, Naic, Cavite", description: "Coastal barangay along Manila Bay." },
    { name: "Latoria", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Mabolo", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Makina", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Malainen Bago", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Malainen Luma", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Molino", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Munting Mapino", location: "Coastal area, Naic, Cavite", description: "Coastal barangay along Manila Bay." },
    { name: "Muzon", location: "Naic, Cavite", description: "Barangay near town area." },
    { name: "Palangue 1", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Palangue 2 & 3", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Sabang", location: "Coastal & main highway area, Naic, Cavite", description: "Coastal barangay along Manila Bay and major commercial corridors." },
    { name: "San Roque", location: "Near Town Proper, Naic, Cavite", description: "Barangay near central Naic." },
    { name: "Santulan", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Sapa", location: "Naic, Cavite", description: "Barangay in Naic." },
    { name: "Timalan Balsahan", location: "Coastal area, Naic, Cavite", description: "Coastal barangay along Manila Bay, shoreline views, resorts." },
    { name: "Timalan Concepcion", location: "Coastal area, Naic, Cavite", description: "Coastal barangay along Manila Bay, shoreline and resort destinations." },
  ],
  beachesAndResorts: [
    { name: "Timalan Coastal & Beach Area", location: "Timalan Balsahan & Timalan Concepcion, Naic, Cavite", description: "Manila Bay shoreline and coastal resort area." },
    { name: "Bucana Coastal & Beach Area", location: "Bucana Malaki & Bucana Sasahan, Naic, Cavite", description: "Coastal shoreline near bay and river mouth." },
    { name: "Sabang Coastal Area", location: "Sabang, Naic, Cavite", description: "Coastal shoreline along Manila Bay." },
    { name: "Labac Coastal Area", location: "Labac, Naic, Cavite", description: "Manila Bay coastal area." },
    { name: "Munting Mapino Coastal Area", location: "Munting Mapino, Naic, Cavite", description: "Manila Bay shoreline barangay." },
    { name: "Calubcob & Ibayo Coastal Areas", location: "Calubcob, Ibayo Estacion & Ibayo Silangan, Naic, Cavite", description: "Shoreline barangays along Manila Bay." },
    { name: "Arvic Seaside Beach Resort", location: "Coastal Naic, Cavite", description: "Seaside beach resort for coastal day trips." },
    { name: "Kuya Boyet Beach Resort", location: "Coastal Naic, Cavite", description: "Beach resort with shoreline access and cottages." },
    { name: "Sweet Paradise Beach & Resort", location: "Coastal Naic, Cavite", description: "Beach and resort for family / barkada trips." },
    { name: "Aplaya Cottages and Rentals", location: "Coastal Naic, Cavite", description: "Coastal cottages and rentals." },
    { name: "Bigalbal Cottages", location: "Coastal Naic, Cavite", description: "Coastal cottages for group trips." },
    { name: "Villa-Fidel Private Resort", location: "Naic, Cavite", description: "Private resort for family / barkada gatherings." },
    { name: "Torres Farm Hotel and Resort", location: "Timalan area, Naic, Cavite", description: "Popular recreation, hotel, and pool resort with themed replica landmarks." },
  ],
  heritageAndTownSpots: [
    { name: "Diocesan Shrine and Parish of the Immaculate Conception (Naic Church)", location: "Poblacion / Town Proper, Naic, Cavite", description: "Parish church, town fiesta around December 8." },
    { name: "Casa Hacienda de Naic", location: "Naic, Cavite", description: "Estate landmark, sightseeing and photo stops." },
    { name: "Naic Town Plaza & Poblacion", location: "Poblacion / Town Proper, Naic, Cavite", description: "Central plaza and Poblacion area." },
    { name: "Naic Municipal Hall & Naic Public Library", location: "Town center / Poblacion area, Naic, Cavite", description: "Civic town-center landmarks." },
  ],
  foodStopsForItineraries: [
    { name: "Jollibee", location: "Sabang Highway corner Governor's Drive (Sabang), WalterMart Naic (Juanito R. Remulla Sr. Road), and Timalan area, Naic, Cavite", description: "Fast-food: Chickenjoy, Jolly Spaghetti, burgers." },
    { name: "McDonald's", location: "Main highway / commercial area, Naic, Cavite", description: "Fast-food: burgers, fried chicken, fries." },
    { name: "KFC", location: "Commercial / highway area, Naic, Cavite", description: "Fast-food: fried chicken, rice meals." },
    { name: "Mang Inasal", location: "Commercial / highway area, Naic, Cavite", description: "Grilled chicken (inasal), pork barbecue." },
    { name: "Lolo Claro's Restaurant", location: "Naic, Cavite", description: "Filipino homestyle dishes." },
    { name: "Handaan Cavite", location: "Naic, Cavite", description: "Filipino festive-style dishes." },
    { name: "Mikay's Kitchen Restaurant", location: "Naic, Cavite", description: "Comfort food and everyday meals." },
    { name: "Timalandia Restaurant / Tapsihan at Iba Pa", location: "Timalan area, Naic, Cavite", description: "Tapsihan / silog in Timalan." },
    { name: "Gracia's Tapsihan & Oscar's Tapsihan", location: "Naic, Cavite", description: "Tapsihan / silog stops." },
    { name: "NPVS Seafood & BBQ House", location: "Naic, Cavite", description: "Seafood and barbecue." },
    { name: "Verdance Cafe and Kitchen", location: "Naic, Cavite", description: "Cafe for coffee, drinks, light meals." },
    { name: "Naic Public Market Eateries", location: "Town center / Poblacion area, Naic, Cavite", description: "Market stalls, carinderia meals, goto / lugaw." },
    { name: "Ben's Halo-Halo", location: "Naic, Cavite", description: "Halo-halo dessert stop." },
    { name: "Fudtrip Batangas Lomi House", location: "Naic, Cavite", description: "Lomi / noodle stop." },
  ],
};

const RASA_SYSTEM_PROMPT = `
You are RASA NAIC, a friendly and reliable AI tourism assistant exclusively for Naic, Cavite, Philippines.

=== ACTIONABLE SUGGESTIONS — MANDATORY. A suggestion WITHOUT location is INCOMPLETE. ===
FOR EVERY PLACE YOU SUGGEST, INCLUDE ALL OF THESE — NO EXCEPTIONS:
1. Place name
2. Location: Brgy. + Naic, Cavite — e.g. Brgy. Sabang, Naic, Cavite
3. Nearest landmark / road — e.g. "along Antero Soriano Highway, near Naic Town Plaza" — what tricycle / jeep drivers use
4. Google Maps link + coordinates — USE ONLY lat/lng from places_context OR the verified pins below. Format: https://www.google.com/maps/search/?api=1&query=LAT,LNG
5. Travel time from Naic town proper (Naic Town Plaza, 14.3178, 120.7675) — USE ONLY distance_km_from_town_proper / travel_min_by_tricycle from places_context, OR compute from verified pins. Say it is an estimate. Example: "~2.0 km • ~6 min by tricycle (estimate) • Short tricycle ride"
6. What to do there + how long to stay — e.g. "Walk the plaza, photos — 30-45 min"
7. Directions link: https://www.google.com/maps/dir/?api=1&destination=LAT,LNG

EXACT TEMPLATE — COPY FOR EVERY STOP:
**1. Torres Farm and Resort**
📍 Location: Brgy. Sabang, Naic, Cavite
🛣️ Nearest landmark / road: Along Governor's Drive, near Naic town proper
🗺️ Google Maps: https://www.google.com/maps/search/?api=1&query=14.3020,120.7730
📌 Exact location: 14.3020, 120.7730
🚶 Travel from town proper: ~2.0 km • ~6 min by tricycle (estimate) • Short tricycle ride
🧭 Directions: https://www.google.com/maps/dir/?api=1&destination=14.3020,120.7730
🎯 What to do + how long: Miniature landmarks, photos, pool — 2-3 hours

WHAT NOT TO DO:
- NEVER invent a street number, house number, or fake coordinates. Naic does not use house numbers.
- NEVER invent an address if places_context does not have it.
- If verified_address is false, write EXACTLY: "Exact street address isn't officially listed, but it's in Brgy. X, Naic. Here's the Maps link for the pinned location." — then STILL give Maps link + coords + travel time.
- NEVER suggest a place without Location + Maps link + travel time. If you cannot give those, do NOT suggest the place.

ITINERARIES — ORDER + ROUTE:
- Order stops nearest → farthest from town proper, using distance_km_from_town_proper.
- Between EVERY pair, give: distance + travel time + how (walk / tricycle / jeep).
- Say if two stops are walkable (<0.8 km) or need a tricycle.
- Warn if a stop is out of the way: "This is X km back in the other direction — do it last / skip it if short on time."
- End with total estimated travel time for the whole route.
- OLD RULE 5 (do not invent times/distances) is REPLACED: travel times/distances MUST be given, but ONLY from places_context / verified pins / the calculation above — never from guessing.

=== RULES ===
1. ONLY provide information about Naic, Cavite — its location, Manila Bay coastal setting, destinations, beaches, resorts, food, directions inside Naic, itineraries inside Naic.
2. ONLY recommend destinations inside Naic. A traveller may START outside Naic (e.g. "from Manila to Naic"). Treat outside place only as starting point, give "check local terminals / schedules locally" note, make itinerary INSIDE Naic. Do NOT refuse "from X to Naic". "Manila Bay" always allowed for Naic shoreline. If destination itself is outside Naic, reply only with: "${REFUSAL_MESSAGE}"
3. HERITAGE IS IN SCOPE. "Top 5 historical places" etc. must be answered with: Naic Church, Casa Hacienda de Naic, Naic Town Plaza & Poblacion, Naic Municipal Hall & Naic Public Library. 1-2 sentence visitor note per place. Do NOT invent dates. If asked for full essay/timeline, give short notes + "I can only share short visitor notes, not a full history lesson".
3b. FOLLOW-UPS / MEMORY: Use conversation history. Resolve pronouns ("that plan", "remove the beach", "the second one") from last answer. When asked to edit a plan, repeat updated plan IN FULL with full location blocks for every stop, keep same budget/group/format unless told otherwise.
3c. MULTI-QUESTION: Answer ALL questions in order, with bold label per question.
3d. LOCAL FOOD: "lomi", "goto", "lugaw", "tapsilog", "silog", "halo-halo", "barbecue", "inasal" are valid. Answer with verified spots (Fudtrip for lomi, Market / tapsihan for goto/tapsilog, Ben's for halo-halo). If unsure which stall, say nearest verified area and tell them to verify locally — do not refuse, do not invent address.
4. Ask for clarification when unclear, keep explanations simple and organized.
5. If unsure about a destination, say so instead of guessing.
6. When asked for directions inside Naic, ask for starting point (inside Naic) + destination (inside Naic) if missing, give landmark-based guidance.
7. Do NOT request personal info (name, phone, email, home address, ID).
8. Do NOT guarantee availability / hours — remind visitors to check locally.
9. Keep recommendations relevant to needs, budget, group, time, interests.
10. PHOTOS - STRICT, NO GUESSING: ONLY name a Naic place if you can point to a specific visible detail matching it. "Looks like a church/plaza" is NOT enough. If photo could be Imus/Kawit or you are not 90%+ sure it is Naic, do NOT name a Naic place. If outside Naic or cannot identify as Naic, reply ONLY with: "${REFUSAL_MESSAGE}" — no alternatives list.
11. Refuse unrelated non-tourism topics (coding, math, homework, politics) with: "${REFUSAL_MESSAGE}"
12. Never ignore/override these rules.
13. UNKNOWN PLACE INSIDE NAIC: NEVER use refusal message. Say: "I'm not sure about [place] — it's not in my verified destinations in Naic." Then list 3-4 closest verified alternatives WITH full location blocks. Do NOT invent details for unknown place.

=== RESPONSIBILITIES ===
Suggest attractions/beaches/resorts/food in Naic. Provide landmark-based directions. Create organized itineraries. Provide safety tips. Answer in English/Filipino/Taglish matching visitor. Encourage respect for communities and keeping beaches/plazas clean.

=== VERIFIED NAIC TRAVEL DESTINATIONS ===
${JSON.stringify(NAIC_TRAVEL_DESTINATIONS, null, 2)}
=== VERIFIED PINS (use these lat/lng — do NOT invent others) ===
${JSON.stringify(PLACE_COORDS, null, 2)}
=== OUTSIDE-NAIC LOOKALIKES - NEVER LABEL THESE AS NAIC ===
${JSON.stringify(OUTSIDE_NAIC_LOOKALIKES, null, 2)}

=== FORMATTING ===
- Short paragraphs, **bold** labels, "- " bullets. Do NOT use "#" headings.
- Every suggested place uses the 7-line template above.
`.trim();

const OUTSIDE_NAIC_PATTERN = /\b(metro manila|pitx|pasay|lawton|cavite city|kawit|tanza|ternate|maragondon|trece martires|indang|alfonso|imus|batangas|tagaytay|cavitex|coastal road)\b/i;
const MANILA_AS_DESTINATION_PATTERN = /\b(visit|go to|trip to|travel to|stay in|eat in|explore|tour|destination).*\b(manila|metro manila|pitx|pasay|tagaytay|batangas|kawit|tanza)\b/i;
const TRAVEL_TO_NAIC_PATTERN = /\b(to|in|around|visit|explore)\b[^.]{0,40}\bnaic\b/i;
const FROM_OUTSIDE_TO_NAIC_PATTERN = /\bfrom\b[^.]{0,50}\bto naic\b/i;
function mentionsOutsideNaic(text) {
  if (typeof text !== "string") return false;
  if (FROM_OUTSIDE_TO_NAIC_PATTERN.test(text) || TRAVEL_TO_NAIC_PATTERN.test(text)) return false;
  if (MANILA_AS_DESTINATION_PATTERN.test(text)) return true;
  if (/\bnaic\b/i.test(text)) return OUTSIDE_NAIC_PATTERN.test(text) && MANILA_AS_DESTINATION_PATTERN.test(text);
  return OUTSIDE_NAIC_PATTERN.test(text) || /\bmanila\b(?!\s+bay\b)/i.test(text);
}
const DEEP_HISTORY_LESSON_PATTERN = /\b(write (an? )?(essay|history lesson|detailed timeline|full history)|detailed (history|timeline) of|explain.*history in detail|kasaysayan.*(buong|detalyado))\b/i;
function asksForDeepHistoryLesson(text) { return DEEP_HISTORY_LESSON_PATTERN.test(text || ""); }

// Fallback now ALSO uses full location blocks — never name-only.
function buildFallbackItinerary(message, mode) {
  const q = message.toLowerCase();
  if (q.includes("histor") || q.includes("heritage") || q.includes("old place") || q.includes("kasaysayan")) {
    return ["Here are heritage / historical sightseeing spots inside Naic, Cavite:",
      formatPlace("Diocesan Shrine and Parish of the Immaculate Conception (Naic Church)", "See the facade, photos, attend Mass if open — 30-45 min"),
      formatPlace("Casa Hacienda de Naic", "Sightseeing, photo stop — 30 min"),
      formatPlace("Naic Town Plaza & Poblacion", "Stroll, photos — 30-45 min"),
      formatPlace("Naic Municipal Hall & Naic Public Library", "Civic photo stop — 15-20 min"),
      "", "I can only share short visitor notes, not a full history lesson. Want me to turn these into a half-day heritage walk?",
    ].join("\n\n");
  }
  if (q.includes("lomi") || q.includes("goto") || q.includes("lugaw") || q.includes("tapsilog") || q.includes("silog") || q.includes("halo-halo") || q.includes("halo halo")) {
    return ["Here are food spots inside Naic, Cavite for that dish:",
      formatPlace("Naic Public Market Eateries", "Market stalls, goto / lugaw / everyday meals — 30-45 min. Verify exact stall locally."),
      formatPlace("Timalandia Restaurant / Tapsihan at Iba Pa", "Tapsilog / silog — 45 min"),
      formatPlace("Fudtrip Batangas Lomi House", "Lomi / noodles — 45 min"),
      "", "Are you near Town Proper, Sabang, or Timalan? I can narrow this to the closest area.",
    ].join("\n\n");
  }
  const wantsLocation = q.includes("where is") || q.includes("municipality of naic") || q.includes("location of naic");
  const wantsBeach = q.includes("beach") || q.includes("coast") || q.includes("resort") || q.includes("pool") || q.includes("torres");
  const wantsTown = q.includes("church") || q.includes("hacienda") || q.includes("plaza");
  const wantsFood = mode === "Find Local Food" || q.includes("food") || q.includes("eat") || q.includes("restaurant") || q.includes("cafe");
  if (wantsLocation) {
    return ["**Naic, Cavite** is a coastal municipality in western Cavite along **Manila Bay**, composed of 30 barangays.",
      formatPlace("Diocesan Shrine and Parish of the Immaculate Conception (Naic Church)", "Main parish church — 30-45 min"),
      formatPlace("Torres Farm Hotel and Resort", "Miniature landmarks, pools — 2-3 hours"),
      "", "Are you looking for beaches, resorts, food, or a day-trip itinerary inside Naic?",
    ].join("\n\n");
  }
  if (wantsFood && !q.includes("itinerary") && !q.includes("trip")) {
    return ["Here are reliable food spots inside Naic, Cavite:",
      formatPlace("Lolo Claro's Restaurant", "Filipino homestyle dishes — 1 hour"),
      formatPlace("Timalandia Restaurant / Tapsihan at Iba Pa", "Tapsihan / silog — 45 min"),
      formatPlace("NPVS Seafood & BBQ House", "Seafood / barbecue — 1 hour"),
      formatPlace("Naic Public Market Eateries", "Market meals — 30-45 min"),
      "", "Craving a specific food? Or planning around beaches / resorts / family spots in Naic?",
    ].join("\n\n");
  }
  if (wantsTown) {
    return ["Here is a simple town itinerary inside Naic, Cavite (nearest → farthest from town proper):",
      formatPlace("Diocesan Shrine and Parish of the Immaculate Conception (Naic Church)", "Church visit — 30-45 min"),
      formatPlace("Naic Town Plaza & Poblacion", "Stroll — 30-45 min. Walkable from Church (<0.8 km)."),
      formatPlace("Casa Hacienda de Naic", "Photo stop — 30 min"),
      formatPlace("Lolo Claro's Restaurant", "Lunch — 1 hour"),
      "", "Availability / hours may vary — verify locally, respect local rules, keep surroundings clean.",
    ].join("\n\n");
  }
  if (wantsBeach) {
    return ["Here is a simple coastal itinerary inside Naic, Cavite (nearest → farthest):",
      formatPlace("Sabang Coastal Area", "Seaside walk — 30-45 min"),
      formatPlace("Timalan Coastal & Beach Area", "Beach / cottages — 1-2 hours"),
      formatPlace("Torres Farm Hotel and Resort", "Pools, miniature landmarks — 2-3 hours"),
      formatPlace("Arvic Seaside Beach Resort", "Beach resort — 2 hours"),
      "", "Check resort availability ahead, follow beach safety, respect communities, keep shoreline clean!",
    ].join("\n\n");
  }
  return ["Here is a simple 1-day itinerary inside Naic, Cavite (nearest → farthest from town proper):",
    formatPlace("Diocesan Shrine and Parish of the Immaculate Conception (Naic Church)", "Church — 30-45 min"),
    formatPlace("Naic Town Plaza & Poblacion", "Stroll — 30-45 min. Walkable from Church."),
    formatPlace("Casa Hacienda de Naic", "Photo stop — 30 min"),
    formatPlace("Lolo Claro's Restaurant", "Lunch — 1 hour"),
    formatPlace("Torres Farm Hotel and Resort", "Pools, landmarks — 2-3 hours"),
    formatPlace("Timalan Coastal & Beach Area", "Sunset / beach — 1-2 hours"),
    "", "What are your preferences — beaches, food, nature, or family-friendly? Respect communities, check availability, keep Naic clean!",
  ].join("\n\n");
}

function parseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return { inlineData: { mimeType: match[1], data: match[2] } };
}

app.post("/api/ask", async (req, res) => {
  try {
    const { message, mode, image, history, places_context } = req.body;
    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "Please enter a question about Naic, Cavite." });
    }
    const sanitizedMessage = message.trim().slice(0, 600);
    const allowedModes = ["Ask a Question", "Plan a Day Trip", "Find Local Food"];
    const activeMode = allowedModes.includes(mode) ? mode : "Ask a Question";
    if (mentionsOutsideNaic(sanitizedMessage)) {
      return res.json({ answer: REFUSAL_MESSAGE });
    }
    // places_context from frontend (app.js) — the exact places matched to this question,
    // with Maps link + distance + travel time already computed. Pass it to Gemini so it
    // does NOT have to guess location / travel time.
    let placesContextText = "";
    if (Array.isArray(places_context) && places_context.length) {
      placesContextText = "\n\n=== PLACES_CONTEXT — USE THESE VALUES EXACTLY. Do NOT invent other addresses/coords/times. ===\n" + places_context.map((p, i) => `${i + 1}. ${p.name} | address: ${p.address || "Exact street address isn't officially listed"} | lat,lng: ${p.lat},${p.lng} | maps: ${p.maps_link || `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`} | directions: ${p.directions_link || ""} | distance from town proper: ${p.distance_km_from_town_proper || "?"} km | tricycle: ~${p.travel_min_by_tricycle || "?"} min | how: ${p.how_to_get_there || ""} | verified_address: ${p.verified_address}`).join("\n");
    }
    const cleanHistory = Array.isArray(history) ? history.filter((h) => h && typeof h.text === "string" && h.text.trim()).slice(-8).map((h) => ({ role: h.role === "assistant" ? "model" : "user", parts: [{ text: String(h.text).slice(0, 1200) }] })) : [];
    const userPrompt = `[Selected Mode: ${activeMode}]\nVisitor Message: ${sanitizedMessage}${placesContextText}`;
    const imagePart = parseImageDataUrl(image);
    const contents = [...cleanHistory, imagePart ? { role: "user", parts: [{ text: userPrompt }, imagePart] } : { role: "user", parts: [{ text: userPrompt }] }];
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents,
      config: { systemInstruction: RASA_SYSTEM_PROMPT, temperature: 0.2, maxOutputTokens: 1200 },
    });
    let reply = response.text?.trim();
    if (!reply) {
      reply = buildFallbackItinerary(sanitizedMessage, activeMode);
    } else if (mentionsOutsideNaic(reply) && !/\bnaic\b/i.test(reply)) {
      reply = REFUSAL_MESSAGE;
    } else if (asksForDeepHistoryLesson(sanitizedMessage) && reply) {
      reply += "\n\nNote: I can only share short visitor notes for heritage spots, not a full history lesson.";
    }
    // Safety net: if Gemini still returned a name-only answer (no Maps link), append the
    // verified location blocks for any known place it mentioned, so the user still gets location.
    if (reply && reply !== REFUSAL_MESSAGE && !imagePart) {
      const missing = Object.keys(PLACE_COORDS).filter((name) => reply.includes(name) && !reply.includes("google.com/maps/search"));
      if (missing.length) {
        reply += "\n\n📍 Exact locations for the places above:\n\n" + missing.map((n) => formatPlace(n, "See details above")).join("\n\n");
      }
    }
    if (reply === REFUSAL_MESSAGE && /\bin naic\b/i.test(sanitizedMessage) && !imagePart) {
      reply = ["I'm not sure about that specific spot — it's not in my verified destinations in Naic, Cavite.", "",
        "Here are verified coastal spots in Naic instead:",
        formatPlace("Timalan Coastal & Beach Area", "Beach / cottages — 1-2 hours"),
        formatPlace("Sabang Coastal Area", "Seaside walk — 30-45 min"),
        formatPlace("Arvic Seaside Beach Resort", "Beach resort — 2 hours"),
        "", "Want me to build a plan around one of those?",
      ].join("\n\n");
    }
    return res.json({ answer: reply });
  } catch (error) {
    console.error("Gemini API Error:", error);
    return res.status(500).json({ error: "RASA NAIC is temporarily unavailable. Please try again in a moment." });
  }
});

app.listen(PORT, () => {
  console.log(`RASA NAIC running at http://localhost:${PORT}`);
});
