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

/** A time after H-hour to the minute: `H+2:30`, `H+0:05`, `H+36:00`. */
export function formatHOffset(seconds: number): string {
  const minutes = Math.max(0, Math.round(seconds / 60));
  return `H+${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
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

/**
 * What each of a unit's missiles in flight does, one line per weapon: its
 * reach, its salvo and its speed. Empty for a unit with none.
 */
export function formatMissiles(
  unit: { stores: readonly { weapon: string }[]; mobility: keyof typeof MOBILITY_LABELS | "sea" | null },
  weapons: Readonly<Record<string, { name: string; maxRangeM: number; missile?: { salvo: number; speedMps: number } }>>,
): string[] {
  const per = unit.mobility === "sea" ? "ship" : unit.mobility === null ? "aircraft" : "launcher";
  const lines: string[] = [];
  for (const s of unit.stores) {
    const w = weapons[s.weapon];
    if (!w?.missile) continue;
    const reach = Math.round(w.maxRangeM / 1000);
    const kph = Math.round((w.missile.speedMps * 3.6) / 10) * 10;
    const halt = unit.mobility !== null && unit.mobility !== "sea" ? ", fired only at a halt" : "";
    lines.push(`${w.name}: ${reach} km reach, ${w.missile.salvo} per ${per} in a salvo, flying at about ${kph.toLocaleString("en-US")} km/h${halt}`);
  }
  return lines;
}
