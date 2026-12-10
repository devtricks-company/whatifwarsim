import { MobilityProfile } from "@whatifsim/data";
import records from "@whatifsim/data/mobility/generic.json";
import { MOBILITY_CLASSES, TERRAIN_KEYS, type MovementTable } from "@whatifsim/sim";

/**
 * Turn the data package's sourced march-rate records into the plain table the
 * engine uses. Checks the records against their schema and that every
 * mobility class has rates. Sources and confidence stay in the data package
 * (for the assumptions panel); the engine only needs the numbers.
 */
export function movementTableFromRecords(input: unknown): MovementTable {
  const table: Partial<MovementTable> = {};
  for (const r of MobilityProfile.array().parse(input)) {
    const terrainKph = Object.fromEntries(TERRAIN_KEYS.map((k) => [k, r.terrainKph[k].value])) as MovementTable[typeof r.id]["terrainKph"];
    table[r.id] = { roadKph: r.roadKph.value, terrainKph, maxSlope: r.maxSlopePct.value / 100 };
  }
  for (const c of MOBILITY_CLASSES) {
    if (!table[c]) throw new Error(`The data has no march rates for ${c} units.`);
  }
  return table as MovementTable;
}

/** March rates bundled with the app (packages/data/mobility). */
export const MOVEMENT_TABLE: MovementTable = movementTableFromRecords(records);
