import { createWorld, type UnitState, type WorldState } from "@whatifsim/sim";

export interface DemoArea {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Used until a target area is drawn: central Crete. */
export const DEFAULT_DEMO_AREA: DemoArea = { west: 24.6, south: 35.05, east: 25.4, north: 35.35 };

export const DEMO_SEED = 1;

/**
 * Placeholder scenario that exercises the run loop: one attacker unit crossing
 * the area west → east and one defender holding its centre. Real forces,
 * orders and combat arrive in milestones 2 and 4.
 */
export function createDemoWorld(area: DemoArea = DEFAULT_DEMO_AREA, seed = DEMO_SEED): WorldState {
  const midLat = (area.south + area.north) / 2;
  const midLon = (area.west + area.east) / 2;
  const insetLon = (area.east - area.west) * 0.1;
  const units: UnitState[] = [
    {
      id: "demo-attacker",
      side: "attacker",
      name: "Demo attacker",
      position: { lon: area.west + insetLon, lat: midLat },
      destination: { lon: area.east - insetLon, lat: midLat },
      speedKph: 30,
    },
    {
      id: "demo-defender",
      side: "defender",
      name: "Demo defender",
      position: { lon: midLon, lat: midLat + (area.north - area.south) * 0.2 },
    },
  ];
  return createWorld({ seed, units });
}
