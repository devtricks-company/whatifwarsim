import genericInventories from "@whatifsim/data/countries/sample.json";
import irnInventories from "@whatifsim/data/countries/irn.json";
import usaInventories from "@whatifsim/data/countries/usa.json";
import genericPlatforms from "@whatifsim/data/platforms/generic.json";
import irnPlatforms from "@whatifsim/data/platforms/irn.json";
import usaPlatforms from "@whatifsim/data/platforms/usa.json";
import genericSensors from "@whatifsim/data/sensors/generic.json";
import irnSensors from "@whatifsim/data/sensors/irn.json";
import usaSensors from "@whatifsim/data/sensors/usa.json";
import genericTemplates from "@whatifsim/data/unit-templates/generic.json";
import irnTemplates from "@whatifsim/data/unit-templates/irn.json";
import usaTemplates from "@whatifsim/data/unit-templates/usa.json";
import genericWeapons from "@whatifsim/data/weapons/generic.json";
import irnWeapons from "@whatifsim/data/weapons/irn.json";
import usaWeapons from "@whatifsim/data/weapons/usa.json";

// The equipment files bundled with the app (packages/data), one per collection and country: the generic placeholders
// first, then each country's real equipment. The zod schemas check them where they are read.

export const platformRecords: readonly unknown[] = [...genericPlatforms, ...usaPlatforms, ...irnPlatforms];
export const weaponRecords: readonly unknown[] = [...genericWeapons, ...usaWeapons, ...irnWeapons];
export const sensorRecords: readonly unknown[] = [...genericSensors, ...usaSensors, ...irnSensors];
export const templateRecords: readonly unknown[] = [...genericTemplates, ...usaTemplates, ...irnTemplates];
export const inventoryRecords: readonly unknown[] = [...genericInventories, ...usaInventories, ...irnInventories];
