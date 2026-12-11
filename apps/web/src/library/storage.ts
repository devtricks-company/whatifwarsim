import type { TheaterGrid } from "@whatifsim/geo";
import type { SavedScenario } from "./file";

/** A scenario in the library, without its baked grid (kept apart: it is large, and the list does not need it). */
export interface LibraryEntry extends Omit<SavedScenario, "grid"> {
  /** Unique in the library. */
  id: string;
  /** True if a baked grid is stored with it. */
  hasGrid: boolean;
}

/** Where the library keeps its scenarios. Every method fails (rejects) with a message fit to show. */
export interface LibraryStorage {
  /** Every entry, newest first. */
  list(): Promise<LibraryEntry[]>;
  /** An entry and its grid, read back as they were stored (not checked); null if there is none with this id. */
  get(id: string): Promise<{ entry: LibraryEntry; grid: TheaterGrid | null } | null>;
  /** Add an entry, or replace the one with its id; `grid` null removes any grid stored with it. */
  put(entry: LibraryEntry, grid: TheaterGrid | null): Promise<void>;
  remove(id: string): Promise<void>;
}

const DB_NAME = "whatifsim";
const DB_VERSION = 1;
const SCENARIOS = "scenarios";
const GRIDS = "grids";

/** The library in this browser's IndexedDB: scenarios stay on this computer, in this browser, until removed. */
export function indexedDbStorage(): LibraryStorage {
  let db: Promise<IDBDatabase> | null = null;
  // Opened once; a failed open is tried again next time.
  const open = (): Promise<IDBDatabase> =>
    (db ??= openDatabase().catch((e: unknown) => {
      db = null;
      throw e;
    }));
  return {
    async list() {
      const entries = await request<LibraryEntry[]>(await open(), [SCENARIOS], "readonly", (t) => t.objectStore(SCENARIOS).getAll());
      return newestFirst(entries);
    },
    async get(id) {
      const d = await open();
      const [entry, grid] = await Promise.all([
        request<LibraryEntry | undefined>(d, [SCENARIOS], "readonly", (t) => t.objectStore(SCENARIOS).get(id)),
        request<TheaterGrid | undefined>(d, [GRIDS], "readonly", (t) => t.objectStore(GRIDS).get(id)),
      ]);
      return entry ? { entry, grid: entry.hasGrid ? (grid ?? null) : null } : null;
    },
    async put(entry, grid) {
      await write(await open(), (t) => {
        t.objectStore(SCENARIOS).put({ ...entry, hasGrid: grid !== null });
        if (grid) t.objectStore(GRIDS).put(grid, entry.id);
        else t.objectStore(GRIDS).delete(entry.id);
      });
    },
    async remove(id) {
      await write(await open(), (t) => {
        t.objectStore(SCENARIOS).delete(id);
        t.objectStore(GRIDS).delete(id);
      });
    },
  };
}

/** A library kept in memory only (tests, or a browser without IndexedDB): stored values are copies, as with IndexedDB. */
export function memoryStorage(): LibraryStorage {
  const entries = new Map<string, LibraryEntry>();
  const grids = new Map<string, TheaterGrid>();
  return {
    list: async () => newestFirst([...entries.values()].map((e) => structuredClone(e))),
    get: async (id) => {
      const entry = entries.get(id);
      if (!entry) return null;
      const grid = grids.get(id);
      return { entry: structuredClone(entry), grid: grid ? structuredClone(grid) : null };
    },
    put: async (entry, grid) => {
      entries.set(entry.id, structuredClone({ ...entry, hasGrid: grid !== null }));
      if (grid) grids.set(entry.id, structuredClone(grid));
      else grids.delete(entry.id);
    },
    remove: async (id) => {
      entries.delete(id);
      grids.delete(id);
    },
  };
}

function newestFirst(entries: LibraryEntry[]): LibraryEntry[] {
  return entries.sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : a.name.localeCompare(b.name)));
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("This browser cannot store scenarios. Export them to files instead."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(SCENARIOS)) d.createObjectStore(SCENARIOS, { keyPath: "id" });
      if (!d.objectStoreNames.contains(GRIDS)) d.createObjectStore(GRIDS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(storageError(req.error, "open the scenario library"));
    req.onblocked = () => reject(new Error("The scenario library is open in an older tab of WhatIfSim: close that tab and try again."));
  });
}

function request<T>(db: IDBDatabase, stores: string[], mode: IDBTransactionMode, make: (t: IDBTransaction) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const req = make(t);
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(storageError(req.error, "read the scenario library"));
  });
}

/** Run writes in one transaction: all of them are stored, or none. */
function write(db: IDBDatabase, writes: (t: IDBTransaction) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = db.transaction([SCENARIOS, GRIDS], "readwrite");
    t.oncomplete = () => resolve();
    t.onerror = () => reject(storageError(t.error, "save to the scenario library"));
    t.onabort = () => reject(storageError(t.error, "save to the scenario library"));
    writes(t);
  });
}

function storageError(error: DOMException | null, doing: string): Error {
  if (error?.name === "QuotaExceededError") return new Error("The browser has no room left for more scenarios: delete some, or export them to files.");
  return new Error(`Could not ${doing}${error?.message ? `: ${error.message}` : "."}`);
}
