import type { GeoPoint } from "@whatifsim/sim";
import type { UnitView } from "../workers/protocol";

/**
 * Route points still ahead of a unit: the rest of its current order's route,
 * then each queued order's route. An attack order that is engaged (halted and
 * firing) has no route left.
 */
export function remainingLonLats(unit: Pick<UnitView, "orders">, paths: Record<string, GeoPoint[]>): GeoPoint[] {
  const points: GeoPoint[] = [];
  unit.orders.forEach((o, k) => {
    const path = paths[o.id];
    if (!path || (k === 0 && o.engaged)) return;
    // path[0] is where the order starts, i.e. where the unit is (or will be) at that moment.
    for (let i = k === 0 ? Math.max(1, o.next) : 1; i < path.length; i++) points.push(path[i]!);
  });
  return points;
}
