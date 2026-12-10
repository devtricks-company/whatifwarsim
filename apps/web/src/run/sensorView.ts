import type { UnitView } from "../workers/protocol";

/** The unit's longest-ranged sensor, or null if it has none. */
export function bestSensor(unit: Pick<UnitView, "sensors">): { name: string; rangeM: number } | null {
  let best: { name: string; rangeM: number } | null = null;
  for (const s of unit.sensors) if (!best || s.rangeM > best.rangeM) best = s;
  return best;
}

/** "Recon optics, 8 km" for the selected-unit panel. */
export function formatSensors(unit: Pick<UnitView, "sensors">): string {
  if (unit.sensors.length === 0) return "None";
  return unit.sensors.map((s) => `${s.name}, ${formatKm(s.rangeM)}`).join("; ");
}

function formatKm(m: number): string {
  const km = m / 1000;
  return `${Number.isInteger(km) ? km : km.toFixed(1)} km`;
}
