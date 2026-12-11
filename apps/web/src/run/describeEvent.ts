import type { Command, SimEvent } from "@whatifsim/sim";
import { formatSimTime } from "./format";

/** What the log knows besides unit names. */
export interface DescribeOptions {
  /** Name of a platform type, for loss reports. */
  platformName?: (platformId: string) => string;
  /** Name of a weapon, for ammunition reports. */
  weaponName?: (weaponId: string) => string;
  /** Whether the reader may know who fired; when not, enemy fire is reported without its shooter. */
  shooterKnown?: (unitId: unknown) => boolean;
  /** Whether a unit is a flight (told to hold, it flies home). */
  isFlight?: (unitId: unknown) => boolean;
}

const sideName = (side: unknown) => (side === "attacker" ? "Attacker" : side === "defender" ? "Defender" : String(side));

/** "1 missile", "3 missiles". */
const plural = (n: unknown, noun: string) => `${String(n)} ${noun}${Number(n) === 1 ? "" : "s"}`;
const capitalizeFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "2 × Generic anti-ship missile". */
const missiles = (n: unknown, weapon: string) => `${String(n)} × ${weapon}`;

/** What the computer did with one of its units, and why. */
function describeAiOrder(unit: string, reason: string, about: string): string {
  switch (reason) {
    case "withdraw":
      return `${unit} is falling back to ${about}`;
    case "breakOff":
      return `${unit} breaks off the chase and returns to its position`;
    case "engage":
      return `${unit} moves out to engage ${about}`;
    case "resupply":
      return `${unit} sent to resupply ${about}`;
    case "reload":
      return `${unit} heads to ${about} to reload`;
    case "rearm":
      return `${unit} heads to ${about} to rearm`;
    case "sweep":
      return `${unit} sent to clear an enemy minefield`;
    case "return":
      return `${unit} returns to its position`;
    case "patrol":
      return `${unit} sent on patrol`;
    case "advance":
      return `${unit} advances on ${about}`;
    case "moveUp":
      return `${unit} moves up to keep ${about} in range`;
    case "counterattack":
      return `${unit} counterattacks to take back ${about}`;
    default:
      return `${unit} given new orders`;
  }
}

/** One line of the event log. */
export function describeEvent(e: SimEvent, nameOf: (id: unknown) => string, options: DescribeOptions = {}): string {
  const { platformName = (id) => id, weaponName = (id) => id, shooterKnown = () => true, isFlight = () => false } = options;
  const p = e.payload ?? {};
  switch (e.type) {
    case "command": {
      const c = p.command as Command;
      if (c.kind === "setAi") {
        if (!c.enabled) return `${sideName(c.side)} taken over by the player`;
        return `${sideName(c.side)} handed to the computer${c.doctrine ? ` (${c.doctrine.name})` : ""}`;
      }
      if (p.by === "ai") return describeAiOrder(nameOf(c.unit), String(p.reason), nameOf(p.about));
      if (p.by === "plan") return `${nameOf(c.unit)} sets off on its planned orders`;
      const attack = c.orders.find((o) => o.kind === "attack");
      if (attack) return `${nameOf(c.unit)} ordered to attack ${nameOf(attack.target)}`;
      if (c.orders.some((o) => o.kind === "patrol")) return `${nameOf(c.unit)} ordered to patrol`;
      if (c.orders.some((o) => o.kind === "layMines")) return `${nameOf(c.unit)} ordered to lay mines`;
      const pickup = c.orders.find((o) => o.kind === "pickup");
      if (pickup) return `${nameOf(c.unit)} ordered to pick up ${nameOf(pickup.troops)}`;
      if (c.orders.some((o) => o.kind === "land")) return `${nameOf(c.unit)} ordered to land its troops`;
      const embark = c.orders.find((o) => o.kind === "embark");
      if (embark) return `${nameOf(c.unit)} ordered to embark on ${nameOf(embark.ship)}`;
      if (c.kind === "addOrders") return `${nameOf(c.unit)}: stop added`;
      if (c.orders.length === 0) return isFlight(c.unit) ? `${nameOf(c.unit)} ordered back to base` : `${nameOf(c.unit)} ordered to hold`;
      return `${nameOf(c.unit)} given new orders`;
    }
    case "commandRejected":
      return `Order rejected: ${String(p.reason)}`;
    case "routeBlocked":
      return `${nameOf(p.unit)} cannot reach its destination and heads for the closest point it can reach`;
    case "orderCompleted":
      if (p.outcome === "destroyed") return `${nameOf(p.unit)}: its target was destroyed`;
      if (p.outcome === "lost") return `${nameOf(p.unit)} lost track of its target`;
      if (p.outcome === "noWeapons") return `${nameOf(p.unit)} has nothing left that can hurt its target`;
      if (p.outcome === "laid") return `${nameOf(p.unit)} laid ${plural(p.count, "mine")}`;
      if (p.outcome === "landed") return isFlight(p.unit) ? `${nameOf(p.unit)} has set all its troops down` : `${nameOf(p.unit)} has put all its troops ashore`;
      if (p.outcome === "nothingAboard")
        return `${nameOf(p.unit)} reached the ${isFlight(p.unit) ? "landing zone" : "beach"} with no troops left aboard`;
      if (p.outcome === "noBeach") return `${nameOf(p.unit)} found no shore in reach to land on: its troops stay aboard`;
      if (p.outcome === "embarked") return `${nameOf(p.unit)} is aboard ${nameOf(p.ship)}`;
      if (p.outcome === "shipGone") return `${nameOf(p.unit)} cannot embark: ${nameOf(p.ship)} is gone`;
      if (p.outcome === "noRoom" && p.troops) return `${nameOf(p.unit)} has no room left for ${nameOf(p.troops)}`;
      if (p.outcome === "noRoom") return `${nameOf(p.unit)} cannot embark: no room left aboard ${nameOf(p.ship)}`;
      if (p.outcome === "pickedUp") return `${nameOf(p.unit)} picked up ${nameOf(p.troops)}`;
      if (p.outcome === "troopsGone") return `${nameOf(p.unit)} cannot pick up ${nameOf(p.troops)}: it is gone`;
      if (p.outcome === "outOfReach") return `${nameOf(p.unit)} cannot get close enough to ${nameOf(p.ship)} to embark`;
      if (p.blocked) return `${nameOf(p.unit)} stopped at the closest point it can reach`;
      return p.remaining === 0 ? `${nameOf(p.unit)} reached its destination` : `${nameOf(p.unit)} reached a stop`;
    case "contactGained":
      return `${sideName(p.side)} spotted ${nameOf(p.unit)}`;
    case "contactLost":
      return `${sideName(p.side)} lost sight of ${nameOf(p.unit)}`;
    case "fireOpened":
      if (!shooterKnown(p.unit)) return p.indirect ? `${nameOf(p.target)} came under artillery fire` : `${nameOf(p.target)} came under fire`;
      return p.indirect ? `${nameOf(p.unit)} fired on ${nameOf(p.target)}` : `${nameOf(p.unit)} opened fire on ${nameOf(p.target)}`;
    case "missilesLaunched":
      return `${nameOf(p.unit)} fired ${missiles(p.count, weaponName(String(p.weapon)))} at ${nameOf(p.target)}`;
    case "minefieldFound":
      if (p.how === "strike") return `${sideName(p.side)} now knows of the minefield ${nameOf(p.by)} ran into`;
      return p.how === "sweeper" ? `${nameOf(p.by)} sailed into an enemy minefield` : `${nameOf(p.by)} found an enemy minefield`;
    case "rerouted":
      return `${nameOf(p.unit)} changes course to keep clear of a minefield`;
    case "mineStrike": {
      const lost = Number(p.lost);
      return `${nameOf(p.unit)} set off ${plural(p.hits, "mine")}: ${lost === 0 ? "no ship lost" : `${plural(lost, "ship")} lost`}`;
    }
    case "minesSwept": {
      const by = (Array.isArray(p.units) ? p.units : []).map(nameOf).join(", ");
      return `${by} cleared ${plural(p.count, "mine")} (${String(p.left)} left)`;
    }
    case "minefieldCleared":
      return `${sideName(p.side)} minefield cleared`;
    case "missilesSpotted":
      return `${sideName(p.side)} spotted ${plural(p.count, "missile")} flying at ${nameOf(p.target)}`;
    case "missilesShotDown": {
      const by = (Array.isArray(p.by) ? p.by : []).map(nameOf).join(", ");
      const left = Number(p.left) > 0 ? ` (${p.left} still flying)` : "";
      return `${by} shot down ${plural(p.count, "missile")} flying at ${nameOf(p.target)}${left}`;
    }
    case "missilesArrived": {
      const hits = Number(p.hits);
      const result = hits === 0 ? (Number(p.count) === 1 ? "it missed" : "all missed") : `${plural(hits, "hit")}`;
      return `${capitalizeFirst(plural(p.count, "missile"))} reached ${nameOf(p.target)}: ${result}`;
    }
    case "missilesLost":
      return p.reason === "range"
        ? `${plural(p.count, "missile")} fired by ${nameOf(p.unit)} ran out of fuel before reaching ${nameOf(p.target)}`
        : `${plural(p.count, "missile")} fired by ${nameOf(p.unit)} lost ${Number(p.count) === 1 ? "its" : "their"} target`;
    case "losses": {
      const lost = Object.entries(p.lost as Record<string, number>).map(([id, n]) => `${n} × ${platformName(id)}`);
      return `${nameOf(p.unit)} lost ${lost.join(", ")}${p.aboard ? ` aboard ${nameOf(p.aboard)}` : ""}`;
    }
    case "unitLanded":
      return isFlight(p.ship) ? `${nameOf(p.unit)} was set down by ${nameOf(p.ship)}` : `${nameOf(p.unit)} came ashore from ${nameOf(p.ship)}`;
    case "unitBroken":
      return `${nameOf(p.unit)} is no longer combat effective`;
    case "unitDestroyed":
      return p.aboard ? `${nameOf(p.unit)} went down with ${nameOf(p.aboard)}` : `${nameOf(p.unit)} destroyed`;
    case "tookOff":
      return `${nameOf(p.unit)} took off`;
    case "onStation":
      return `${nameOf(p.unit)} is on its patrol station`;
    case "returning":
      if (p.reason === "fuel") return `${nameOf(p.unit)} is low on fuel and heads back to base`;
      if (p.reason === "weapons") return `${nameOf(p.unit)} has used up its weapons and heads back to base`;
      return `${nameOf(p.unit)} heads back to base`;
    case "landed":
      return `${nameOf(p.unit)} landed; refuelled and rearmed by ${formatSimTime(Number(p.readyAt))}`;
    case "flightReady":
      return `${nameOf(p.unit)} is refuelled, rearmed and ready to fly`;
    case "arrived":
      return `${nameOf(p.unit)} arrives in the theater`;
    case "phaseStarted":
      return `${String(p.name)} begins (${String(p.side)})`;
    case "phaseEnded":
      return `${String(p.name)} is over: its units have no orders from it left (${String(p.side)})`;
    case "objectiveTaken":
      return `The ${String(p.side)} takes ${String(p.name)} from the ${String(p.from)}`;
    case "objectiveContested":
      return `${String(p.name)} is contested: both sides have units in it`;
    case "outcome":
      return p.reason === "held"
        ? `The attacker wins: it held the objectives it needed for long enough`
        : `The defender wins: it held out until the time limit`;
    case "unitReady":
      return isFlight(p.unit) ? `${nameOf(p.unit)} is ready to fly` : `${nameOf(p.unit)} is ready`;
    case "ammoLow":
      return `${nameOf(p.unit)} is running low on ${weaponName(String(p.weapon))} ammunition`;
    case "ammoOut":
      return `${nameOf(p.unit)} is out of ${weaponName(String(p.weapon))} ammunition`;
    case "fuelLow":
      return `${nameOf(p.unit)} is running low on fuel`;
    case "fuelOut":
      return `${nameOf(p.unit)} is out of fuel and has stopped`;
    case "resupplyStarted":
      return `${nameOf(p.unit)} is being resupplied by ${nameOf(p.by)}`;
    case "resupplied":
      return `${nameOf(p.unit)} is fully resupplied`;
    case "supplyExhausted":
      return `${nameOf(p.unit)} has run out of supplies`;
    default:
      return e.type;
  }
}
