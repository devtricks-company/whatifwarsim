# @whatifsim/sim

The simulation engine. Pure TypeScript with no DOM or Node APIs, so the same code runs:

- in a **Web Worker** for live play (plan → watch → pause & re-order),
- in a **worker pool** for many-runs odds (same scenario, different seeds),
- on a **Node server** later for online play.

## Rules

- **Deterministic.** All randomness comes from the seeded RNG in the world state (`world.rng`). Never use `Math.random()`, `Date.now()` or iteration over unordered structures in a system.
- **Plain data.** `WorldState` must stay JSON-serialisable so it can be posted to/from workers, saved, and hashed.
- **Fixed step.** Each `step()` advances `world.tickSeconds` of simulated time (default 5 s). Rendering interpolates between ticks.

## Layout

```
src/core/      world state, fixed-step loop, seeded RNG, events, state hash
src/systems/   movement, sensors & fog of war, engagement, missiles, ground combat,
               logistics, area control, victory check        (milestones 1–3)
src/ai/        side AI (attacker/defender doctrine), unit auto-behaviours (milestones 2–4)
test/          Vitest tests (determinism, maths, scenario regressions)
```
