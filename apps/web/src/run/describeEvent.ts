import type { Command, SimEvent } from "@whatifsim/sim";

/** Name of a platform type, for loss reports. */
export type PlatformNamer = (platformId: string) => string;

const sideName = (side: unknown) => (side === "attacker" ? "Attacker" : side === "defender" ? "Defender" : String(side));

/** One line of the event log. */
export function describeEvent(
  e: SimEvent,
  nameOf: (id: unknown) => string,
  platformName: PlatformNamer = (id) => id,
  /** Whether the reader may know who fired; when not, enemy fire is reported without its shooter. */
  shooterKnown: (unitId: unknown) => boolean = () => true,
): string {
  const p = e.payload ?? {};
  switch (e.type) {
    case "command": {
      const c = p.command as Command;
      const attack = c.orders.find((o) => o.kind === "attack");
      if (attack) return `${nameOf(c.unit)} ordered to attack ${nameOf(attack.target)}`;
      if (c.kind === "addOrders") return `${nameOf(c.unit)}: stop added`;
      return c.orders.length === 0 ? `${nameOf(c.unit)} ordered to hold` : `${nameOf(c.unit)} given new orders`;
    }
    case "commandRejected":
      return `Order rejected: ${String(p.reason)}`;
    case "routeBlocked":
      return `${nameOf(p.unit)} cannot reach its destination and heads for the closest point it can reach`;
    case "orderCompleted":
      if (p.outcome === "destroyed") return `${nameOf(p.unit)}: its target was destroyed`;
      if (p.outcome === "lost") return `${nameOf(p.unit)} lost track of its target`;
      if (p.outcome === "noWeapons") return `${nameOf(p.unit)} has nothing left that can hurt its target`;
      if (p.blocked) return `${nameOf(p.unit)} stopped at the closest point it can reach`;
      return p.remaining === 0 ? `${nameOf(p.unit)} reached its destination` : `${nameOf(p.unit)} reached a stop`;
    case "contactGained":
      return `${sideName(p.side)} spotted ${nameOf(p.unit)}`;
    case "contactLost":
      return `${sideName(p.side)} lost sight of ${nameOf(p.unit)}`;
    case "fireOpened":
      if (!shooterKnown(p.unit)) return p.indirect ? `${nameOf(p.target)} came under artillery fire` : `${nameOf(p.target)} came under fire`;
      return p.indirect ? `${nameOf(p.unit)} fired on ${nameOf(p.target)}` : `${nameOf(p.unit)} opened fire on ${nameOf(p.target)}`;
    case "losses": {
      const lost = Object.entries(p.lost as Record<string, number>).map(([id, n]) => `${n} × ${platformName(id)}`);
      return `${nameOf(p.unit)} lost ${lost.join(", ")}`;
    }
    case "unitBroken":
      return `${nameOf(p.unit)} is no longer combat effective`;
    case "unitDestroyed":
      return `${nameOf(p.unit)} destroyed`;
    default:
      return e.type;
  }
}
