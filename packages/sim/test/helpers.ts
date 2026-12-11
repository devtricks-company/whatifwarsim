import { cellCenter, cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo/grid";
import type {
  AiModel,
  AirModel,
  SupplyModel,
  CombatModel,
  DetectionModel,
  ElementState,
  GeoPoint,
  MovementTable,
  NavalModel,
  SensorSpec,
  SimContext,
  UnitSpec,
  UnitState,
  WeaponTable,
} from "../src";

/** Round numbers: 36 km/h = 10 m/s, 18 = 5 m/s, 7.2 = 2 m/s, 3.6 = 1 m/s. */
export const TEST_TABLE: MovementTable = {
  tracked: { roadKph: 36, terrainKph: { open: 18, rough: 9, forest: 7.2, urban: 9, wetland: 3.6 }, maxSlope: 0.6 },
  wheeled: { roadKph: 54, terrainKph: { open: 18, rough: 7.2, forest: 3.6, urban: 18, wetland: 0 }, maxSlope: 0.3 },
  foot: { roadKph: 3.6, terrainKph: { open: 3.6, rough: 1.8, forest: 1.8, urban: 3.6, wetland: 1.8 }, maxSlope: 1 },
};

export const TEST_DETECTION: DetectionModel = {
  scanSeconds: 30,
  memorySeconds: 600,
  signatureFactor: { "very-low": 0.4, low: 0.6, medium: 0.8, high: 1, "very-high": 1.2 },
  concealment: { open: 1, rough: 1, forest: 0.5, urban: 0.5, wetland: 1 },
  clutterHeightM: { open: 0, rough: 0, forest: 15, urban: 10, wetland: 0 },
  observerHeightM: 3,
  targetHeightM: 2.5,
};

/** 4 km optics that see ground units. */
export const OPTICS: SensorSpec = { name: "optics", rangeM: 4000, detects: ["infantry", "light-armor", "heavy-armor"], lineOfSight: true };

/** Round numbers so expected kills are easy to work out. */
export const TEST_WEAPONS: WeaponTable = {
  gun: { name: "Gun", minRangeM: 0, maxRangeM: 3000, ratePerMin: 4, pk: { "heavy-armor": 0.5, "light-armor": 0.6 }, indirect: false, roundKg: 10 },
  mg: { name: "MG", minRangeM: 0, maxRangeM: 1500, ratePerMin: 4, pk: { infantry: 0.2 }, indirect: false, roundKg: 10 },
  howitzer: { name: "Howitzer", minRangeM: 3000, maxRangeM: 20000, ratePerMin: 2, pk: { "heavy-armor": 0.05, infantry: 0.1 }, indirect: true, roundKg: 10 },
  aam: { name: "AAM", minRangeM: 1000, maxRangeM: 40000, ratePerMin: 4, pk: { "fixed-wing": 0.5 }, indirect: false, roundKg: 10 },
  bomb: { name: "Bomb", minRangeM: 0, maxRangeM: 10000, ratePerMin: 4, pk: { "heavy-armor": 0.5, "light-armor": 0.5 }, indirect: false, roundKg: 10 },
  sam: { name: "SAM", minRangeM: 2000, maxRangeM: 30000, ratePerMin: 4, pk: { "fixed-wing": 0.5 }, indirect: false, roundKg: 10 },
  naval: { name: "Naval gun", minRangeM: 0, maxRangeM: 15000, ratePerMin: 4, pk: { "surface-ship": 0.1, "heavy-armor": 0.1 }, indirect: false, roundKg: 10 },
  // 250 m/s: 1250 m per 5 s tick. Two missiles per ship in a salvo.
  asm: {
    name: "Anti-ship missile",
    minRangeM: 2000,
    maxRangeM: 100000,
    ratePerMin: 1,
    pk: { "surface-ship": 0.5 },
    indirect: false,
    roundKg: 100,
    missile: { speedMps: 250, heightM: 5, signature: "low", salvo: 2 },
  },
  // One shot a second, every one of them a kill: a salvo in its band is shot down at once.
  interceptor: { name: "Interceptor", minRangeM: 2000, maxRangeM: 20000, ratePerMin: 60, pk: { missile: 1 }, indirect: false, roundKg: 10 },
  // Six a minute per mount: half a mine per 5 s tick. Every mine set off sinks the ship.
  mine: {
    name: "Mine",
    minRangeM: 0,
    maxRangeM: 1,
    ratePerMin: 6,
    pk: { "surface-ship": 1, "small-boat": 1 },
    indirect: false,
    roundKg: 500,
    mine: { dangerWidthM: 100 },
  },
};

/** Round numbers: half of a ship's rate of fire is aimed, and under way it hits half as often. */
export const TEST_NAVAL: NavalModel = { fireShare: 0.5, movingFireFactor: 0.5, minefieldRadiusM: 1000, shoreRangeM: 1000 };

/** 2 km mine-hunting sonar: finds minefields, sees nothing else. */
export const MINE_SONAR: SensorSpec = { name: "mine sonar", rangeM: 2000, detects: ["mine"], lineOfSight: false };

/** 60 km air search radar that sees aircraft and missiles (36 km against a low-signature missile). */
export const MISSILE_RADAR: SensorSpec = { name: "air radar", rangeM: 60000, detects: ["fixed-wing", "missile"], lineOfSight: true };

/** 60 km surface search radar that sees ships. */
export const SURFACE_RADAR: SensorSpec = { name: "surface radar", rangeM: 60000, detects: ["surface-ship"], lineOfSight: true };

/** Round numbers: 1 km supply range, a minute per handover, full in an hour, low at 25 %. */
export const TEST_SUPPLY: SupplyModel = {
  intervalSeconds: 60,
  rangeM: 1000,
  refillPerHour: 1,
  lowLevel: 0.25,
  maxSuppression: 0.05,
};

/** Round numbers: think every minute, a 3 km zone, a 5 km leash, supplies sent below half. */
export const TEST_AI: AiModel = {
  name: "Test defence",
  posture: "defence",
  thinkSeconds: 60,
  engageRadiusM: 3000,
  pursuitM: 5000,
  minAttackStrength: 0.6,
  maxAttackSuppression: 0.25,
  resupplyLevel: 0.5,
  postToleranceM: 200,
  counterattackM: 0,
  boundM: 2000,
  cohesionM: 2000,
};

/** Round numbers: aircraft at 5 km, 10 min turnarounds, every shot aimed. */
export const TEST_AIR: AirModel = {
  cruiseAltitudeM: 5000,
  turnaroundSeconds: 600,
  fuelReserve: 0.2,
  airborneFireShare: 1,
  airDefenseShare: 1,
};

/** 50 km radar that sees aircraft. */
export const RADAR: SensorSpec = { name: "radar", rangeM: 50000, detects: ["fixed-wing"], lineOfSight: true };

/** 20 km targeting pod that sees ground units. */
export const POD: SensorSpec = { name: "pod", rangeM: 20000, detects: ["infantry", "light-armor", "heavy-armor"], lineOfSight: true };

export const TEST_COMBAT: CombatModel = {
  intervalSeconds: 15,
  // Every shot aimed, so expected shots are simply rate × time.
  directFireShare: 1,
  indirectFireShare: 1,
  pkAtMaxRange: 0.5,
  cover: { open: 1, rough: 1, forest: 0.5, urban: 0.5, wetland: 1 },
  movingFireFactor: 0.5,
  suppressionPerShot: 0.2,
  suppressionHalfLifeSeconds: 60,
  suppressedFireFactor: 0.3,
  breakpoint: 0.5,
  standoff: 0.8,
};

/** `count` tanks with one gun each. */
export function tanks(count: number): ElementState {
  return { platform: "tank", name: "Tank", targetClass: "heavy-armor", count, initial: count, weapons: [{ weapon: "gun", count: 1 }] };
}

/** `count` infantry squads with one MG each. */
export function squads(count: number): ElementState {
  return { platform: "squad", name: "Squad", targetClass: "infantry", count, initial: count, weapons: [{ weapon: "mg", count: 1 }] };
}

/** `count` howitzers. */
export function guns(count: number): ElementState {
  return { platform: "howitzer", name: "Howitzer", targetClass: "light-armor", count, initial: count, weapons: [{ weapon: "howitzer", count: 1 }] };
}

/** `count` fighters with two air-to-air missiles each. */
export function fighters(count: number): ElementState {
  return { platform: "fighter", name: "Fighter", targetClass: "fixed-wing", count, initial: count, weapons: [{ weapon: "aam", count: 1, load: 2 }] };
}

/** `count` attack aircraft with two bombs each. */
export function strikers(count: number): ElementState {
  return { platform: "striker", name: "Striker", targetClass: "fixed-wing", count, initial: count, weapons: [{ weapon: "bomb", count: 1, load: 2 }] };
}

/** `count` frigates with one naval gun each. */
export function frigates(count: number): ElementState {
  return { platform: "frigate", name: "Frigate", targetClass: "surface-ship", count, initial: count, weapons: [{ weapon: "naval", count: 1 }] };
}

/** `count` missile ships: each with four anti-ship missiles (one in each launcher) and nothing else. */
export function missileShips(count: number): ElementState {
  return { platform: "missile-ship", name: "Missile ship", targetClass: "surface-ship", count, initial: count, weapons: [{ weapon: "asm", count: 4, load: 1 }] };
}

/** `count` minelayers, each with two mine rails of `load` mines (one mine per tick each, both rails together). */
export function minelayers(count: number, load = 12): ElementState {
  return { platform: "minelayer", name: "Minelayer", targetClass: "surface-ship", count, initial: count, weapons: [{ weapon: "mine", count: 2, load }] };
}

/** `count` mine countermeasures vessels, each clearing 72 mines an hour (one every 10 ticks). */
export function sweepers(count: number): ElementState {
  return { platform: "sweeper", name: "Minesweeper", targetClass: "small-boat", count, initial: count, weapons: [], sweepPerHour: 72 };
}

/** `count` landing ships, each lifting 300 t of troops and landing (or taking aboard) 720 t an hour: a tonne a tick. */
export function landingShips(count: number): ElementState {
  return { platform: "lst", name: "Landing ship", targetClass: "surface-ship", count, initial: count, weapons: [], liftT: 300, landingTPerHour: 720 };
}

/** `count` tanks of 50 t each (one gun each). */
export function heavyTanks(count: number): ElementState {
  return { ...tanks(count), weightT: 50 };
}

/** A ship unit: 36 km/h (10 m/s), a 25 m mast. */
export function shipUnit(id: string, position: GeoPoint, extra: Partial<UnitSpec> = {}): UnitSpec {
  return {
    id,
    side: "attacker",
    name: id,
    position,
    mobility: "sea",
    maxSpeedKph: 36,
    heightM: 25,
    targetClass: "surface-ship",
    signature: "high",
    sensors: [],
    elements: [],
    ...extra,
  };
}

/** `count` SAM launchers (ammunition not counted, as for every land weapon). */
export function sams(count: number): ElementState {
  return { platform: "launcher", name: "Launcher", targetClass: "light-armor", count, initial: count, weapons: [{ weapon: "sam", count: 1 }] };
}

/** A flight at `base`: 720 km/h (200 m/s), one hour on full tanks. */
export function airUnit(id: string, base: GeoPoint, extra: Partial<UnitSpec> = {}): UnitSpec {
  return {
    id,
    side: "attacker",
    name: id,
    position: base,
    mobility: null,
    maxSpeedKph: 1800,
    targetClass: "fixed-wing",
    signature: "high",
    sensors: [],
    elements: [],
    flight: { base, cruiseKph: 720, enduranceSeconds: 3600 },
    ...extra,
  };
}

/** `count` transport helicopters, each lifting 4 t and setting down (or taking aboard) 240 t an hour: three of them a tonne a tick. */
export function helicopters(count: number): ElementState {
  return { platform: "helo", name: "Transport helicopter", targetClass: "rotary-wing", count, initial: count, weapons: [], liftT: 4, landingTPerHour: 240 };
}

/** `count` infantry squads of 2 t each (one MG each): light enough for a helicopter. */
export function riflemen(count: number): ElementState {
  return { ...squads(count), weightT: 2 };
}

/** A flight of three transport helicopters at `base`: 180 km/h (250 m a tick), 50 m above the ground, two hours on full tanks. */
export function heloUnit(id: string, base: GeoPoint, extra: Partial<UnitSpec> = {}): UnitSpec {
  return airUnit(id, base, {
    maxSpeedKph: 300,
    targetClass: "rotary-wing",
    signature: "medium",
    elements: [helicopters(3)],
    flight: { base, cruiseKph: 180, enduranceSeconds: 7200, altitudeM: 50 },
    ...extra,
  });
}

/** A point `xKm` east and `yKm` north of 0°, 0° (on the equator, so both are true kilometres). */
export function km(xKm: number, yKm = 0): GeoPoint {
  return { lon: (xKm * 1000) / M_PER_DEG, lat: (yKm * 1000) / M_PER_DEG };
}

/** Metres per degree of latitude (and of longitude at the equator) on the engine's sphere. */
const M_PER_DEG = 111_194.93;

export interface GridOptions {
  cellSizeM?: number;
  terrain?: (col: number, row: number) => TerrainClass;
  road?: (col: number, row: number) => boolean;
  elevation?: (col: number, row: number) => number;
}

/** A synthetic grid on the equator, so cells are squares of `cellSizeM` (default 500 m). Row 0 is the north edge. */
export function makeGrid(cols: number, rows: number, { cellSizeM = 500, terrain, road, elevation }: GridOptions = {}): TheaterGrid {
  const d = cellSizeM / M_PER_DEG;
  const cells = (fn: (c: number, r: number) => number) => Array.from({ length: cols * rows }, (_, i) => fn(i % cols, Math.floor(i / cols)));
  return {
    bbox: { west: 0, south: 0, east: cols * d, north: rows * d },
    cols,
    rows,
    cellSizeM,
    terrain: cells((c, r) => terrain?.(c, r) ?? TerrainClass.Open) as TerrainClass[],
    road: cells((c, r) => (road?.(c, r) ? 1 : 0)),
    elevation: cells((c, r) => elevation?.(c, r) ?? 0),
    attribution: [],
  };
}

export function ctxWith(
  grid: TheaterGrid | null,
  detection: DetectionModel = TEST_DETECTION,
  combat: CombatModel = TEST_COMBAT,
  air: AirModel = TEST_AIR,
  supply: SupplyModel = TEST_SUPPLY,
  ai: AiModel = TEST_AI,
  naval: NavalModel = TEST_NAVAL,
): SimContext {
  return { grid, movement: TEST_TABLE, detection, weapons: TEST_WEAPONS, combat, air, naval, supply, ai };
}

export function at(grid: TheaterGrid, col: number, row: number): GeoPoint {
  const c = cellCenter(grid, col, row);
  return { lon: c.lon, lat: c.lat };
}

export function cellOf(grid: TheaterGrid, p: GeoPoint): { col: number; row: number } {
  const i = cellIndexAt(grid, p);
  return { col: i % grid.cols, row: Math.floor(i / grid.cols) };
}

/** Points every ~20 m along a path, for checking which cells it crosses. */
export function samplePath(path: readonly GeoPoint[], stepsPerSegment = 200): GeoPoint[] {
  const out: GeoPoint[] = [];
  for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k]!;
    const b = path[k + 1]!;
    for (let s = 0; s < stepsPerSegment; s++) {
      // Offset by half a step so samples never land exactly on a cell corner.
      const f = (s + 0.5) / stepsPerSegment;
      out.push({ lon: a.lon + (b.lon - a.lon) * f, lat: a.lat + (b.lat - a.lat) * f });
    }
  }
  return out;
}

/** A land unit as it is inside a world: no orders, unsuppressed. */
export function live(spec: UnitSpec): UnitState {
  return {
    ...spec,
    heightM: spec.heightM ?? null,
    readyAt: spec.readyAt ?? null,
    orders: [],
    suppression: 0,
    broken: false,
    firing: [],
    flight: null,
    fuelRangeKm: null,
    fuel: null,
    cargo: null,
    resupplying: null,
    shortages: {},
    embarked: [],
  };
}

export function landUnit(id: string, position: GeoPoint, extra: Partial<UnitSpec> = {}): UnitSpec {
  return { id, side: "attacker", name: id, position, mobility: "tracked", maxSpeedKph: 100, targetClass: "heavy-armor", signature: "high", sensors: [], elements: [], ...extra };
}
