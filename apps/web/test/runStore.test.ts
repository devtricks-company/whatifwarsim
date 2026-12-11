import { describe, expect, it } from "vitest";
import { describeEvent } from "../src/run/describeEvent";
import { remainingLonLats } from "../src/run/routes";
import { mergePaths, rememberUnits, tallyLosses } from "../src/state/runStore";

const p = (lon: number) => ({ lon, lat: 0 });
const unit = (orders: { id: string; next?: number }[]) => ({
  orders: orders.map((o) => ({ id: o.id, kind: "move" as const, target: null, engaged: false, onStation: false, laying: false, landing: false, ship: null, troops: null, boarding: false, to: p(9), blocked: false, next: o.next ?? 0 })),
});

describe("route bookkeeping in the UI", () => {
  it("keeps routes it already has, adds new ones and drops finished ones", () => {
    const a = [p(0), p(1)];
    const b = [p(1), p(2)];
    const first = mergePaths({}, { units: [unit([{ id: "o1" }, { id: "o2" }])], paths: { o1: a, o2: b } });
    expect(first).toEqual({ o1: a, o2: b });
    // Nothing new: the same object comes back, so nothing redraws.
    expect(mergePaths(first, { units: [unit([{ id: "o1" }, { id: "o2" }])], paths: {} })).toBe(first);
    // o1 finished.
    expect(mergePaths(first, { units: [unit([{ id: "o2" }])], paths: {} })).toEqual({ o2: b });
  });

  it("draws the rest of the current route, then the queued ones without repeating their start", () => {
    const paths = { o1: [p(0), p(1), p(2), p(3)], o2: [p(3), p(4)] };
    expect(remainingLonLats(unit([{ id: "o1" }, { id: "o2" }]), paths)).toEqual([p(1), p(2), p(3), p(4)]);
    expect(remainingLonLats(unit([{ id: "o1", next: 3 }, { id: "o2" }]), paths)).toEqual([p(3), p(4)]);
  });
});

describe("what the UI remembers about a run", () => {
  const u = (id: string, side: "attacker" | "defender") => ({ id, side, name: id.toUpperCase(), targetClass: "heavy-armor" as const });

  it("remembers every unit it has seen, so destroyed ones keep their names", () => {
    const first = rememberUnits({}, [u("a", "attacker"), u("d", "defender")]);
    expect(first.d).toEqual({ side: "defender", name: "D", targetClass: "heavy-armor", flight: false });
    const flight = rememberUnits(first, [{ ...u("f", "attacker"), flight: { status: "ready" } as never }]);
    expect(flight.f).toMatchObject({ flight: true });
    // d destroyed: it is no longer in the snapshot but stays known; nothing new means the same object.
    expect(rememberUnits(first, [u("a", "attacker")])).toBe(first);
  });

  it("adds up each side's losses from every event", () => {
    const known = rememberUnits({}, [u("a", "attacker"), u("d", "defender")]);
    const ev = (unit: string, lost: Record<string, number>) => ({ tick: 0, time: 0, type: "losses", payload: { unit, lost, by: [] } });
    const once = tallyLosses({ attacker: {}, defender: {} }, [ev("d", { tank: 2 }), ev("a", { ifv: 1 })], known);
    const twice = tallyLosses(once, [ev("d", { tank: 1, squad: 3 })], known);
    expect(twice).toEqual({ attacker: { ifv: 1 }, defender: { tank: 3, squad: 3 } });
    expect(tallyLosses(twice, [], known)).toBe(twice);
  });
});

describe("event log wording", () => {
  const name = (id: unknown) => `Unit ${String(id)}`;
  const ev = (type: string, payload: Record<string, unknown>) => ({ tick: 0, time: 0, type, payload });

  it("describes orders and arrivals", () => {
    expect(describeEvent(ev("command", { command: { kind: "setOrders", unit: "a", orders: [] } }), name)).toBe("Unit a ordered to hold");
    expect(describeEvent(ev("command", { command: { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: p(1) }] } }), name)).toBe(
      "Unit a given new orders",
    );
    expect(describeEvent(ev("command", { command: { kind: "addOrders", unit: "a", orders: [] } }), name)).toBe("Unit a: stop added");
    expect(describeEvent(ev("orderCompleted", { unit: "a", remaining: 1 }), name)).toBe("Unit a reached a stop");
    expect(describeEvent(ev("orderCompleted", { unit: "a", remaining: 0 }), name)).toBe("Unit a reached its destination");
    expect(describeEvent(ev("orderCompleted", { unit: "a", remaining: 0, blocked: true }), name)).toBe("Unit a stopped at the closest point it can reach");
  });

  it("describes fighting", () => {
    expect(describeEvent(ev("fireOpened", { unit: "a", target: "d", indirect: false }), name)).toBe("Unit a opened fire on Unit d");
    expect(describeEvent(ev("fireOpened", { unit: "g", target: "d", indirect: true }), name)).toBe("Unit g fired on Unit d");
    // In a side's log, enemy fire does not name its shooter.
    const ownOnly = (id: unknown) => id !== "a" && id !== "g";
    expect(describeEvent(ev("fireOpened", { unit: "a", target: "d", indirect: false }), name, { shooterKnown: ownOnly })).toBe("Unit d came under fire");
    expect(describeEvent(ev("fireOpened", { unit: "g", target: "d", indirect: true }), name, { shooterKnown: ownOnly })).toBe("Unit d came under artillery fire");
    expect(describeEvent(ev("fireOpened", { unit: "d", target: "a", indirect: false }), name, { shooterKnown: ownOnly })).toBe("Unit d opened fire on Unit a");
    expect(describeEvent(ev("losses", { unit: "d", lost: { tank: 2, ifv: 1 }, by: ["a"] }), name, { platformName: (id) => id.toUpperCase() })).toBe("Unit d lost 2 × TANK, 1 × IFV");
    expect(describeEvent(ev("unitBroken", { unit: "d" }), name)).toBe("Unit d is no longer combat effective");
    expect(describeEvent(ev("unitDestroyed", { unit: "d" }), name)).toBe("Unit d destroyed");
    const about = { missile: "m1", unit: "a", target: "d" };
    const weaponName = (id: string) => (id === "asm" ? "Anti-ship missile" : id);
    expect(describeEvent(ev("missilesLaunched", { ...about, weapon: "asm", count: 8 }), name, { weaponName })).toBe("Unit a fired 8 × Anti-ship missile at Unit d");
    expect(describeEvent(ev("missilesSpotted", { ...about, side: "defender", count: 8 }), name)).toBe("Defender spotted 8 missiles flying at Unit d");
    expect(describeEvent(ev("missilesShotDown", { ...about, count: 3, left: 5, by: ["d", "s"] }), name)).toBe(
      "Unit d, Unit s shot down 3 missiles flying at Unit d (5 still flying)",
    );
    expect(describeEvent(ev("missilesShotDown", { ...about, count: 1, left: 0, by: ["d"] }), name)).toBe("Unit d shot down 1 missile flying at Unit d");
    expect(describeEvent(ev("missilesArrived", { ...about, count: 2, hits: 1 }), name)).toBe("2 missiles reached Unit d: 1 hit");
    expect(describeEvent(ev("missilesArrived", { ...about, count: 1, hits: 0 }), name)).toBe("1 missile reached Unit d: it missed");
    expect(describeEvent(ev("missilesLost", { ...about, count: 4, reason: "target" }), name)).toBe("4 missiles fired by Unit a lost their target");
    expect(describeEvent(ev("missilesLost", { ...about, count: 1, reason: "range" }), name)).toBe(
      "1 missile fired by Unit a ran out of fuel before reaching Unit d",
    );
    expect(describeEvent(ev("command", { command: { kind: "setOrders", unit: "a", orders: [{ kind: "attack", target: "d" }] } }), name)).toBe(
      "Unit a ordered to attack Unit d",
    );
    expect(describeEvent(ev("orderCompleted", { unit: "a", remaining: 0, outcome: "destroyed" }), name)).toBe("Unit a: its target was destroyed");
    expect(describeEvent(ev("orderCompleted", { unit: "a", remaining: 0, outcome: "lost" }), name)).toBe("Unit a lost track of its target");
  });

  it("describes mines", () => {
    expect(describeEvent(ev("command", { command: { kind: "setOrders", unit: "a", orders: [{ kind: "layMines", to: p(1) }] } }), name)).toBe(
      "Unit a ordered to lay mines",
    );
    expect(describeEvent(ev("orderCompleted", { unit: "a", remaining: 1, outcome: "laid", field: "f1", count: 24 }), name)).toBe("Unit a laid 24 mines");
    expect(describeEvent(ev("mineStrike", { unit: "s", field: "f1", hits: 1, lost: 1 }), name)).toBe("Unit s set off 1 mine: 1 ship lost");
    expect(describeEvent(ev("mineStrike", { unit: "s", field: "f1", hits: 2, lost: 0 }), name)).toBe("Unit s set off 2 mines: no ship lost");
    expect(describeEvent(ev("minefieldFound", { field: "f1", side: "attacker", by: "s", how: "strike" }), name)).toBe(
      "Attacker now knows of the minefield Unit s ran into",
    );
    expect(describeEvent(ev("minefieldFound", { field: "f1", side: "attacker", by: "m", how: "sensor" }), name)).toBe("Unit m found an enemy minefield");
    expect(describeEvent(ev("minefieldFound", { field: "f1", side: "attacker", by: "m", how: "sweeper" }), name)).toBe(
      "Unit m sailed into an enemy minefield",
    );
    expect(describeEvent(ev("rerouted", { unit: "s", order: "o1", field: "f1" }), name)).toBe("Unit s changes course to keep clear of a minefield");
    expect(describeEvent(ev("minesSwept", { field: "f1", units: ["m"], count: 1, left: 23 }), name)).toBe("Unit m cleared 1 mine (23 left)");
    expect(describeEvent(ev("minefieldCleared", { field: "f1", side: "defender", discovered: true }), name)).toBe("Defender minefield cleared");
  });

  it("describes landings and boardings", () => {
    const setOrders = (orders: unknown[]) => ev("command", { command: { kind: "setOrders", unit: "s", orders } });
    expect(describeEvent(setOrders([{ kind: "land", to: p(1) }]), name)).toBe("Unit s ordered to land its troops");
    expect(describeEvent(setOrders([{ kind: "embark", ship: "l" }]), name)).toBe("Unit s ordered to embark on Unit l");
    const done = (outcome: string, extra: Record<string, unknown> = {}) => describeEvent(ev("orderCompleted", { unit: "s", remaining: 0, blocked: true, outcome, ...extra }), name);
    expect(done("landed", { count: 2 })).toBe("Unit s has put all its troops ashore");
    expect(done("nothingAboard")).toBe("Unit s reached the beach with no troops left aboard");
    expect(done("noBeach")).toBe("Unit s found no shore in reach to land on: its troops stay aboard");
    expect(done("embarked", { ship: "l" })).toBe("Unit s is aboard Unit l");
    expect(done("shipGone", { ship: "l" })).toBe("Unit s cannot embark: Unit l is gone");
    expect(done("noRoom", { ship: "l" })).toBe("Unit s cannot embark: no room left aboard Unit l");
    expect(done("outOfReach", { ship: "l" })).toBe("Unit s cannot get close enough to Unit l to embark");
    expect(describeEvent(ev("unitLanded", { unit: "m", ship: "l", at: p(1) }), name)).toBe("Unit m came ashore from Unit l");
    expect(describeEvent(ev("losses", { unit: "m", lost: { tank: 4 }, by: ["c"], aboard: "l" }), name)).toBe("Unit m lost 4 × tank aboard Unit l");
    expect(describeEvent(ev("unitDestroyed", { unit: "m", aboard: "l" }), name)).toBe("Unit m went down with Unit l");
    // Helicopters set troops down.
    const helos = { isFlight: (id: unknown) => id === "h" };
    expect(describeEvent(ev("unitLanded", { unit: "m", ship: "h", at: p(1) }), name, helos)).toBe("Unit m was set down by Unit h");
    expect(describeEvent(ev("orderCompleted", { unit: "h", remaining: 0, outcome: "landed", count: 1 }), name, helos)).toBe("Unit h has set all its troops down");
    expect(describeEvent(ev("orderCompleted", { unit: "h", remaining: 0, outcome: "nothingAboard", count: 0 }), name, helos)).toBe(
      "Unit h reached the landing zone with no troops left aboard",
    );
    expect(describeEvent(ev("orderCompleted", { unit: "h", remaining: 1, outcome: "pickedUp", troops: "m" }), name)).toBe("Unit h picked up Unit m");
    expect(describeEvent(ev("orderCompleted", { unit: "h", remaining: 0, outcome: "troopsGone", troops: "m" }), name)).toBe(
      "Unit h cannot pick up Unit m: it is gone",
    );
    expect(describeEvent(ev("orderCompleted", { unit: "h", remaining: 0, outcome: "noRoom", troops: "m" }), name)).toBe("Unit h has no room left for Unit m");
    expect(
      describeEvent(ev("command", { command: { kind: "setOrders", unit: "h", orders: [{ kind: "pickup", troops: "m" }, { kind: "land", to: p(2) }] } }), name),
    ).toBe("Unit h ordered to pick up Unit m");
  });

  it("describes flights coming and going", () => {
    const flights = (id: unknown) => id === "f";
    expect(describeEvent(ev("command", { command: { kind: "setOrders", unit: "f", orders: [{ kind: "patrol", to: p(1) }] } }), name, { isFlight: flights })).toBe(
      "Unit f ordered to patrol",
    );
    expect(describeEvent(ev("command", { command: { kind: "setOrders", unit: "f", orders: [] } }), name, { isFlight: flights })).toBe(
      "Unit f ordered back to base",
    );
    expect(describeEvent(ev("command", { command: { kind: "setOrders", unit: "a", orders: [] } }), name, { isFlight: flights })).toBe("Unit a ordered to hold");
    expect(describeEvent(ev("tookOff", { unit: "f" }), name)).toBe("Unit f took off");
    expect(describeEvent(ev("onStation", { unit: "f" }), name)).toBe("Unit f is on its patrol station");
    expect(describeEvent(ev("returning", { unit: "f", reason: "fuel" }), name)).toBe("Unit f is low on fuel and heads back to base");
    expect(describeEvent(ev("returning", { unit: "f", reason: "weapons" }), name)).toBe("Unit f has used up its weapons and heads back to base");
    expect(describeEvent(ev("returning", { unit: "f", reason: "orders" }), name)).toBe("Unit f heads back to base");
    expect(describeEvent(ev("landed", { unit: "f", readyAt: 5400 }), name)).toBe("Unit f landed; refuelled and rearmed by H+01:30:00");
    expect(describeEvent(ev("flightReady", { unit: "f" }), name)).toBe("Unit f is refuelled, rearmed and ready to fly");
  });

  it("describes who plays a side, and the computer's orders with their reasons", () => {
    expect(describeEvent(ev("command", { command: { kind: "setAi", side: "defender", enabled: true } }), name)).toBe("Defender handed to the computer");
    expect(describeEvent(ev("command", { command: { kind: "setAi", side: "attacker", enabled: true, doctrine: { name: "Rapid advance" } } }), name)).toBe(
      "Attacker handed to the computer (Rapid advance)",
    );
    expect(describeEvent(ev("command", { command: { kind: "setAi", side: "defender", enabled: false } }), name)).toBe("Defender taken over by the player");
    const ai = (reason: string, about?: string) =>
      describeEvent(ev("command", { command: { kind: "setOrders", unit: "d", orders: [] }, by: "ai", reason, about }), name);
    expect(ai("withdraw", "dep")).toBe("Unit d is falling back to Unit dep");
    expect(ai("breakOff", "a")).toBe("Unit d breaks off the chase and returns to its position");
    expect(ai("engage", "a")).toBe("Unit d moves out to engage Unit a");
    expect(ai("resupply", "x")).toBe("Unit d sent to resupply Unit x");
    expect(ai("reload", "dep")).toBe("Unit d heads to Unit dep to reload");
    expect(ai("rearm", "base")).toBe("Unit d heads to Unit base to rearm");
    expect(ai("sweep")).toBe("Unit d sent to clear an enemy minefield");
    expect(ai("return")).toBe("Unit d returns to its position");
    expect(ai("patrol")).toBe("Unit d sent on patrol");
    expect(ai("advance", "obj")).toBe("Unit d advances on Unit obj");
    expect(ai("moveUp", "obj")).toBe("Unit d moves up to keep Unit obj in range");
    expect(ai("counterattack", "obj")).toBe("Unit d counterattacks to take back Unit obj");
  });

  it("describes supplies running short and being refilled", () => {
    const weaponName = (id: string) => (id === "gun" ? "Tank gun" : id);
    expect(describeEvent(ev("ammoLow", { unit: "a", weapon: "gun" }), name, { weaponName })).toBe("Unit a is running low on Tank gun ammunition");
    expect(describeEvent(ev("ammoOut", { unit: "a", weapon: "gun" }), name, { weaponName })).toBe("Unit a is out of Tank gun ammunition");
    expect(describeEvent(ev("fuelLow", { unit: "a" }), name)).toBe("Unit a is running low on fuel");
    expect(describeEvent(ev("fuelOut", { unit: "a" }), name)).toBe("Unit a is out of fuel and has stopped");
    expect(describeEvent(ev("resupplyStarted", { unit: "a", by: "s" }), name)).toBe("Unit a is being resupplied by Unit s");
    expect(describeEvent(ev("resupplied", { unit: "a", by: "s" }), name)).toBe("Unit a is fully resupplied");
    expect(describeEvent(ev("supplyExhausted", { unit: "s" }), name)).toBe("Unit s has run out of supplies");
  });

  it("describes sightings", () => {
    expect(describeEvent(ev("contactGained", { side: "attacker", unit: "d" }), name)).toBe("Attacker spotted Unit d");
    expect(describeEvent(ev("contactLost", { side: "defender", unit: "a" }), name)).toBe("Defender lost sight of Unit a");
  });
});
