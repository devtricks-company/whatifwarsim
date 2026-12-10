/**
 * Live-play simulation worker. Owns the WorldState, advances it in fixed ticks
 * paced by the wall clock and the chosen speed, and posts snapshots to the UI.
 */
import type { TheaterGrid } from "@whatifsim/geo";
import { SYSTEMS, step, ticksDue, type GeoPoint, type WorldState } from "@whatifsim/sim";
import { MAX_SPEED, type SimToUi, type UiToSim, type UnitView } from "./protocol";

/** Wall-clock milliseconds between simulation frames. */
const FRAME_MS = 16;
/** Minimum wall-clock milliseconds between snapshots while running (~20 per second). */
const SNAPSHOT_MS = 50;
/** Longer gaps (throttled background tab, debugger pause) count as this much; the run slows instead of jumping. */
const MAX_FRAME_MS = 250;
/** Hard cap on ticks per frame, protecting the CPU at very high speeds. */
const MAX_TICKS_PER_FRAME = 2000;

const scope = self as unknown as {
  postMessage(message: SimToUi): void;
  onmessage: ((event: MessageEvent<UiToSim>) => void) | null;
};

let runId = 0;
let world: WorldState | null = null;
/** Baked terrain for the run. Held for milestone 2 systems (terrain-aware movement, line of sight). */
let theater: TheaterGrid | null = null;
let prevPositions = new Map<string, GeoPoint>();
let running = false;
let speed = 60;
let carrySeconds = 0;
let lastFrameMs = 0;
let lastSnapshotMs = 0;
let eventCursor = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

scope.onmessage = (event) => {
  const msg = event.data;
  guarded(() => {
    switch (msg.type) {
      case "init":
        stop();
        runId = msg.runId;
        world = msg.world;
        theater = msg.theater;
        speed = clampSpeed(msg.speed);
        carrySeconds = 0;
        eventCursor = 0;
        rememberPositions();
        post();
        break;
      case "play":
        if (world && !running) {
          running = true;
          lastFrameMs = performance.now();
          schedule();
          post();
        }
        break;
      case "pause":
        stop();
        post();
        break;
      case "setSpeed":
        speed = clampSpeed(msg.speed);
        post();
        break;
      case "stepOnce":
        if (world) {
          stop();
          advance(1);
          // Show the new tick exactly: no interpolation back toward the old one.
          rememberPositions();
          post();
        }
        break;
    }
  });
};

function frame(): void {
  timer = undefined;
  if (!running || !world) return;
  guarded(() => {
    const now = performance.now();
    const elapsedMs = Math.min(now - lastFrameMs, MAX_FRAME_MS);
    lastFrameMs = now;
    const budget = ticksDue({ carrySeconds, elapsedMs, speed, tickSeconds: world!.tickSeconds, maxTicks: MAX_TICKS_PER_FRAME });
    carrySeconds = budget.carrySeconds;
    advance(budget.ticks);
    if (now - lastSnapshotMs >= SNAPSHOT_MS) post();
    schedule();
  });
}

function advance(ticks: number): void {
  if (!world) return;
  for (let i = 0; i < ticks; i++) {
    if (i === ticks - 1) rememberPositions();
    step(world, SYSTEMS);
  }
}

function rememberPositions(): void {
  prevPositions = new Map(world?.units.map((u) => [u.id, { lon: u.position.lon, lat: u.position.lat }]));
}

function schedule(): void {
  if (running && timer === undefined) timer = setTimeout(frame, FRAME_MS);
}

function stop(): void {
  running = false;
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

function post(): void {
  if (!world) return;
  lastSnapshotMs = performance.now();
  const newEvents = world.events.slice(eventCursor);
  eventCursor = world.events.length;
  const units: UnitView[] = world.units.map((u) => ({
    id: u.id,
    side: u.side,
    name: u.name,
    position: { lon: u.position.lon, lat: u.position.lat },
    prevPosition: prevPositions.get(u.id) ?? { lon: u.position.lon, lat: u.position.lat },
    ...(u.destination ? { destination: { lon: u.destination.lon, lat: u.destination.lat } } : {}),
    moving: Boolean(u.destination) && (u.speedKph ?? 0) > 0,
  }));
  scope.postMessage({
    type: "snapshot",
    snapshot: {
      runId,
      tick: world.tick,
      time: world.time,
      tickSeconds: world.tickSeconds,
      alpha: Math.min(1, carrySeconds / world.tickSeconds),
      running,
      speed,
      units,
      newEvents,
    },
  });
}

function clampSpeed(value: number): number {
  return Number.isFinite(value) ? Math.min(MAX_SPEED, Math.max(0, value)) : 1;
}

function guarded(fn: () => void): void {
  try {
    fn();
  } catch (err) {
    stop();
    scope.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
}
