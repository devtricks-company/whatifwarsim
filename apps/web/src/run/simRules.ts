import {
  AiDoctrine as AiRecord,
  AirModel as AirRecord,
  CombatModel as CombatRecord,
  DetectionModel as DetectionRecord,
  MISSILE_IN_FLIGHT_KINDS,
  NavalModel as NavalRecord,
  Platform,
  Sensor,
  SupplyModel as SupplyRecord,
  UnitTemplate,
  Weapon,
  type SensorKind,
} from "@whatifsim/data";
import aiRecords from "@whatifsim/data/ai/generic.json";
import airRecords from "@whatifsim/data/air/generic.json";
import combatRecords from "@whatifsim/data/combat/generic.json";
import detectionRecords from "@whatifsim/data/detection/generic.json";
import navalRecords from "@whatifsim/data/naval/generic.json";
import platformRecords from "@whatifsim/data/platforms/generic.json";
import sensorRecords from "@whatifsim/data/sensors/generic.json";
import supplyRecords from "@whatifsim/data/supply/generic.json";
import templateRecords from "@whatifsim/data/unit-templates/generic.json";
import weaponRecords from "@whatifsim/data/weapons/generic.json";
import {
  SIGNATURES,
  TARGET_CLASSES,
  TERRAIN_KEYS,
  type AiModel,
  type AirModel,
  type CombatModel,
  type DetectionModel,
  type ElementState,
  type FlightSpec,
  type NavalModel,
  type SensorSpec,
  type Signature,
  type SupplyModel,
  type UnitSpec,
  type WeaponTable,
} from "@whatifsim/sim";
import type { SimRules } from "../workers/protocol";
import { MOVEMENT_TABLE } from "./movementTable";

/** Id of the model records (detection, combat, air, naval, supply, AI) the engine uses. */
export const STANDARD_RECORD = "standard";

/**
 * Turn the data package's sourced detection record into the plain numbers the
 * engine uses. Sources and confidence stay in the data package.
 */
export function detectionModelFromRecords(input: unknown, id = STANDARD_RECORD): DetectionModel {
  const r = DetectionRecord.array().parse(input).find((d) => d.id === id);
  if (!r) throw new Error(`The data has no detection model "${id}".`);
  const byTerrain = (o: Record<(typeof TERRAIN_KEYS)[number], { value: number }>) =>
    Object.fromEntries(TERRAIN_KEYS.map((k) => [k, o[k].value])) as DetectionModel["concealment"];
  return {
    scanSeconds: r.scanSeconds.value,
    memorySeconds: r.memorySeconds.value,
    signatureFactor: Object.fromEntries(SIGNATURES.map((s) => [s, r.signatureFactor[s].value])) as DetectionModel["signatureFactor"],
    concealment: byTerrain(r.concealmentFactor),
    clutterHeightM: byTerrain(r.clutterHeightM),
    observerHeightM: r.observerHeightM.value,
    targetHeightM: r.targetHeightM.value,
  };
}

/** The standard combat record as plain numbers. */
export function combatModelFromRecords(input: unknown, id = STANDARD_RECORD): CombatModel {
  const r = CombatRecord.array().parse(input).find((d) => d.id === id);
  if (!r) throw new Error(`The data has no combat model "${id}".`);
  return {
    intervalSeconds: r.intervalSeconds.value,
    directFireShare: r.directFireShare.value,
    indirectFireShare: r.indirectFireShare.value,
    pkAtMaxRange: r.pkAtMaxRange.value,
    cover: Object.fromEntries(TERRAIN_KEYS.map((k) => [k, r.coverFactor[k].value])) as CombatModel["cover"],
    movingFireFactor: r.movingFireFactor.value,
    suppressionPerShot: r.suppressionPerShot.value,
    suppressionHalfLifeSeconds: r.suppressionHalfLifeSeconds.value,
    suppressedFireFactor: r.suppressedFireFactor.value,
    breakpoint: r.breakpoint.value,
    standoff: r.standoff.value,
  };
}

/** The standard air record as plain numbers. */
export function airModelFromRecords(input: unknown, id = STANDARD_RECORD): AirModel {
  const r = AirRecord.array().parse(input).find((d) => d.id === id);
  if (!r) throw new Error(`The data has no air model "${id}".`);
  return {
    cruiseAltitudeM: r.cruiseAltitudeM.value,
    turnaroundSeconds: r.turnaroundMinutes.value * 60,
    fuelReserve: r.fuelReserve.value,
    airborneFireShare: r.airborneFireShare.value,
    airDefenseShare: r.airDefenseShare.value,
  };
}

/** The standard naval record as plain numbers. */
export function navalModelFromRecords(input: unknown, id = STANDARD_RECORD): NavalModel {
  const r = NavalRecord.array().parse(input).find((d) => d.id === id);
  if (!r) throw new Error(`The data has no naval model "${id}".`);
  return {
    fireShare: r.fireShare.value,
    movingFireFactor: r.movingFireFactor.value,
    minefieldRadiusM: r.minefieldRadiusKm.value * 1000,
    shoreRangeM: r.shoreRangeKm.value * 1000,
  };
}

/** Weapon kinds that fire over hills at targets other units see. */
const INDIRECT_KINDS = new Set(["mortar", "howitzer", "rocket-artillery"]);
/** Weapon kinds fired as salvos of missiles that fly to the target (and can be shot down on the way). */
const IN_FLIGHT_KINDS = new Set<string>(MISSILE_IN_FLIGHT_KINDS);

/** The standard AI doctrine (a basic defence) as plain numbers, in metres. */
export function aiModelFromRecords(input: unknown, id = STANDARD_RECORD): AiModel {
  const r = AiRecord.array().parse(input).find((d) => d.id === id);
  if (!r) throw new Error(`The data has no AI doctrine "${id}".`);
  return {
    thinkSeconds: r.thinkSeconds.value,
    engageRadiusM: r.engageRadiusKm.value * 1000,
    pursuitM: r.pursuitKm.value * 1000,
    minAttackStrength: r.minAttackStrength.value,
    maxAttackSuppression: r.maxAttackSuppression.value,
    resupplyLevel: r.resupplyLevel.value,
    postToleranceM: r.postToleranceKm.value * 1000,
  };
}

/**
 * The standard supply record as the engine's plain numbers, plus the density
 * that turns a platform's litres of fuel into the tonnes resupply hauls.
 */
export function supplyModelFromRecords(input: unknown, id = STANDARD_RECORD): { model: SupplyModel; fuelDensityKgPerL: number } {
  const r = SupplyRecord.array().parse(input).find((d) => d.id === id);
  if (!r) throw new Error(`The data has no supply model "${id}".`);
  return {
    model: {
      intervalSeconds: r.intervalSeconds.value,
      rangeM: r.resupplyRangeKm.value * 1000,
      refillPerHour: 60 / r.fullRefillMinutes.value,
      lowLevel: r.lowLevel.value,
      maxSuppression: r.maxSuppression.value,
    },
    fuelDensityKgPerL: r.fuelDensityKgPerL.value,
  };
}

/** Weapon records as plain numbers, by id. */
export function weaponTableFromRecords(input: unknown): WeaponTable {
  const table: WeaponTable = {};
  for (const w of Weapon.array().parse(input)) {
    const pk: WeaponTable[string]["pk"] = {};
    for (const c of TARGET_CLASSES) {
      const v = w.pk[c]?.value;
      if (v !== undefined) pk[c] = v;
    }
    table[w.id] = {
      name: w.name,
      minRangeM: w.minRangeKm.value * 1000,
      maxRangeM: w.maxRangeKm.value * 1000,
      ratePerMin: w.ratePerMin.value,
      pk,
      indirect: INDIRECT_KINDS.has(w.kind),
      roundKg: w.roundWeightKg?.value ?? 0,
    };
    // The schema makes sure a missile in flight has its speed, flight height and signature, and a mine its danger width.
    if (IN_FLIGHT_KINDS.has(w.kind) && w.speedMps && w.flightHeightM && w.signature) {
      table[w.id]!.missile = { speedMps: w.speedMps.value, heightM: w.flightHeightM.value, signature: w.signature, salvo: w.salvo };
    }
    if (w.kind === "mine" && w.dangerWidthM) table[w.id]!.mine = { dangerWidthM: w.dangerWidthM.value };
  }
  return table;
}

/** Sonar hears through anything; every other sensor needs a clear line of sight (optical or radio). */
const NEEDS_LINE_OF_SIGHT: Record<SensorKind, boolean> = {
  visual: true,
  "eo-ir": true,
  "ground-radar": true,
  "air-search-radar": true,
  "fire-control-radar": true,
  "surface-search-radar": true,
  sonar: false,
  esm: true,
};

/**
 * What a unit made of one platform type takes from the data: how it moves, how it is seen and what it sees with.
 * A ship's `maxSpeedKph` is its cruise speed: the speed it sails at.
 */
export type PlatformProfile = Pick<UnitSpec, "mobility" | "maxSpeedKph" | "targetClass" | "signature" | "sensors"> & {
  name: string;
  weapons: ElementState["weapons"];
  /** Aircraft only (`mobility` is then null): cruise speed, flying time on full tanks and, for helicopters, the height they fly at. */
  flight: Omit<FlightSpec, "base"> | null;
  /** Land vehicles: distance on full tanks, km, and the fuel that takes, tonnes. Null for anything that burns none moving. */
  fuel: { rangeKm: number; tonnes: number } | null;
  /** Supplies it carries for others, tonnes (a supply truck, a depot site); 0 for none. */
  cargoT: number;
  /** Ships: height of its main radar above the waterline, metres; null for anything else. */
  heightM: number | null;
  /** Mine countermeasures vessels: mines it clears per hour; 0 for anything else. */
  sweepPerHour: number;
  /** Land platforms that move: weight, tonnes; null for anything else. */
  weightT: number | null;
  /** Landing ships: tonnes of land units it carries, and tonnes it lands or takes aboard per hour; null for anything else. */
  lift: { capacityT: number; ratePerHour: number } | null;
};

export interface PlatformData {
  platforms: unknown;
  sensors: unknown;
  /** Turns a vehicle's litres of fuel into tonnes. */
  fuelDensityKgPerL: number;
}

/**
 * Build the profiles of every platform a unit can be made of, by platform id:
 * land platforms with a mobility class, fixed installations (land, no mobility
 * class, top speed 0), aircraft (whose flying time is their range at cruise
 * speed) and ships (which sail at their cruise speed).
 */
export function platformProfilesFromRecords(input: PlatformData): Map<string, PlatformProfile> {
  const sensors = new Map(Sensor.array().parse(input.sensors).map((s) => [s.id, s]));
  const profiles = new Map<string, PlatformProfile>();
  for (const p of Platform.array().parse(input.platforms)) {
    const air = p.domain === "air" && p.cruiseSpeedKph && p.rangeKm;
    const ship = p.domain === "sea" && p.cruiseSpeedKph && p.heightM;
    const fixed = p.domain === "land" && !p.mobility;
    if (!p.mobility && !air && !ship && !fixed) continue;
    const vehicle = p.mobility === "tracked" || p.mobility === "wheeled";
    const specs: SensorSpec[] = p.sensors.map((id) => {
      const s = sensors.get(id);
      if (!s) throw new Error(`Platform "${p.id}" lists sensor "${id}", which the data does not have.`);
      return { name: s.name, rangeM: s.rangeKm.value * 1000, detects: [...s.detects], lineOfSight: NEEDS_LINE_OF_SIGHT[s.kind] };
    });
    profiles.set(p.id, {
      name: p.name,
      mobility: ship ? "sea" : (p.mobility ?? null),
      maxSpeedKph: ship ? p.cruiseSpeedKph!.value : p.maxSpeedKph.value,
      targetClass: p.targetClass,
      signature: p.signature,
      sensors: specs,
      weapons: p.weapons.map((w) => (w.load === undefined ? { weapon: w.weaponId, count: w.count } : { weapon: w.weaponId, count: w.count, load: w.load })),
      flight: air
        ? {
            cruiseKph: p.cruiseSpeedKph!.value,
            enduranceSeconds: (p.rangeKm!.value / p.cruiseSpeedKph!.value) * 3600,
            ...(p.flightAltitudeM ? { altitudeM: p.flightAltitudeM.value } : {}),
          }
        : null,
      fuel:
        vehicle && p.rangeKm && p.fuelCapacityL
          ? { rangeKm: p.rangeKm.value, tonnes: (p.fuelCapacityL.value * input.fuelDensityKgPerL) / 1000 }
          : null,
      cargoT: p.cargoCapacityT?.value ?? 0,
      heightM: ship ? p.heightM!.value : null,
      sweepPerHour: p.sweepRatePerHour?.value ?? 0,
      weightT: p.weightT?.value ?? null,
      lift: p.liftCapacityT && p.landingRateTPerHour ? { capacityT: p.liftCapacityT.value, ratePerHour: p.landingRateTPerHour.value } : null,
    });
  }
  return profiles;
}

/** Detection model bundled with the app (packages/data/detection). */
export const DETECTION_MODEL: DetectionModel = detectionModelFromRecords(detectionRecords);

const SUPPLY = supplyModelFromRecords(supplyRecords);

/** Supply model bundled with the app (packages/data/supply). */
export const SUPPLY_MODEL: SupplyModel = SUPPLY.model;

/** Platforms bundled with the app (packages/data/platforms and sensors). */
export const PLATFORM_PROFILES = platformProfilesFromRecords({
  platforms: platformRecords,
  sensors: sensorRecords,
  fuelDensityKgPerL: SUPPLY.fuelDensityKgPerL,
});

export function platformProfile(id: string): PlatformProfile {
  const p = PLATFORM_PROFILES.get(id);
  if (!p) throw new Error(`The data has no platform "${id}".`);
  return p;
}

/** What a unit built from a template takes from the data. A flight also needs a base before it goes into a world. */
export type UnitProfile = Pick<UnitSpec, "mobility" | "maxSpeedKph" | "targetClass" | "signature" | "sensors" | "elements"> & {
  flight: Omit<FlightSpec, "base"> | null;
  /** How far it drives on full tanks, km (its shortest-legged vehicle); null if it burns no fuel moving. */
  fuelRangeKm: number | null;
  /** Ships: its tallest ship's mast height, metres; null for anything else. */
  heightM: number | null;
};

const SIGNATURE_RANK = Object.fromEntries(SIGNATURES.map((s, i) => [s, i])) as Record<Signature, number>;

/**
 * A unit from a template's platforms. Foot soldiers ride in the unit's
 * vehicles if it has any, so it moves like its vehicles, at the pace of the
 * slowest. A flight (all aircraft) flies at its slowest aircraft's cruise
 * speed and stays up as long as the one with the least endurance. Enemy
 * sensors see it as its most visible platforms (highest signature; the larger
 * group on a tie). It has every sensor its platforms carry. It drives as far
 * on full tanks as its shortest-legged vehicle. A fixed installation (a depot)
 * is made only of platforms that never move. A ship unit is made only of
 * ships: it sails at its slowest ship's cruise speed, and looks from (and
 * shows up to) its tallest mast.
 */
export function unitFromTemplate(composition: readonly { platformId: string; count: number }[], profiles = PLATFORM_PROFILES): UnitProfile {
  const parts = composition.map((c) => {
    const p = profiles.get(c.platformId);
    if (!p) throw new Error(`The data has no platform "${c.platformId}".`);
    return { id: c.platformId, count: c.count, p };
  });
  if (parts.length === 0) throw new Error("A unit needs at least one platform.");
  const aircraft = parts.filter((x) => x.p.flight !== null);
  if (aircraft.length > 0 && aircraft.length < parts.length) throw new Error("A unit is either all aircraft or all land platforms.");
  const fixed = parts.filter((x) => x.p.mobility === null && x.p.flight === null);
  if (fixed.length > 0 && fixed.length < parts.length) throw new Error("A fixed installation cannot include platforms that move.");
  const ships = parts.filter((x) => x.p.mobility === "sea");
  if (ships.length > 0 && ships.length < parts.length) throw new Error("A unit is either all ships or has none.");
  const vehicles = parts.filter((x) => x.p.mobility !== "foot");
  const movers = vehicles.length > 0 ? vehicles : parts;
  const slowest = movers.reduce((a, b) => (b.p.maxSpeedKph < a.p.maxSpeedKph ? b : a));
  const visible = parts.reduce((a, b) => {
    const d = SIGNATURE_RANK[b.p.signature] - SIGNATURE_RANK[a.p.signature];
    return d > 0 || (d === 0 && b.count > a.count) ? b : a;
  });
  const sensors: SensorSpec[] = [];
  for (const x of parts) for (const s of x.p.sensors) if (!sensors.some((t) => t.name === s.name)) sensors.push(s);
  const flight =
    aircraft.length > 0
      ? {
          cruiseKph: Math.min(...aircraft.map((x) => x.p.flight!.cruiseKph)),
          enduranceSeconds: Math.min(...aircraft.map((x) => x.p.flight!.enduranceSeconds)),
          // A flight keeps to its lowest aircraft's height; with any at the cruise altitude, all fly there.
          ...(aircraft.every((x) => x.p.flight!.altitudeM !== undefined) ? { altitudeM: Math.min(...aircraft.map((x) => x.p.flight!.altitudeM!)) } : {}),
        }
      : null;
  const tanks = parts.filter((x) => x.p.fuel !== null).map((x) => x.p.fuel!.rangeKm);
  return {
    mobility: slowest.p.mobility,
    maxSpeedKph: slowest.p.maxSpeedKph,
    flight,
    fuelRangeKm: tanks.length > 0 ? Math.min(...tanks) : null,
    heightM: ships.length > 0 ? Math.max(...ships.map((x) => x.p.heightM!)) : null,
    targetClass: visible.p.targetClass,
    signature: visible.p.signature,
    sensors,
    elements: parts.map((x) => {
      const e: ElementState = {
        platform: x.id,
        name: x.p.name,
        targetClass: x.p.targetClass,
        count: x.count,
        initial: x.count,
        weapons: x.p.weapons.map((m) => ({ ...m })),
      };
      if (x.p.fuel) e.fuelT = x.p.fuel.tonnes;
      if (x.p.cargoT > 0) e.cargoT = x.p.cargoT;
      if (x.p.sweepPerHour > 0) e.sweepPerHour = x.p.sweepPerHour;
      if (x.p.weightT !== null) e.weightT = x.p.weightT;
      if (x.p.lift) {
        e.liftT = x.p.lift.capacityT;
        e.landingTPerHour = x.p.lift.ratePerHour;
      }
      return e;
    }),
  };
}

const TEMPLATES = new Map(UnitTemplate.array().parse(templateRecords).map((t) => [t.id, t]));

/** Every unit template bundled with the app, in the data's order. */
export const UNIT_TEMPLATES: readonly UnitTemplate[] = [...TEMPLATES.values()];

/** One of the unit templates bundled with the app (packages/data/unit-templates), or undefined if there is none with this id. */
export function unitTemplate(id: string): UnitTemplate | undefined {
  return TEMPLATES.get(id);
}

/** A unit from one of the templates bundled with the app (packages/data/unit-templates). */
export function templateUnit(id: string): UnitProfile {
  const t = TEMPLATES.get(id);
  if (!t) throw new Error(`The data has no unit template "${id}".`);
  return unitFromTemplate(t.composition);
}

/** Combat model bundled with the app (packages/data/combat). */
export const COMBAT_MODEL: CombatModel = combatModelFromRecords(combatRecords);

/** Weapons bundled with the app (packages/data/weapons). */
export const WEAPONS: WeaponTable = weaponTableFromRecords(weaponRecords);

/** Air model bundled with the app (packages/data/air). */
export const AIR_MODEL: AirModel = airModelFromRecords(airRecords);

/** How ships fight, bundled with the app (packages/data/naval). */
export const NAVAL_MODEL: NavalModel = navalModelFromRecords(navalRecords);

/** How the computer plays a side, bundled with the app (packages/data/ai). */
export const AI_MODEL: AiModel = aiModelFromRecords(aiRecords);

/** Everything the engine needs besides the world and the baked grid. */
export const SIM_RULES: SimRules = {
  movement: MOVEMENT_TABLE,
  detection: DETECTION_MODEL,
  weapons: WEAPONS,
  combat: COMBAT_MODEL,
  air: AIR_MODEL,
  naval: NAVAL_MODEL,
  supply: SUPPLY_MODEL,
  ai: AI_MODEL,
};
