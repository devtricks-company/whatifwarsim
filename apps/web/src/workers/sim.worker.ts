/**
 * Live-play simulation worker. Owns the WorldState, advances it in fixed ticks
 * paced by the wall clock and the chosen speed, and posts snapshots to the UI.
 */
import {
  applyCommand,
  cargoCapacityT,
  craftLiftT,
  embarkedWeightT,
  fullRounds,
  isShip,
  landingRateTPerHour,
  liftCapacityT,
  strength,
  sweepRatePerHour,
  SYSTEMS,
  step,
  ticksDue,
  unitWeightT,
  type GeoPoint,
  type SimContext,
  type UnitState,
  type WorldState,
} from "@whatifsim/sim";
import { startRecording, type Recorder } from "../report/record";
import { MAX_SPEED, type MissileView, type SimToUi, type UiToSim, type UnitView } from "./protocol";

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
/** Records the run for its after-action report, tick by tick. */
let recorder: Recorder | null = null;
/** Static inputs for the run: baked terrain, march rates, detection. */
let ctx: SimContext | null = null;
let prevPositions = new Map<string, GeoPoint>();
/** The same for missile salvos, by salvo id. */
let prevMissilePositions = new Map<string, GeoPoint>();
/** Route of every order as last sent to the UI, by order id; a route is re-sent only when its array changes. */
let sentPaths = new Map<string, GeoPoint[]>();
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
        recorder = startRecording(world);
        ctx = { grid: msg.theater, ...msg.rules };
        speed = clampSpeed(msg.speed);
        carrySeconds = 0;
        eventCursor = 0;
        sentPaths = new Map();
        rememberPositions();
        post();
        break;
      case "command":
        // Messages are handled between frames, so the command lands before the next tick.
        if (world && ctx) {
          applyCommand(world, ctx, msg.command);
          recorder?.observe(world);
          post();
        }
        break;
      case "report":
        if (world && recorder) {
          recorder.observe(world);
          scope.postMessage({ type: "report", runId, record: recorder.record });
        }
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
    if (!running) {
      // The run was decided during these ticks: it pauses there, on the exact tick.
      carrySeconds = 0;
      post();
      return;
    }
    if (now - lastSnapshotMs >= SNAPSHOT_MS) post();
    schedule();
  });
}

/**
 * Run `ticks` ticks. A run that is playing pauses on the tick it is decided
 * on (the outcome is set): the player sees it happen, and can play on.
 */
function advance(ticks: number): void {
  if (!world || !ctx) return;
  for (let i = 0; i < ticks; i++) {
    const undecided = world.victory !== null && world.victory.outcome === null;
    if (i === ticks - 1) rememberPositions();
    step(world, SYSTEMS, ctx);
    recorder?.observe(world);
    if (running && undecided && world.victory?.outcome) {
      stop();
      rememberPositions();
      return;
    }
  }
}

function rememberPositions(): void {
  prevPositions = new Map(world?.units.map((u) => [u.id, { lon: u.position.lon, lat: u.position.lat }]));
  prevMissilePositions = new Map(world?.missiles.map((m) => [m.id, { lon: m.position.lon, lat: m.position.lat }]));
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
  const units: UnitView[] = world.units.map(unitView);
  const missiles: MissileView[] = world.missiles.map((m) => ({
    id: m.id,
    side: m.side,
    weapon: m.weapon,
    shooter: m.shooter,
    target: m.target,
    count: m.count,
    spotted: m.spotted,
    position: { lon: m.position.lon, lat: m.position.lat },
    prevPosition: prevMissilePositions.get(m.id) ?? { lon: m.position.lon, lat: m.position.lat },
  }));
  // postMessage copies the arrays, so sending them as they are is safe.
  const paths: Record<string, GeoPoint[]> = {};
  const current = new Map<string, GeoPoint[]>();
  for (const u of world.units) {
    for (const o of u.orders) {
      current.set(o.id, o.path);
      if (sentPaths.get(o.id) !== o.path) paths[o.id] = o.path;
    }
  }
  sentPaths = current;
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
      missiles,
      minefields: world.minefields.map(({ swept: _swept, ...f }) => ({ ...f, position: { lon: f.position.lon, lat: f.position.lat } })),
      objectives: world.objectives.map((o) => ({ ...o, position: { lon: o.position.lon, lat: o.position.lat } })),
      phases: world.phases.map((p) => ({
        id: p.id,
        side: p.side,
        name: p.name,
        startedAt: p.startedAt,
        endedAt: p.endedAt,
        startsAt: p.start.kind === "at" ? p.start.at : p.armedAt === null ? null : p.armedAt + p.start.delay,
      })),
      victory: world.victory && { rules: { ...world.victory.rules }, holdingSince: world.victory.holdingSince, outcome: world.victory.outcome && { ...world.victory.outcome } },
      reinforcements: world.reinforcements.map((r) => ({
        id: r.unit.id,
        side: r.unit.side,
        name: r.unit.name,
        arrivesAt: r.arrivesAt,
        flight: r.unit.flight !== null,
        aboard: r.unit.embarked.length,
      })),
      newEvents,
      paths,
      contacts: world.contacts,
      ai: { attacker: world.ai.attacker?.doctrine.name ?? null, defender: world.ai.defender?.doctrine.name ?? null },
    },
  });
}

function unitView(u: UnitState): UnitView {
  const lift = liftCapacityT(u);
  return {
    id: u.id,
    side: u.side,
    name: u.name,
    mobility: u.mobility,
    maxSpeedKph: u.maxSpeedKph,
    heightM: u.heightM,
    flight: u.flight ? { ...u.flight, base: { lon: u.flight.base.lon, lat: u.flight.base.lat } } : null,
    stores: storesOf(u),
    fuel: u.fuel,
    fuelRangeKm: u.fuelRangeKm,
    cargo: u.cargo === null ? null : { tonnes: u.cargo, capacity: cargoCapacityT(u) },
    resupplying: u.resupplying,
    targetClass: u.targetClass,
    signature: u.signature,
    sweepPerHour: sweepRatePerHour(u),
    weightT: u.mobility !== null && !isShip(u) ? unitWeightT(u) : null,
    lift:
      lift > 0 || u.embarked.length > 0 ? { capacityT: lift, usedT: embarkedWeightT(u), ratePerHour: landingRateTPerHour(u), craftT: craftLiftT(u) } : null,
    embarked: u.embarked.map(unitView),
    readyAt: u.readyAt,
    sensors: u.sensors.map((s) => ({ name: s.name, rangeM: s.rangeM })),
    elements: u.elements.map((e) => ({ platform: e.platform, name: e.name, count: e.count, initial: e.initial })),
    strength: strength(u),
    suppression: u.suppression,
    broken: u.broken,
    firing: u.firing.map((f) => ({ target: f.target, indirect: f.indirect })),
    position: { lon: u.position.lon, lat: u.position.lat },
    prevPosition: prevPositions.get(u.id) ?? { lon: u.position.lon, lat: u.position.lat },
    orders: u.orders.map((o) => ({
      id: o.id,
      kind: o.kind,
      target: o.kind === "attack" ? o.target : null,
      engaged: o.kind === "attack" && o.engaged,
      onStation: o.kind === "patrol" && o.onStation,
      laying: o.kind === "layMines" && o.next > 0 && o.next >= o.path.length,
      landing: o.kind === "land" && o.next > 0 && o.next >= o.path.length,
      ship: o.kind === "embark" ? o.ship : null,
      troops: o.kind === "pickup" ? o.troops : null,
      boarding: (o.kind === "embark" || o.kind === "pickup") && o.carry > 0,
      to: { lon: o.to.lon, lat: o.to.lat },
      blocked: o.blocked,
      next: o.next,
    })),
  };
}

/** Rounds left and full loads per weapon with a load, over all the unit's platforms. */
function storesOf(u: WorldState["units"][number]): UnitView["stores"] {
  const byWeapon = new Map<string, UnitView["stores"][number]>();
  for (const e of u.elements) {
    for (const m of e.weapons) {
      if (m.load === undefined) continue;
      const s = byWeapon.get(m.weapon) ?? { weapon: m.weapon, name: ctx?.weapons[m.weapon]?.name ?? m.weapon, rounds: 0, full: 0 };
      s.rounds += m.rounds ?? 0;
      s.full += fullRounds(e, m);
      byWeapon.set(m.weapon, s);
    }
  }
  return [...byWeapon.values()];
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
