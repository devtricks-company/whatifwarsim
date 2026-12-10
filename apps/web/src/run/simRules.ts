import { DetectionModel as DetectionRecord, Platform, Sensor, type SensorKind } from "@whatifsim/data";
import detectionRecords from "@whatifsim/data/detection/generic.json";
import platformRecords from "@whatifsim/data/platforms/generic.json";
import sensorRecords from "@whatifsim/data/sensors/generic.json";
import { SIGNATURES, TERRAIN_KEYS, type DetectionModel, type SensorSpec, type UnitSpec } from "@whatifsim/sim";
import type { SimRules } from "../workers/protocol";
import { MOVEMENT_TABLE } from "./movementTable";

/** Id of the detection record the engine uses. */
export const STANDARD_DETECTION = "standard";

/**
 * Turn the data package's sourced detection record into the plain numbers the
 * engine uses. Sources and confidence stay in the data package.
 */
export function detectionModelFromRecords(input: unknown, id = STANDARD_DETECTION): DetectionModel {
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

/** What a unit made of one platform type takes from the data: how it moves, how it is seen and what it sees with. */
export type PlatformProfile = Pick<UnitSpec, "mobility" | "maxSpeedKph" | "targetClass" | "signature" | "sensors">;

export interface PlatformData {
  platforms: unknown;
  sensors: unknown;
}

/** Build the profiles of every land platform that has a mobility class, by platform id. */
export function platformProfilesFromRecords(input: PlatformData): Map<string, PlatformProfile> {
  const sensors = new Map(Sensor.array().parse(input.sensors).map((s) => [s.id, s]));
  const profiles = new Map<string, PlatformProfile>();
  for (const p of Platform.array().parse(input.platforms)) {
    if (!p.mobility) continue;
    const specs: SensorSpec[] = p.sensors.map((id) => {
      const s = sensors.get(id);
      if (!s) throw new Error(`Platform "${p.id}" lists sensor "${id}", which the data does not have.`);
      return { name: s.name, rangeM: s.rangeKm.value * 1000, detects: [...s.detects], lineOfSight: NEEDS_LINE_OF_SIGHT[s.kind] };
    });
    profiles.set(p.id, { mobility: p.mobility, maxSpeedKph: p.maxSpeedKph.value, targetClass: p.targetClass, signature: p.signature, sensors: specs });
  }
  return profiles;
}

/** Detection model bundled with the app (packages/data/detection). */
export const DETECTION_MODEL: DetectionModel = detectionModelFromRecords(detectionRecords);

/** Land platforms bundled with the app (packages/data/platforms and sensors). */
export const PLATFORM_PROFILES = platformProfilesFromRecords({ platforms: platformRecords, sensors: sensorRecords });

export function platformProfile(id: string): PlatformProfile {
  const p = PLATFORM_PROFILES.get(id);
  if (!p) throw new Error(`The data has no land platform "${id}".`);
  return p;
}

/** Everything the engine needs besides the world and the baked grid. */
export const SIM_RULES: SimRules = { movement: MOVEMENT_TABLE, detection: DETECTION_MODEL };
