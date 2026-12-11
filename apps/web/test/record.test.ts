import { applyCommand, SIDES, step, SYSTEMS, type SimContext, type WorldState } from "@whatifsim/sim";
import { describe, expect, it } from "vitest";
import { KEY_EVENTS, lossShare, startRecording, total, type RunRecord } from "../src/report/record";
import { SIM_RULES } from "../src/run/simRules";
import { buildWorld, demoScenario } from "../src/scenario";

const ctx: SimContext = { grid: null, ...SIM_RULES };
/** Long enough for the demo to be decided without a baked theater. */
const MAX_SECONDS = 8 * 3600;

/** Play the demo (the player's opening orders and phases for the attacker, the computer for the defender) until it is decided, recording it. */
function recordDemo(): { world: WorldState; record: RunRecord } {
  const world = buildWorld(demoScenario(null), ctx);
  const recorder = startRecording(world);
  while (!world.victory?.outcome && world.time < MAX_SECONDS) {
    step(world, SYSTEMS, ctx);
    recorder.observe(world);
  }
  return { world, record: recorder.record };
}

const demo = recordDemo();

describe("run record", () => {
  it("knows every unit and the platforms each side brought, aboard included", () => {
    const { record } = demo;
    const start = buildWorld(demoScenario(null), ctx);
    expect(Object.keys(record.units)).toContain("a-air-assault");
    expect(record.units["a-helos"]).toEqual({ side: "attacker", name: "Attacker assault helicopters", flight: true });
    for (const side of SIDES) {
      let platforms = 0;
      const count = (u: WorldState["units"][number]): void => {
        if (u.side === side) for (const e of u.elements) platforms += e.initial;
        u.embarked.forEach(count);
      };
      start.units.forEach(count);
      expect(total(record.brought[side])).toBe(platforms);
    }
    expect(record.platforms["generic-mbt"]).toMatchObject({ domain: "land" });
    expect(Object.values(record.platforms).some((p) => p.domain === "air")).toBe(true);
  });

  it("is decided, and keeps the outcome and the rules", () => {
    const { record, world } = demo;
    expect(record.outcome).toEqual(world.victory!.outcome);
    expect(record.victory).toEqual(world.victory!.rules);
    expect(record.time).toBe(world.time);
  });

  it("counts every platform lost, by side and type, and over time", () => {
    const { record, world } = demo;
    const fromEvents = { attacker: 0, defender: 0 };
    for (const e of world.events) {
      if (e.type !== "losses") continue;
      const side = record.units[String(e.payload!.unit)]!.side;
      for (const n of Object.values(e.payload!.lost as Record<string, number>)) fromEvents[side] += n;
    }
    expect(fromEvents.attacker + fromEvents.defender).toBeGreaterThan(0);
    for (const side of SIDES) {
      expect(total(record.lost[side])).toBe(fromEvents[side]);
      expect(record.lossSeries.at(-1)!.lost[side]).toBe(fromEvents[side]);
    }
    // One point per moment losses changed, in time order, never going down.
    expect(record.lossSeries[0]).toEqual({ time: 0, lost: { attacker: 0, defender: 0 } });
    for (let i = 1; i < record.lossSeries.length; i++) {
      const [a, b] = [record.lossSeries[i - 1]!, record.lossSeries[i]!];
      expect(b.time).toBeGreaterThan(a.time);
      for (const side of SIDES) expect(b.lost[side]).toBeGreaterThanOrEqual(a.lost[side]);
    }
    const share = lossShare(record);
    for (const side of SIDES) expect(share[side]).toBeCloseTo(fromEvents[side] / total(record.brought[side]));
  });

  it("follows who holds each objective: a new span each time it changes hands or is contested", () => {
    const { record, world } = demo;
    for (const o of record.objectives) {
      expect(o.spans[0]).toEqual({ from: 0, holder: "defender", contested: false });
      for (let i = 1; i < o.spans.length; i++) {
        const [a, b] = [o.spans[i - 1]!, o.spans[i]!];
        expect(b.from).toBeGreaterThan(a.from);
        expect(b.holder !== a.holder || b.contested !== a.contested).toBe(true);
      }
      // Each objectiveTaken event starts a span held by the side that took it, at the event's time.
      for (const e of world.events.filter((x) => x.type === "objectiveTaken" && x.payload!.objective === o.id)) {
        expect(o.spans).toContainEqual(expect.objectContaining({ from: e.time, holder: e.payload!.side }));
      }
      const last = o.spans.at(-1)!;
      const now = world.objectives.find((x) => x.id === o.id)!;
      expect({ holder: last.holder, contested: last.contested }).toEqual({ holder: now.holder, contested: now.contested });
    }
    // The attacker won by holding them: it holds every one it needed at the end.
    if (record.outcome?.winner === "attacker") expect(record.objectives.filter((o) => o.spans.at(-1)!.holder === "attacker").length).toBeGreaterThanOrEqual(record.victory!.needed);
  });

  it("keeps the key events only, oldest first, ending with the outcome", () => {
    const { record } = demo;
    expect(record.events.length).toBeGreaterThan(0);
    for (const e of record.events) expect(KEY_EVENTS.has(e.type) || e.type === "command").toBe(true);
    // The defender is handed to the computer before H-hour's first tick.
    expect(record.events[0]).toMatchObject({ type: "command", time: 0 });
    expect(record.events.some((e) => e.type === "phaseStarted")).toBe(true);
    expect(record.events.filter((e) => e.type === "outcome")).toHaveLength(1);
    for (let i = 1; i < record.events.length; i++) expect(record.events[i]!.time).toBeGreaterThanOrEqual(record.events[i - 1]!.time);
  });

  it("is the same for the same run, and survives JSON", () => {
    expect(recordDemo().record).toEqual(demo.record);
    expect(JSON.parse(JSON.stringify(demo.record))).toEqual(demo.record);
  });

  it("takes in a side handed over while paused, and counts the platforms of units arriving later", () => {
    const scenario = demoScenario(null);
    const late = scenario.units.find((u) => u.id === "d-armour")!;
    scenario.units = scenario.units.map((u) => (u === late ? { ...u, available: { kind: "arrives" as const, at: 600 } } : u));
    const world = buildWorld(scenario, ctx);
    const recorder = startRecording(world);
    const before = total(recorder.record.brought.defender);
    applyCommand(world, ctx, { kind: "setAi", side: "attacker", enabled: true });
    recorder.observe(world);
    expect(recorder.record.events.at(-1)).toMatchObject({ type: "command", payload: { command: { kind: "setAi", side: "attacker" } } });
    while (world.time <= 600) {
      step(world, SYSTEMS, ctx);
      recorder.observe(world);
    }
    expect(recorder.record.events.some((e) => e.type === "arrived" && e.payload!.unit === "d-armour")).toBe(true);
    expect(total(recorder.record.brought.defender)).toBeGreaterThan(before);
  });
});
