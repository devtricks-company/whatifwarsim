import { strength } from "../combat/strength";
import { distanceM, interpolateGreatCircle } from "../core/geo";
import type { Contact, GeoPoint, SideAi, SideId, SimContext, UnitState, WorldState } from "../core/types";
import { isShip } from "../naval/status";
import { applyCommand, orderProblem, plannedEnd, type AiReason, type OrderSpec } from "../orders/commands";
import { cargoCapacityT, isFixed, isShort, lowestLevel } from "../supply/levels";

/**
 * One review of a side by the computer, playing a basic defence. Each unit
 * has a post: where it stood (or was headed) when the computer took it over;
 * for a flight, the point it patrols. Units are reviewed in the order they
 * are listed, and each gets at most one new order:
 *
 * 1. A broken unit falls back to the nearest friendly depot.
 * 2. A unit attacking an enemy that is now further than `pursuitM` from its
 *    post breaks off and goes back. Other units with orders carry on.
 * 3. A supply unit (one that carries cargo) reloads at the nearest depot when
 *    its cargo is low, waits there until it is full, goes to the nearest unit
 *    whose fuel or any ammunition is below `resupplyLevel` and that no supply
 *    source can reach (stopping half its reach short), and otherwise goes back
 *    to its post once no unit within reach is short of anything.
 * 4. A unit that is not firing, strong enough (`minAttackStrength`), not held
 *    down (`maxAttackSuppression`) and not low on fuel goes after the nearest
 *    enemy its side can see within `engageRadiusM` of its post, if its weapons
 *    can hurt it. Units with indirect-fire weapons (artillery) or missiles in
 *    flight (coastal missile batteries, missile ships) never move out: they
 *    fire from where they are.
 * 5. An idle unit more than `postToleranceM` from its post goes back to it.
 * 6. An idle flight patrols over its post.
 *
 * It knows only what its side has seen (its contacts) and gives only orders a
 * player could give, through `applyCommand`, marked as its own.
 */
export function reviewDefence(world: WorldState, ctx: SimContext, side: SideId, state: SideAi): void {
  const own = world.units.filter((u) => u.side === side);
  state.posts = postsFor(own, state.posts);
  const enemies = new Map(world.units.filter((u) => u.side !== side).map((u) => [u.id, u]));
  const inSight = world.contacts[side].filter((c) => c.inSight && enemies.has(c.unit));
  const order = (unit: UnitState, orders: OrderSpec[], reason: AiReason, about?: string): boolean => {
    if (orderProblem(world, ctx, unit, orders)) return false;
    return applyCommand(world, ctx, { kind: "setOrders", unit: unit.id, orders }, about ? { by: "ai", reason, about } : { by: "ai", reason });
  };
  const needy = unitsToResupply(world, ctx, own);
  const served = new Set<string>();

  for (const unit of own) {
    if (isFixed(unit)) continue;
    const post = state.posts[unit.id]!;
    if (unit.flight) {
      if (!unit.broken && unit.orders.length === 0) order(unit, [{ kind: "patrol", to: post }], "patrol");
      continue;
    }
    // 1. Fall back once, to the nearest depot; that becomes its post.
    if (unit.broken) {
      const depot = nearest(own.filter(isFixed), unit.position);
      if (depot && distanceM(post, depot.position) > ctx.ai.postToleranceM && order(unit, [{ kind: "move", to: depot.position }], "withdraw", depot.id)) {
        state.posts[unit.id] = { ...depot.position };
      }
      continue;
    }
    // 2. Never chase far from the post.
    const current = unit.orders[0];
    if (current?.kind === "attack") {
      const target = world.contacts[side].find((c) => c.unit === current.target);
      if (target && distanceM(post, target.position) > ctx.ai.pursuitM) order(unit, [{ kind: "move", to: post }], "breakOff", current.target);
      continue;
    }
    if (unit.orders.length > 0) continue;
    // 3. Supply units.
    if (unit.cargo !== null) {
      reviewSupplyUnit(world, ctx, unit, post, own, needy, served, order);
      continue;
    }
    // 4. Go after an enemy near the post that it cannot reach from where it is.
    if (unit.firing.length > 0) continue;
    if (canAttack(ctx, unit)) {
      const targets = inSight
        .filter((c) => !enemies.get(c.unit)!.flight && distanceM(post, c.position) <= ctx.ai.engageRadiusM)
        .sort(byDistanceFrom(unit.position));
      if (targets.some((c) => order(unit, [{ kind: "attack", target: c.unit }], "engage", c.unit))) continue;
    }
    // 5. Back to its post.
    if (distanceM(unit.position, post) > ctx.ai.postToleranceM) order(unit, [{ kind: "move", to: post }], "return");
  }
}

type Order = (unit: UnitState, orders: OrderSpec[], reason: AiReason, about?: string) => boolean;

function reviewSupplyUnit(
  world: WorldState,
  ctx: SimContext,
  unit: UnitState,
  post: GeoPoint,
  own: readonly UnitState[],
  needy: readonly UnitState[],
  served: Set<string>,
  order: Order,
): void {
  const capacity = cargoCapacityT(unit);
  const depots = own.filter((u) => isFixed(u) && u.cargo !== null && u.cargo > 0);
  const depotInReach = depots.some((d) => distanceM(unit.position, d.position) <= ctx.supply.rangeM);
  // Reloading: wait until full.
  if (depotInReach && unit.cargo! < capacity) return;
  if (unit.cargo! < ctx.supply.lowLevel * capacity) {
    const depot = nearest(depots, unit.position);
    if (depot) order(unit, [{ kind: "move", to: depot.position }], "reload", depot.id);
    return;
  }
  const client = needy.filter((u) => !served.has(u.id)).sort(byDistanceFrom(unit.position))[0];
  if (client) {
    served.add(client.id);
    const d = distanceM(client.position, unit.position);
    const stopM = ctx.supply.rangeM / 2;
    const to = d > stopM ? interpolateGreatCircle(client.position, unit.position, stopM / d) : client.position;
    order(unit, [{ kind: "move", to }], "resupply", client.id);
    return;
  }
  const busy = own.some((u) => u !== unit && !u.flight && !isFixed(u) && !isShip(u) && isShort(u) && distanceM(u.position, unit.position) <= ctx.supply.rangeM);
  if (!busy && distanceM(unit.position, post) > ctx.ai.postToleranceM) order(unit, [{ kind: "move", to: post }], "return");
}

/**
 * Land units (not supply units or installations) at a halt, not broken, whose
 * fuel or any ammunition is below the resupply level and that no supply
 * source with stock reaches, or will reach once its orders are done. Ships
 * are left out: only a naval base can rearm them.
 */
function unitsToResupply(world: WorldState, ctx: SimContext, own: readonly UnitState[]): UnitState[] {
  const sources = own.filter((u) => u.cargo !== null && u.cargo > 0 && !u.broken && !u.flight);
  return own.filter(
    (u) =>
      !u.flight &&
      !isFixed(u) &&
      !isShip(u) &&
      u.cargo === null &&
      !u.broken &&
      u.orders.length === 0 &&
      lowestLevel(u) < ctx.ai.resupplyLevel &&
      !sources.some((s) => distanceM(plannedEnd(s), u.position) <= ctx.supply.rangeM),
  );
}

function canAttack(ctx: SimContext, unit: UnitState): boolean {
  if (strength(unit) < ctx.ai.minAttackStrength || unit.suppression > ctx.ai.maxAttackSuppression) return false;
  if (unit.fuel !== null && unit.fuel < ctx.supply.lowLevel) return false;
  return !unit.elements.some((e) =>
    e.weapons.some((m) => {
      const w = ctx.weapons[m.weapon];
      return w?.indirect || w?.missile !== undefined;
    }),
  );
}

/**
 * Posts for the side's units, in the order they are listed: kept for units
 * that have one, new ones for the rest (where a land unit's orders end; where
 * a flight patrols, or else over the middle of the side's land posts). Units
 * no longer in the world are dropped.
 */
function postsFor(own: readonly UnitState[], old: Record<string, GeoPoint>): Record<string, GeoPoint> {
  const posts: Record<string, GeoPoint> = {};
  for (const u of own) if (!u.flight) posts[u.id] = old[u.id] ?? plannedEnd(u);
  const land = own.filter((u) => !u.flight && !isFixed(u)).map((u) => posts[u.id]!);
  for (const u of own) {
    if (!u.flight) continue;
    const patrol = u.orders.find((o) => o.kind === "patrol");
    const fallback = land.length > 0 ? middle(land) : u.flight.base;
    posts[u.id] = old[u.id] ?? (patrol ? { ...patrol.to } : fallback);
  }
  // Same key order as the unit list, flights included, so the state hashes the same however it was built.
  return Object.fromEntries(own.map((u) => [u.id, posts[u.id]!]));
}

function middle(points: readonly GeoPoint[]): GeoPoint {
  let lon = 0;
  let lat = 0;
  for (const p of points) {
    lon += p.lon;
    lat += p.lat;
  }
  return { lon: lon / points.length, lat: lat / points.length };
}

function nearest<T extends { position: GeoPoint }>(items: readonly T[], from: GeoPoint): T | undefined {
  return [...items].sort(byDistanceFrom(from))[0];
}

/** Nearest first; ties keep the list order (the sort is stable). */
function byDistanceFrom(from: GeoPoint) {
  return (a: { position: GeoPoint } | Contact, b: { position: GeoPoint } | Contact) => distanceM(from, a.position) - distanceM(from, b.position);
}
