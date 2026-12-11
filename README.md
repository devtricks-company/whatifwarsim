# WhatIfSim

A web platform for real-world military **what-if** scenarios. Pick a region on a real-world globe, choose attacker and defender countries, assign forces from their real equipment, plan the operation, and watch it play out as a visual simulation. Then run the same plan many times to see the **odds**.

> Results are model outputs under stated assumptions, not predictions. Real outcomes depend on things public sources cannot show (readiness, training, electronic warfare, intelligence, politics).

## Principles

- **Odds, not prophecy.** Every plan can be run many times with different random seeds; reports show success rates and ranges.
- **Visible assumptions.** Every number the model uses is shown with its source and confidence, and can be changed per scenario.
- **Neutral.** Any country can attack or defend. No side is the "good guys".
- **Own data, cited.** Equipment records are written from public sources with citations; copyrighted datasets are not copied.

## How it works

1. **Editor:** draw the target area, adjust the wider theater, choose sides, allocate forces (with arrival times), set objectives.
2. **Planner:** give orders and arrange them into phases.
3. **Run:** watch at sped-up time; pause at any moment to change orders. The computer can play either side, or both, by an attack or a defence doctrine.
4. **Report:** losses, area control over time, and odds across many runs.

The **Library** keeps scenarios in the browser (IndexedDB), each with its baked terrain so every run of it uses the same ground, and exports and imports them as `.whatifsim.json` files.

The **Report** stage is the after-action report of the latest run, built in the simulation worker as the run plays: the outcome, who held each objective over time, each side's losses over time and by platform type, and a timeline of the key events. It shows both sides in full (no fog of war), and every chart has a table view. Its **odds** play the scenario as it stands to its outcome many times over (20 to 500 runs, on a pool of web workers), each run with its own seed, and show how often each side won with a 95% range, when the attacker won, and the platforms each side lost per run. A side the player plays follows its plan, with the computer giving orders to its idle units by the side's doctrine, or the plan alone. Its **assumptions** list every number the scenario's forces use in a run (platforms, weapons, sensors, march rates, the detection, combat, air, naval and supply models, and the doctrines), each with how sure the data is of it and where it comes from. A scenario can change any of them for itself: the change is saved with it and used by its runs and odds, checked by the data's own schema, and the data stays as it is. A batch of odds can be **kept** to compare the next one with: the report shows both win shares with the 95% range of their difference (run by run when both batches used the same random draws) and lists what differs between the two scenarios, such as a changed plan, doctrine or assumption. Every report lists the numbers its runs changed from the data and ends with a note on what its results are and are not; it can be **printed** (in a light theme, with every table shown) or **saved as one HTML file** that opens in any browser.

**Countries.** Any country can be chosen for a side. Two of them come with real equipment data: the **United States** and **Iran**, land and air forces only (tanks, infantry fighting vehicles, infantry, artillery, air defence, fighters, strike aircraft and helicopters). Each side can only field what its country owns, so the Editor offers just the units it can build. Specifications and counts come from public sources cited with each record, such as US Army and Air Force publications, manufacturers, the US Army's Worldwide Equipment Guide and DIA's *Iran Military Power*. Many are estimates, and each number carries its confidence. No proprietary dataset is used. Counts are as of 2026, after the strikes of 2024 to 2026: Iran's S-300s, reportedly knocked out, are counted at none. Naval forces are not included yet. Two made-up sample countries remain for trying things out, and other countries field generic placeholder units without limits.

## Project layout

```
apps/web/        Vite + React + CesiumJS app (globe, editor, planner, run, report)
packages/sim/    deterministic simulation engine – pure TypeScript, runs in workers and on Node
packages/data/   equipment database (JSON) + zod schemas + validation
packages/geo/    theater baking: real terrain, water, land cover and roads → simulation grid
```

Each package has its own README.

## Getting started

Requirements: Node 22+ and pnpm 11.

```
pnpm install
pnpm dev            # http://localhost:5173
```

The globe uses free Esri World Imagery satellite tiles (no key needed). Optional, for 3D world terrain and place search: create a free token at https://ion.cesium.com/tokens, copy `apps/web/.env.example` to `apps/web/.env.local` and paste it there. Without a token the terrain is flat.

| Command | What it does |
|---|---|
| `pnpm dev` | start the web app |
| `pnpm build` | production build to `apps/web/dist` |
| `pnpm test` | run all package tests (Vitest) |
| `pnpm typecheck` | TypeScript check of every package |
| `pnpm validate:data` | check the equipment database (schemas, ids, references, provenance) |

## Roadmap

0. **Scaffold** – monorepo, globe, engine core, data schemas, geo maths. ✅
1. **Foundation** – draw target area + theater, theater baking, engine wired to a Web Worker with play/pause/speed. ✅
2. **Land & air** – movement, sensors and fog of war, direct/indirect fire, air strikes, air patrols, SAMs, ground combat, supply, orders, basic defender AI. ✅
3. **Sea & amphibious** – ships, anti-ship and SAM missiles with interception, coastal missiles, fast attack craft, mines, landings, air assault. ✅
4. **Full editor & AI** – inventories, availability and arrival times, bases, objectives, phases timeline, attacker and defender doctrine AI. ✅
5. **Odds & report** – many-runs odds, after-action report, assumptions panel, save/load, more countries (US and Iran, land and air). ✅
6. **Later** – accounts and share links, online 2-player, community data corrections, 3D models, historical calibration.

## Data attribution

Satellite imagery comes from Esri World Imagery, and the country borders and place names over it from Esri World Boundaries and Places (Esri and their partners, listed under "Data attribution" in the app; the status bar's "Borders and names" turns the names off). Map and terrain data also come from Cesium ion (with a token), Natural Earth (fallback when the satellite tiles cannot load), AWS Open Data Terrain Tiles and OpenStreetMap/OpenFreeMap (theater baking). Attribution is shown in the app.
