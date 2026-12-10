# @whatifsim/sim

The simulation engine. Pure TypeScript with no DOM or Node APIs, so the same code runs:

- in a **Web Worker** for live play (plan → watch → pause & re-order),
- in a **worker pool** for many-runs odds (same scenario, different seeds),
- on a **Node server** later for online play.

## Rules

- **Deterministic.** All randomness comes from the seeded RNG in the world state (`world.rng`). Never use `Math.random()`, `Date.now()` or iteration over unordered structures in a system.
- **Plain data.** `WorldState` must stay JSON-serialisable so it can be posted to/from workers, saved, and hashed.
- **Fixed step.** Each `step()` advances `world.tickSeconds` of simulated time (default 5 s). Rendering interpolates between ticks.
- **Speed never changes results.** In live play the wall clock and speed only decide *how many* ticks run (`ticksDue`), never what happens in them; a test checks that pauses and speed changes give the same state hash.
- **Static data stays outside the world.** Systems get a `SimContext` beside `WorldState`: the baked `TheaterGrid`, the march-rate table, the detection model, the weapon table and the combat model. They are not cloned or hashed every tick; a run is reproducible only with the same context.
- **Orders enter only through commands.** `applyCommand` is called between ticks and logs a `command` event, so a run replays exactly from its start state and `commandsFromEvents(world.events)`. The AI will give orders the same way.
- **No trigonometry in route planning or line of sight.** Both use only + − × ÷ and √ with fixed tie-breaks, so every machine plans the same route and sees the same things.
- **Fog of war is part of the world.** Each side's contacts live in `WorldState.contacts` (hashed and replayed like everything else). Spotting draws from the world RNG at fixed scan times; which side the UI shows is display only.
- **Units fire only at what their side sees.** Combat targets are contacts in sight; direct fire also needs the shooter's own line of sight, artillery does not. All units fire in the same round and losses land together afterwards, so the order units are listed in never decides who shoots first.

## Combat model

- A unit is an aggregate of **elements** (`count` × one platform type, with its weapon mounts). Strength is platforms alive ÷ platforms at the start.
- Every `intervalSeconds` each unit fires each weapon at the best target in reach (the target of its attack order first). Shots = platforms × mounts × rate of fire × the share of it that becomes aimed fire (`directFireShare` / `indirectFireShare`) × the round's length, cut by suppression; the fraction left over is one more shot with that chance.
- Each shot kills one platform with chance pk (by target class) × a falloff to `pkAtMaxRange` at maximum range × the cover of the target's ground × `movingFireFactor` when the shooter is moving. Direct fire picks the element it is most likely to kill; artillery hits a random one.
- Fire suppresses the target (decaying with a half-life); suppressed units fire less. Below `breakpoint` strength a unit is **broken**: it halts, stops firing and cannot be ordered to attack. A unit with nothing left is removed, and both sides forget it.
- An **attack order** moves the unit to `standoff` × its longest useful range from the target's last known position, follows the target if it moves, and ends when the target is destroyed or forgotten, or nothing the unit has can hurt it.
- All combat values are placeholders (confidence `unverified` in `@whatifsim/data`); the model is meant to be calibrated, not trusted yet.

## Layout

```
src/core/      world state, fixed-step loop, seeded RNG, events, state hash,
               wall-clock tick scheduling for live play (clock.ts), great-circle helpers
src/combat/    unit strength and weapon reach
src/terrain/   march rate per grid cell (land cover, roads, slope), A* route planning,
               line of sight (terrain, forest and buildings, Earth curvature)
src/orders/    orders (move, attack) and commands (setOrders / addOrders), replay from the event log
src/systems/   movement (land units along planned routes, closing on attack targets), sensors and
               fog of war (each side's contacts), ground combat (direct and indirect fire,
               suppression, breaking); then air, missiles, logistics, area control,
               victory check (milestones 2–3)
src/ai/        side AI (attacker/defender doctrine), unit auto-behaviours (milestones 2–4)
test/          Vitest tests (determinism, maths, scenario regressions)
```
