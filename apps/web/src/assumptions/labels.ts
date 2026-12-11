import type { RecordKind } from "./overrides";

/** What a number is called in the assumptions list, and its unit as the data gives it ("" for a plain number: a share, a factor). */
export interface FieldLabel {
  label: string;
  unit: string;
}

const COMMON: Record<string, FieldLabel> = {
  maxSpeedKph: { label: "Top speed", unit: "km/h" },
  cruiseSpeedKph: { label: "Cruise speed", unit: "km/h" },
  rangeKm: { label: "Range", unit: "km" },
  fuelCapacityL: { label: "Fuel capacity", unit: "L" },
  cargoCapacityT: { label: "Cargo capacity", unit: "t" },
  heightM: { label: "Radar height above the waterline", unit: "m" },
  sweepRatePerHour: { label: "Mines cleared per hour", unit: "" },
  weightT: { label: "Weight", unit: "t" },
  liftCapacityT: { label: "Lift capacity", unit: "t" },
  landingRateTPerHour: { label: "Landing rate", unit: "t/h" },
  flightAltitudeM: { label: "Flight altitude", unit: "m" },
  minRangeKm: { label: "Minimum range", unit: "km" },
  maxRangeKm: { label: "Maximum range", unit: "km" },
  speedMps: { label: "Flight speed", unit: "m/s" },
  flightHeightM: { label: "Flight height", unit: "m" },
  ratePerMin: { label: "Rate of fire", unit: "per min" },
  roundWeightKg: { label: "Weight of a round", unit: "kg" },
  pk: { label: "Kill chance per shot", unit: "" },
  dangerWidthM: { label: "Danger width", unit: "m" },
  roadKph: { label: "On roads", unit: "km/h" },
  terrainKph: { label: "Off road", unit: "km/h" },
  maxSlopePct: { label: "Steepest slope", unit: "%" },
  scanSeconds: { label: "Time between scans", unit: "s" },
  memorySeconds: { label: "Memory of a lost contact", unit: "s" },
  signatureFactor: { label: "Detection range factor, by signature", unit: "" },
  concealmentFactor: { label: "Detection range factor, by ground", unit: "" },
  clutterHeightM: { label: "Height of cover", unit: "m" },
  observerHeightM: { label: "Observer height", unit: "m" },
  targetHeightM: { label: "Target height", unit: "m" },
  directFireShare: { label: "Direct fire: share of rate as aimed shots", unit: "" },
  indirectFireShare: { label: "Indirect fire: share of rate as aimed shots", unit: "" },
  pkAtMaxRange: { label: "Kill chance at maximum range, as a share of pk", unit: "" },
  coverFactor: { label: "Kill chance factor, by ground", unit: "" },
  movingFireFactor: { label: "Kill chance factor when firing on the move", unit: "" },
  suppressionPerShot: { label: "Suppression per shot received", unit: "" },
  suppressionHalfLifeSeconds: { label: "Suppression half-life", unit: "s" },
  suppressedFireFactor: { label: "Rate of fire when fully suppressed, as a factor", unit: "" },
  breakpoint: { label: "Breakpoint: strength below which a unit stops attacking", unit: "" },
  standoff: { label: "Standoff: share of weapon range an attacker closes to", unit: "" },
  cruiseAltitudeM: { label: "Cruise altitude", unit: "m" },
  turnaroundMinutes: { label: "Time on the ground between missions", unit: "min" },
  fuelReserve: { label: "Fuel reserve, as a share of the flight home", unit: "" },
  airborneFireShare: { label: "Aircraft: share of rate as aimed shots", unit: "" },
  airDefenseShare: { label: "Air defence: share of rate as aimed shots", unit: "" },
  fireShare: { label: "Share of rate as aimed shots", unit: "" },
  minefieldRadiusKm: { label: "Minefield radius", unit: "km" },
  shoreRangeKm: { label: "Reach of landings from the ship", unit: "km" },
  resupplyRangeKm: { label: "Resupply range", unit: "km" },
  fullRefillMinutes: { label: "Time to fill up from empty", unit: "min" },
  lowLevel: { label: "Running low below this share of a full load", unit: "" },
  maxSuppression: { label: "Too suppressed to take supplies above", unit: "" },
  fuelDensityKgPerL: { label: "Fuel density", unit: "kg/L" },
  thinkSeconds: { label: "Time between reviews of its units' orders", unit: "s" },
  engageRadiusKm: { label: "Engagement radius: goes after enemies this close", unit: "km" },
  pursuitKm: { label: "Pursuit limit: breaks off a chase this far out", unit: "km" },
  minAttackStrength: { label: "Strength a unit needs to attack", unit: "" },
  maxAttackSuppression: { label: "Suppression above which a unit holds instead of attacking", unit: "" },
  resupplyLevel: { label: "Supply level at which it sends supplies", unit: "" },
  postToleranceKm: { label: "Distance from its post at which a unit is sent back", unit: "km" },
  counterattackKm: { label: "Counterattack radius around a lost objective", unit: "km" },
  boundKm: { label: "Length of a bound", unit: "km" },
  cohesionKm: { label: "Lead at which a unit waits for the others", unit: "km" },
};

/** Where the same field name means something else in one kind of record. */
const BY_KIND: Partial<Record<RecordKind, Record<string, FieldLabel>>> = {
  sensor: { rangeKm: { label: "Detection range", unit: "km" } },
  combat: { intervalSeconds: { label: "Time between rounds of fire", unit: "s" } },
  supply: { intervalSeconds: { label: "Time between handovers", unit: "s" } },
  naval: { movingFireFactor: { label: "Kill chance factor when firing under way", unit: "" } },
};

/** "maxSpeedKph" → "max speed": for a field the tables above miss. */
function humanize(field: string): string {
  return field
    .replace(/(Kph|Km|Mps|Seconds|Minutes|Pct|KgPerL|Kg|PerHour|M|T|L)$/, "")
    .replace(/([A-Z])/g, " $1")
    .toLowerCase()
    .trim();
}

export function fieldLabel(kind: RecordKind, field: string): FieldLabel {
  const known = BY_KIND[kind]?.[field] ?? COMMON[field];
  if (known) return known;
  const label = humanize(field);
  return { label: `${label.charAt(0).toUpperCase()}${label.slice(1)}`, unit: "" };
}

const KEY_NAMES: Record<string, string> = {
  open: "open ground",
  rough: "rough ground",
  forest: "forest",
  urban: "built-up areas",
  wetland: "wetland",
  "very-low": "very low",
  low: "low",
  medium: "medium",
  high: "high",
  "very-high": "very high",
  infantry: "infantry",
  "soft-vehicle": "soft vehicles",
  "light-armor": "light armour",
  "heavy-armor": "heavy armour",
  structure: "structures",
  fortification: "fortifications",
  "fixed-wing": "aircraft",
  "rotary-wing": "helicopters",
  uav: "drones",
  missile: "missiles in flight",
  mine: "mines",
  "small-boat": "small boats",
  "surface-ship": "ships",
  submarine: "submarines",
};

/** One entry of a table field: "Kill chance per shot: heavy armour". */
export function entryLabel(kind: RecordKind, field: string, key: string | undefined): string {
  const base = fieldLabel(kind, field).label;
  return key === undefined ? base : `${base}: ${KEY_NAMES[key] ?? key.replace(/-/g, " ")}`;
}

/** A field named in a message, in words: "cruiseSpeedKph" → "cruise speed", "pursuitKm" → "pursuit limit" (up to any colon). */
export function fieldInWords(kind: RecordKind, field: string): string {
  return fieldLabel(kind, field).label.split(":")[0]!.toLowerCase();
}
