import { validateDatabase } from "../src/validate";
import { loadRawDatabase } from "../src/node/load";

const { db, issues } = validateDatabase(loadRawDatabase());

const counts = Object.entries(db)
  .map(([name, list]) => `${list.length} ${name}`)
  .join(", ");

if (issues.length > 0) {
  console.error(`Data validation failed with ${issues.length} issue(s):\n`);
  for (const i of issues) console.error(`  ${i.file}${i.record ? ` [${i.record}]` : ""}: ${i.message}`);
  process.exit(1);
}

console.log(`Data OK: ${counts}.`);
