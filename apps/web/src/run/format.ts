/** Simulated time since H-hour as `H+hh:mm:ss`, or `H+2d 03:04:05` past one day. */
export function formatSimTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const hms = [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
  return days > 0 ? `H+${days}d ${hms}` : `H+${hms}`;
}

export function formatSpeed(speed: number): string {
  return `${speed.toLocaleString("en-US")}×`;
}

/** `35.1234° N 25.0123° E` */
export function formatLatLon(p: { lon: number; lat: number }): string {
  const lat = `${Math.abs(p.lat).toFixed(4)}° ${p.lat >= 0 ? "N" : "S"}`;
  const lon = `${Math.abs(p.lon).toFixed(4)}° ${p.lon >= 0 ? "E" : "W"}`;
  return `${lat} ${lon}`;
}

const MOBILITY_LABELS = { tracked: "Tracked", wheeled: "Wheeled", foot: "On foot" } as const;

/** Kilometres per nautical mile. */
const KM_PER_NM = 1.852;

/**
 * `Tracked, up to 60 km/h`; `Flies, up to 2,000 km/h` for aircraft (no mobility class);
 * `Sails at 33 km/h (18 kn), on water only` for ships, whose speed is the one they keep.
 */
export function formatMobility(mobility: keyof typeof MOBILITY_LABELS | "sea" | null, maxSpeedKph: number): string {
  const kph = maxSpeedKph.toLocaleString("en-US");
  if (mobility === "sea") return `Sails at ${kph} km/h (${Math.round(maxSpeedKph / KM_PER_NM)} kn), on water only`;
  return `${mobility ? MOBILITY_LABELS[mobility] : "Flies"}, up to ${kph} km/h`;
}
