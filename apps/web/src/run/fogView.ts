import type { Command, Contact, SideId, SimEvent, TargetClass } from "@whatifsim/sim";
import type { ViewMode } from "../state/runStore";
import type { MinefieldView, MissileView, SimSnapshot, UnitView } from "../workers/protocol";
import { atBase } from "./flights";

/** How one unit appears in the chosen view. */
export type UnitSight =
  /** Spectator view, or one of the viewing side's own units: drawn where it is, with its name. */
  | { kind: "known" }
  /** An enemy unit the side sees now: drawn where it is, named only by what it looks like. */
  | { kind: "inSight"; contact: Contact }
  /** An enemy unit the side has lost sight of: drawn faded where it was last seen. */
  | { kind: "lastKnown"; contact: Contact }
  /** An enemy unit the side knows nothing about, or a flight on the ground at its base (its base is drawn instead). */
  | { kind: "hidden" };

const contactCache = new WeakMap<SimSnapshot, Map<string, Map<string, Contact>>>();

function contactsOf(snapshot: SimSnapshot, side: "attacker" | "defender"): Map<string, Contact> {
  let bySide = contactCache.get(snapshot);
  if (!bySide) {
    bySide = new Map();
    contactCache.set(snapshot, bySide);
  }
  let contacts = bySide.get(side);
  if (!contacts) {
    contacts = new Map(snapshot.contacts[side].map((c) => [c.unit, c]));
    bySide.set(side, contacts);
  }
  return contacts;
}

export function unitSight(snapshot: SimSnapshot, view: ViewMode, unit: Pick<UnitView, "id" | "side"> & Partial<Pick<UnitView, "flight">>): UnitSight {
  if (atBase(unit)) return { kind: "hidden" };
  if (view === "all" || unit.side === view) return { kind: "known" };
  const contact = contactsOf(snapshot, view).get(unit.id);
  if (!contact) return { kind: "hidden" };
  return contact.inSight ? { kind: "inSight", contact } : { kind: "lastKnown", contact };
}

/** Whether a salvo of missiles in flight shows in the chosen view: a side always knows its own, and sees the enemy's only while it has them on a sensor. */
export function missileVisible(view: ViewMode, missile: Pick<MissileView, "side" | "spotted">): boolean {
  return view === "all" || missile.side === view || missile.spotted;
}

/** Whether a minefield shows in the chosen view: a side always knows its own, and the enemy's once it has found them. */
export function minefieldVisible(view: ViewMode, field: Pick<MinefieldView, "side" | "discovered">): boolean {
  return view === "all" || field.side === view || field.discovered;
}

/** "Minefield: 24 mines" for its own side ("Defender minefield: …" for the spectator); just "Enemy minefield" for the side that found it. */
export function minefieldLabel(view: ViewMode, field: Pick<MinefieldView, "side" | "mines">): string {
  if (view !== "all" && view !== field.side) return "Enemy minefield";
  const owner = view === "all" ? `${field.side === "attacker" ? "Attacker" : "Defender"} minefield` : "Minefield";
  return `${owner}: ${field.mines} ${field.mines === 1 ? "mine" : "mines"}`;
}

const CONTACT_NAMES: Record<TargetClass, string> = {
  infantry: "enemy infantry",
  "soft-vehicle": "enemy vehicles",
  "light-armor": "enemy light armour",
  "heavy-armor": "enemy heavy armour",
  structure: "enemy installation",
  fortification: "enemy fortification",
  "fixed-wing": "enemy aircraft",
  "rotary-wing": "enemy helicopters",
  uav: "enemy drone",
  missile: "enemy missile",
  mine: "enemy mines",
  "small-boat": "enemy boats",
  "surface-ship": "enemy ship",
  submarine: "enemy submarine",
};

/** What a side calls an enemy unit it has spotted: what it looks like, not its name (lower case, for use in a sentence). */
export function contactName(targetClass: TargetClass): string {
  return CONTACT_NAMES[targetClass];
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Name of a unit as the chosen view knows it. */
export function nameInView(view: ViewMode, unit: { side: SideId; name: string; targetClass: TargetClass }): string {
  return view === "all" || unit.side === view ? unit.name : contactName(unit.targetClass);
}

/**
 * Whether an event belongs in the chosen view's log: a side sees its own
 * sightings and what happens to its own units, not the enemy's.
 */
export function eventInView(e: SimEvent, view: ViewMode, sideOf: (unitId: unknown) => string | undefined): boolean {
  if (view === "all") return true;
  const p = e.payload ?? {};
  switch (e.type) {
    case "contactGained":
    case "contactLost":
      return p.side === view;
    case "command": {
      // Who plays which side is no secret.
      const c = p.command as Command;
      return c.kind === "setAi" || sideOf(c.unit) === view;
    }
    case "phaseStarted":
    case "phaseEnded":
      // A side knows its own plan, not the enemy's.
      return p.side === view;
    case "routeBlocked":
    case "orderCompleted":
    case "unitLanded":
    case "losses":
    case "unitBroken":
    case "tookOff":
    case "onStation":
    case "returning":
    case "landed":
    case "flightReady":
    case "arrived":
    case "unitReady":
    case "ammoLow":
    case "ammoOut":
    case "fuelLow":
    case "fuelOut":
    case "resupplyStarted":
    case "resupplied":
    case "supplyExhausted":
      // Its own flights' comings and goings and its own supplies; the enemy's airbases and depots are not watched.
      return sideOf(p.unit) === view;
    case "fireOpened":
      // A side knows when its units fire and when they are fired on.
      return sideOf(p.unit) === view || sideOf(p.target) === view;
    case "missilesLaunched":
    case "missilesLost":
      // A side knows what it fires; the enemy learns of a salvo only when it spots it.
      return sideOf(p.unit) === view;
    case "missilesSpotted":
    case "minefieldFound":
      return p.side === view;
    case "rerouted":
    case "mineStrike":
      // A side knows where it lays mines and when its own ships set them off; the side that laid them does not see it happen.
      return sideOf(p.unit) === view;
    case "minesSwept":
      return sideOf((p.units as unknown[])[0]) === view;
    case "minefieldCleared":
      // The side that laid it, and the side that swept it (which knew of it).
      return p.side === view || p.discovered === true;
    case "missilesShotDown":
    case "missilesArrived":
      // The defender shot or was hit; the side that fired watches its salvo.
      return sideOf(p.unit) === view || sideOf(p.target) === view;
    case "unitDestroyed":
      // Only units a side was firing at (or that crossed its mines) can be destroyed by it, so it always knows; but not
      // which troops went down with a ship it sank.
      return p.aboard ? sideOf(p.unit) === view : true;
    default:
      return true;
  }
}
