import type { Command, SimEvent } from "@whatifsim/sim";

/** One line of the event log. */
export function describeEvent(e: SimEvent, nameOf: (id: unknown) => string): string {
  const p = e.payload ?? {};
  switch (e.type) {
    case "command": {
      const c = p.command as Command;
      if (c.kind === "addOrders") return `${nameOf(c.unit)}: stop added`;
      return c.orders.length === 0 ? `${nameOf(c.unit)} ordered to hold` : `${nameOf(c.unit)} given new orders`;
    }
    case "commandRejected":
      return `Order rejected: ${String(p.reason)}`;
    case "routeBlocked":
      return `${nameOf(p.unit)} cannot reach its destination and heads for the closest point it can reach`;
    case "orderCompleted":
      if (p.blocked) return `${nameOf(p.unit)} stopped at the closest point it can reach`;
      return p.remaining === 0 ? `${nameOf(p.unit)} reached its destination` : `${nameOf(p.unit)} reached a stop`;
    default:
      return e.type;
  }
}
