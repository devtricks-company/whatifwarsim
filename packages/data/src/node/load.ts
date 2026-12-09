import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { COLLECTION_DIRS, type CollectionName, type RawDatabase, type RawFile } from "../validate";

/** Root of the data package (the folder holding platforms/, weapons/, …). */
export const DATA_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Read every collection's *.json files from disk. Node only. */
export function loadRawDatabase(root: string = DATA_ROOT): RawDatabase {
  const raw = {} as RawDatabase;
  for (const name of Object.keys(COLLECTION_DIRS) as CollectionName[]) {
    raw[name] = readCollection(join(root, COLLECTION_DIRS[name]), COLLECTION_DIRS[name]);
  }
  return raw;
}

function readCollection(dir: string, label: string): RawFile[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return [];
  }
  return names.map((name) => {
    const file = `${label}/${name}`;
    try {
      return { file, data: JSON.parse(readFileSync(join(dir, name), "utf8")) as unknown };
    } catch (err) {
      return { file, data: { parseError: String(err) } };
    }
  });
}
