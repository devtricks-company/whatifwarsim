import type { FlightState, GeoPoint, SideId } from "@whatifsim/sim";
import type { SimSnapshot, UnitView } from "../workers/protocol";
import { formatSimTime } from "./format";

/**
 * Whether a flight is on the ground at its base (ready, or being refuelled and
 * rearmed). It is then out of play: no one sees it or fires at it, and the
 * globe shows its base instead of the flight.
 */
export function atBase(unit: { flight?: FlightState | null }): boolean {
  return !!unit.flight && (unit.flight.status === "ready" || unit.flight.status === "turnaround");
}

/** Where a flight is in its sortie, for the selected-unit panel. */
export function flightStatusText(unit: Pick<UnitView, "flight" | "orders" | "readyAt">): string {
  const f = unit.flight;
  if (!f) return "";
  switch (f.status) {
    case "ready":
      return unit.readyAt !== null ? `On the ground, not ready until ${formatSimTime(unit.readyAt)}` : "On the ground, ready to fly";
    case "turnaround":
      return `Being refuelled and rearmed, ready at ${formatSimTime(f.readyAt)}`;
    case "airborne": {
      const o = unit.orders[0];
      if (o?.kind === "patrol") return o.onStation ? "On its patrol station" : "Flying to its patrol station";
      if (o?.kind === "attack") return o.engaged ? "Attacking" : "Flying to its target";
      if (o?.kind === "land") return o.landing ? "Setting troops down" : "Flying to the landing zone";
      if (o?.kind === "pickup") return o.boarding ? "Taking troops aboard" : "Flying to pick up troops";
      return "Airborne";
    }
    case "returning":
      return `Returning to base${RETURN_REASONS[f.returnReason ?? "orders"]}`;
  }
}

const RETURN_REASONS = { fuel: ": low on fuel", weapons: ": weapons used up", orders: "" } as const;

/** Added to a flight's label on the globe while it heads home. */
export function flightLabelSuffix(unit: Pick<UnitView, "flight">): string {
  const f = unit.flight;
  if (f?.status !== "returning") return "";
  if (f.returnReason === "fuel") return " (low fuel, returning)";
  if (f.returnReason === "weapons") return " (weapons used, returning)";
  return " (returning)";
}

/** `42 min`, or `2 h 05 min` from one hour. */
export function formatDuration(seconds: number): string {
  const min = Math.max(0, Math.round(seconds / 60));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
}

/** `AAM: 12 of 16; Guided bomb: 0 of 16`, or "None" when it carries no counted weapons. */
export function formatStores(unit: Pick<UnitView, "stores">): string {
  if (unit.stores.length === 0) return "None";
  return unit.stores.map((s) => `${s.name}: ${s.rounds} of ${s.full}`).join("; ");
}

/** An airbase: where one side's flights take off, land and are turned around. */
export interface Airbase {
  side: SideId;
  name: string;
  position: GeoPoint;
  /** Flights based there. */
  flights: string[];
}

/** An airbase the scenario names. */
export interface NamedAirbase {
  side: SideId;
  name: string;
  position: GeoPoint;
}

/**
 * Every airbase in the run, with the flights based there: the scenario's
 * airbases (`known`, by name, also those with no flight there yet), and one
 * for any other base a side's flights use.
 */
export function airbasesOf(snapshot: Pick<SimSnapshot, "units">, known: readonly NamedAirbase[] = []): Airbase[] {
  const bases = new Map<string, Airbase>();
  const keyOf = (side: SideId, p: GeoPoint) => `${side}:${p.lon.toFixed(6)}:${p.lat.toFixed(6)}`;
  for (const b of known) bases.set(keyOf(b.side, b.position), { side: b.side, name: b.name, position: { lon: b.position.lon, lat: b.position.lat }, flights: [] });
  for (const u of snapshot.units) {
    if (!u.flight) continue;
    const { lon, lat } = u.flight.base;
    const key = keyOf(u.side, u.flight.base);
    const base = bases.get(key) ?? { side: u.side, name: `${u.side === "attacker" ? "Attacker" : "Defender"} airbase`, position: { lon, lat }, flights: [] };
    base.flights.push(u.id);
    bases.set(key, base);
  }
  return [...bases.values()];
}

/** The label of an airbase: its name, then each flight on the ground there. */
export function airbaseLabel(base: Airbase, snapshot: Pick<SimSnapshot, "units">): string {
  const lines = [base.name];
  for (const id of base.flights) {
    const u = snapshot.units.find((x) => x.id === id);
    if (!u?.flight || !atBase(u)) continue;
    if (u.readyAt !== null) lines.push(`${u.name}: not ready until ${formatSimTime(u.readyAt)}`);
    else lines.push(u.flight.status === "ready" ? `${u.name}: ready` : `${u.name}: ready at ${formatSimTime(u.flight.readyAt)}`);
  }
  return lines.join("\n");
}
