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
- **Static data stays outside the world.** Systems get a `SimContext` beside `WorldState`: the baked `TheaterGrid`, the march-rate table and the detection model. They are not cloned or hashed every tick; a run is reproducible only with the same context.
- **Orders enter only through commands.** `applyCommand` is called between ticks and logs a `command` event, so a run replays exactly from its start state and `commandsFromEvents(world.events)`. The AI will give orders the same way.
- **No trigonometry in route planning or line of sight.** Both use only + − × ÷ and √ with fixed tie-breaks, so every machine plans the same route and sees the same things.
- **Fog of war is part of the world.** Each side's contacts live in `WorldState.contacts` (hashed and replayed like everything else). Spotting draws from the world RNG at fixed scan times; which side the UI shows is display only.

## Layout

```
src/core/      world state, fixed-step loop, seeded RNG, events, state hash,
               wall-clock tick scheduling for live play (clock.ts), great-circle helpers
src/terrain/   march rate per grid cell (land cover, roads, slope), A* route planning,
               line of sight (terrain, forest and buildings, Earth curvature)
src/orders/    orders and commands (setOrders / addOrders), replay from the event log
src/systems/   movement (land units along planned routes), sensors and fog of war (each side's
               contacts), then engagement, missiles, ground combat, logistics, area control,
               victory check (milestones 2–3)
src/ai/        side AI (attacker/defender doctrine), unit auto-behaviours (milestones 2–4)
test/          Vitest tests (determinism, maths, scenario regressions)
```
