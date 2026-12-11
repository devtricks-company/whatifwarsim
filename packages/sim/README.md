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
- **Static data stays outside the world.** Systems get a `SimContext` beside `WorldState`: the baked `TheaterGrid`, the march-rate table, the detection model, the weapon table, the combat model, the air model, the naval model, the supply model and the AI model. They are not cloned or hashed every tick; a run is reproducible only with the same context.
- **Orders enter only through commands.** `applyCommand` is called between ticks and logs a `command` event, so a run replays exactly from its start state and `commandsFromEvents(world.events)`. The computer gives orders the same way, marked `by: "ai"`; `commandsFromEvents` leaves those out, because a replay makes them again.
- **No trigonometry in route planning or line of sight over the grid.** Both use only + − × ÷ and √ with fixed tie-breaks, so every machine plans the same route and sees the same things. Off the grid, sight is limited by the horizon over the great-circle distance, like every range.
- **Fog of war is part of the world.** Each side's contacts live in `WorldState.contacts` (hashed and replayed like everything else). Spotting draws from the world RNG at fixed scan times; which side the UI shows is display only.
- **Units fire only at what their side sees.** Combat targets are contacts in sight; direct fire also needs the shooter's own line of sight, artillery and missiles in flight do not. All units fire in the same round and losses land together afterwards, so the order units are listed in never decides who shoots first.

## Combat model

- A unit is an aggregate of **elements** (`count` × one platform type, with its weapon mounts). Strength is platforms alive ÷ platforms at the start.
- Every `intervalSeconds` each unit fires each weapon at the best target in reach (the target of its attack order first). Shots = platforms × mounts × rate of fire × the share of it that becomes aimed fire (`directFireShare` / `indirectFireShare`) × the round's length, cut by suppression; the fraction left over is one more shot with that chance.
- Each shot kills one platform with chance pk (by target class) × a falloff to `pkAtMaxRange` at maximum range × the cover of the target's ground × `movingFireFactor` when the shooter is moving. Direct fire picks the element it is most likely to kill; artillery hits a random one.
- Fire suppresses the target (decaying with a half-life); suppressed units fire less. Below `breakpoint` strength a unit is **broken**: it halts, stops firing and cannot be ordered to attack. A unit with nothing left is removed, and both sides forget it.
- An **attack order** moves the unit to `standoff` × its longest useful range from the target's last known position, follows the target if it moves, and ends when the target is destroyed or forgotten, or nothing the unit has can hurt it.
- All combat values are placeholders (confidence `unverified` in `@whatifsim/data`); the model is meant to be calibrated, not trusted yet.

## Air model

- A **flight** is a unit of aircraft with a `flight` state: its base, cruise speed, endurance, fuel left and where it is in its sortie (`ready`, `airborne`, `returning`, `turnaround`). It has no mobility class and does not use the grid: it flies straight great-circle lines at cruise speed and at the air model's cruise altitude, or its own `altitudeM` above the ground (helicopters fly low, so hills hide them from radar and from troops on the ground, and they see less in return).
- On the ground at its base a flight is **out of play**: it sees nothing, is seen by no one, and neither fires nor is fired at. It takes off as soon as it has an order.
- Its orders are **patrol** (fly to a point and hold over it; it never ends), **attack** (a strike on a ground unit or an intercept of another flight: fly to standoff range of the target's last known position and hold there while the combat system fires) and, for transport helicopters with troops aboard, **land** (see air assault below). It cannot be given move orders; a land unit cannot be given patrols or attacks on aircraft (it fires at them by itself).
- Aircraft weapons carry a counted **load**; every shot spends a round, and only the turnaround at its base refills it (see the supply model for land units).
- A flight turns for home when it has no orders, when its loaded weapons are empty (unless it has troops aboard), or when its fuel is down to (1 + `fuelReserve`) × the time it needs to fly home. Orders it still has wait for its next sortie. Home again it lands and is refuelled and rearmed for `turnaroundSeconds`.
- Sight and range between a flight and anything else are **slant**: √(ground distance² + height difference²). Line of sight is taken from and to the aircraft's altitude. Aircraft get no cover or concealment from the ground below, are not suppressed, and do not suffer the moving-fire penalty.
- Shots from the air use `airborneFireShare`; ground fire at aircraft uses `airDefenseShare`, both in place of the direct/indirect shares.
- A broken flight drops its orders, flies home and cannot be sent out again.

## Naval model

- A **ship unit** (`mobility: "sea"`) is one ship or a group sailing together. It moves in the `movement` system like a land unit, but its routes keep to **water** cells (a bridge does not stop it), and it sails at its own speed everywhere, `maxSpeedKph`: its slowest ship's cruise speed. Sent to a point on land it stops at the closest water it can reach; a ship on a cell the grid calls land (a quay) can still put to sea. Without a grid it sails in straight lines, as land units then drive.
- Ships burn no fuel: their range is thousands of kilometres, far beyond any theater.
- Each ship unit has a **mast height**, `heightM` (its tallest ship's main radar above the waterline). Its sensors look from there, and it is also how high the ship shows above the horizon. Other units use the detection model's observer and target heights; aircraft their cruise altitude.
- **The horizon.** Over the baked grid, sight lines already follow the Earth's curvature (standard refraction: 4/3 of the Earth's radius), with water flat at sea level. Off the grid, or without one, the Earth is a smooth sphere: two units see each other up to `horizonM(eye, body)` = √(2R·h₁) + √(2R·h₂) apart. Two 30 m masts see each other at about 45 km, so the horizon, not the radar, usually decides when ships find each other; aircraft at altitude see ships much further.
- **Fire.** Ships fire through the combat system like any unit: at ships, boats, aircraft and targets ashore within reach. Their shots use the naval model's `fireShare` (at aircraft, the air model's `airDefenseShare`), and under way the naval `movingFireFactor` in place of the combat model's. A ship has no cover at sea and is never suppressed; a group whose strength falls below the breakpoint is broken like any unit.
- **Naval bases.** A naval base is a fixed installation with cargo, like a depot, on the coast. A ship at a halt and out of combat rearms from the nearest depot or base within the supply range (by weight, as land units do); supply units cannot reach ships, and the computer never sends them.
- Known limits: no water depth or draught (the terrain tiles' sea floor is too coarse near the coast), no sea state, no submarines, and a ship's mast height stands in for its whole silhouette.

## Missiles in flight

- A weapon with a `missile` spec (anti-ship missiles; cruise missiles later) does not hit at once. In the combat round it fires, each platform launches a **salvo** of `salvo` missiles at one target (whole salvos only: missiles short of a salvo wait for more, e.g. while a launcher is being reloaded), and the salvo flies in `WorldState.missiles` as an object of its own: it is part of the world, hashed and replayed like the units.
- **Firing.** Like artillery a missile needs no sight line from the shooter, only a target its side sees now and within the weapon's range, so a ship can fire past its own horizon at a ship another unit has spotted, and a coastal battery at a ship its radar, a ship or an aircraft has found. Land launchers fire only at a halt; ships fire under way. It fires at that target again only when none of its missiles of that weapon are still flying at it (shoot, look, shoot). The rate of fire, fire shares, range factor and moving-fire factor do not apply to launches.
- **Flight.** The `missiles` system (right before `combat`) moves each salvo `speedMps` × the tick toward where its target is now, so it homes on a moving target. It flies at `heightM` (a sea-skimmer at a few metres). A salvo whose target is gone, or that has flown its weapon's maximum range, is lost.
- **Seeing it.** An enemy unit sees a salvo while one of its sensors that detects missiles has it within range × the missile's signature factor and in its line of sight to the missile's flight height, with no roll. A ship's radar at 30 m sees a sea-skimmer at 5 m only about 32 km out: under two minutes before it arrives at Mach 0.8.
- **Shooting it down.** Each tick, every enemy unit that sees the salvo and is not broken fires each weapon with a pk against `missile` (SAMs, close-in weapons) for as long as the salvo was inside that weapon's range band during the tick (`secondsInBand`), at the weapon's full rate of fire, cut by suppression. Each shot kills one missile with that pk; firing stops when none are left, and the shots come off the load. Escorts and SAM sites ashore shoot at salvos flying past them, not only at ones aimed at them.
- **Arrival.** The missiles left each pick one of the target's platforms at random and kill it with the weapon's pk against it × the cover of its ground. Losses, suppression (not for ships) and breaking follow as in combat (`applyLosses`).
- Events: `missilesLaunched`, `missilesSpotted` (the other `side` first sees the salvo), `missilesShotDown` (`count`, `left`, `by`), `missilesArrived` (`count`, `hits`), `missilesLost` (`reason`: "target" or "range"); each with the salvo's `missile` id, the `unit` that fired it and its `target`.
- **Coastal missile batteries and fast attack craft** are ordinary units built from data: a battery is a land unit of launcher trucks and a radar vehicle, whose radar sits at the detection model's observer height on the ground it stands on (so high ground near the coast sees furthest); fast attack craft are ships with a small mast and a low signature, so they often see a frigate before it sees them.
- Known limits: a salvo is a single point: its missiles arrive together, and each defender fires at it as a whole. There is no decoy, jamming or seeker that switches to another ship, and missiles do not hit the ground over hills on the way.

## Mines

- A weapon with a `mine` spec (naval mines) is never fired: combat skips it, and it does not count as a weapon that can hurt a target. A ship with mines aboard takes a **lay-mines order** (`{ kind: "layMines", to }`): it sails there like a move order, then lays mines of its first mine weapon with any left, at the weapon's `ratePerMin` per mount, until that weapon's load is all laid. Mines always come in a counted load; they are rearmed at a naval base like any weapon.
- The mines go into a **minefield** in `WorldState.minefields` (hashed and replayed like the units): a circle of the naval model's `minefieldRadiusM`, centred where the ship laid the first mine, with its mines spread evenly over it. A scenario can also start with fields laid before H-hour (`createWorld({ minefields })`), unknown to the enemy.
- **Strikes.** The `mines` system (right after `movement`) gives every enemy ship under way inside a field, for each of its platforms, one chance a tick to set a mine off: 1 − exp(−density × `dangerWidthM` × the distance it sails in the tick), with density the mines left over the field's area. A 24-mine field 1.5 km across either way, crossed by a frigate with a 60 m danger width, sets one off about half the time. Each mine set off is spent and sinks the ship with the weapon's pk against it (applied through `applyLosses`). Ships at a halt, the side that laid the field (it knows the safe lanes) and mine countermeasures vessels never set mines off.
- **Finding fields.** The other side learns where a field is when one of its ships sets a mine off, when one of its units with a sensor that detects `mine` (a mine-hunting sonar) comes within that sensor's range of the field's edge, or when a mine countermeasures vessel sails into it. A field a side knows of is part of its picture, like a contact, and stays known.
- **Keeping out.** Routes for a side's ships cost `AVOID_COST_FACTOR` (20) times more inside the enemy fields it knows of (widened by half a cell), so they go round when there is a way round, and a ship already inside takes the shortest way out. When a field is found, that side's ships under way whose routes cross it change course at once; orders not started yet are replanned as they start. Mine countermeasures vessels go straight in. Without a grid routes are straight lines, and nothing is avoided.
- **Sweeping.** Each element can have `sweepPerHour`: mines each of its platforms clears per hour. Mine countermeasures vessels inside an enemy field their side knows of clear it at the sum of their rates, at a halt or under way. A field with no mines left is gone.
- Events: `orderCompleted` with `outcome` "laid" when a lay-mines order is done (with the `field` and the `count` it got), `minefieldFound` (`field`, the `side` that found it, `by` which unit, `how`: "sensor", "sweeper" or "strike"), `rerouted` (`unit`, `order`, `field`), `mineStrike` (`unit`, `field`, `hits`, `lost`), `minesSwept` (`field`, `units`, `count`, `left`), `minefieldCleared` (`field`, the `side` that laid it, and whether the other side had `discovered` it).
- Known limits: no land mines yet; fields are circles of even density, laid at one point rather than along a line; a mine strike sinks or spares a ship (no damage short of a loss); there are no moored, drifting or controlled mines, no mine-hunting by helicopter, and a side never forgets a field it has found.

## Amphibious landings

- **Lift.** Elements can have `liftT` (landing ships: tonnes of land units each platform carries) and `landingTPerHour` (tonnes each puts ashore, or takes aboard, per hour); land platforms have a `weightT`. A unit's weight is the sum over its platforms; a unit with a platform of unknown weight cannot embark.
- **Units aboard.** A ship's land units are in its `embarked` list, in the order they boarded, and out of `WorldState.units` while aboard: they neither see, are seen, fight, move nor take supplies, and take no orders ("… is aboard …: order … to land it first"). A scenario can start with units aboard (`UnitSpec.embarked`).
- **Landing.** A landing ship with troops aboard takes a **land order** (`{ kind: "land", to }`, normally a point ashore): it sails to the water nearest `to` (the route ends there, which is expected: no `routeBlocked`) and the `amphibious` system (right after `mines`) picks the beach, the land within the naval model's `shoreRangeM` of the ship (always counting the eight cells round it) nearest `to`, in whole cells with fixed tie-breaks. It puts the units ashore one after another at the ship's landing rate, each whole once its tonnage has gone ashore, and sends each unit landed more than a cell from `to` on to it with a move order. The order ends once none are left aboard; with no land in reach, at once, with the troops still aboard.
- **Embarking.** A land unit takes an **embark order** (`{ kind: "embark", ship }`) for a friendly landing ship with room for it, always as its last order. Its route leads to where the ship will be once the ship's orders are done (to the closest point ashore when the ship is on the water), and is planned again if the ship is sent elsewhere. Once within `shoreRangeM` of the ship while the ship is at a halt and not landing troops, it boards at the ship's landing rate (shared by the units boarding it together); it then leaves the unit list, its orders cleared. It gives up when the ship is gone or full, or when its route ends out of the ship's reach.
- **Losses aboard.** When a landing ship unit loses platforms, each platform aboard is lost with the chance that its ship went (the share of the unit's lift lost; one RNG draw per platform), so a sunk ship takes about its share of the troops with it, and the last one all of them (`applyLosses`).
- Events: `unitLanded` (`unit`, `ship`, the beach `at`), `orderCompleted` with an `outcome`: for a land order "landed" (with the `count` of units landed), "nothingAboard" or "noBeach"; for an embark order "embarked", "shipGone", "noRoom" or "outOfReach" (with the `ship`). `losses` and `unitDestroyed` of units aboard carry `aboard` (the ship). An attack on a unit that goes aboard ends as "lost".
- Known limits: units land whole, one at a time, rather than in waves that fight as they come ashore; landing craft are not units (they cannot be shot at on the run in); the beach is not prepared or defended in any special way (troops on it fight in the open like anywhere else); ships do not need a port to take troops aboard, only land within reach.

## Air assault

- **Transport helicopters** are flights whose elements have `liftT` and `landingTPerHour`, like landing ships: they carry land units in their `embarked` list, and lose them with the helicopters that go down (`applyLosses`, as for ships). No platform heavier than one helicopter lifts (`craftLiftT`, against the unit's `heaviestPlatformT`) can board: a squad flies, a tank does not.
- **Pickup.** A flight takes a **pickup order** (`{ kind: "pickup", troops }`) for a land unit of its side that it has room for. It flies to the unit, following it if it moves (its side knows where its own units are), and holds over it; the `amphibious` system then takes the unit aboard at the flight's landing rate, and the unit leaves the unit list with its orders cleared. The order ends, without it, when the unit is gone (destroyed, or aboard another carrier) or there is no room left. Land units do not embark on helicopters themselves (an embark order is for landing ships).
- **Air assault.** A flight with troops aboard, or a pickup order before it, takes a **land order** for a point on land (inside the theater, with a grid). It flies there and holds over the point while the `amphibious` system sets the units down on the point itself, one after another at the flight's landing rate; the order then ends and, with no orders left, the flight flies home. So `[pickup, land]` lifts a unit from one point to another in one plan. A flight with no orders left and troops still aboard flies home with them and keeps them until it is sent to land them.
- It turns back early only for fuel (with the troops still aboard, and its orders waiting for its next sortie), not for empty door guns. While it holds over a point it is in the air at its low altitude: troops and air defences that see it can fire at it.
- Events: as for landings (`unitLanded` with the flight as `ship` and the point as `at`; `orderCompleted` with "landed" or "nothingAboard"); for a pickup order, `orderCompleted` with "pickedUp", "troopsGone" or "noRoom" (with the `troops`).
- Known limits: a flight that breaks drops its orders and flies home with any troops still aboard, and they stay aboard (a broken flight cannot be sent out again); helicopters do not sling loads or carry anything but whole units; there is no paradrop; the pickup and landing zones are not checked for slope, trees or buildings; helicopters fly at one height above the ground (no terrain-following, pop-up or masking tactics beyond that).

## Readiness and reinforcements

- **Not ready.** A unit given to `createWorld` with a `readyAt` after H-hour starts **not ready**: it holds where it is until then (a flight stays on the ground, fuelled and armed), and orders given meanwhile wait in its queue. It still sees, is seen, fires back, takes on supplies and can be hit. Once the clock reaches its time the `arrivals` system (first in the tick) clears `readyAt` and it carries out its orders. A unit that is not ready does not board a ship either.
- **Reinforcements.** `createWorld({ reinforcements })` takes units that are not in the theater yet, each with its `arrivesAt` and the orders it gets on arrival. They wait in `world.reinforcements`, earliest first, out of play: nothing sees them, and no order can name them. At their time they join the end of the unit list where they stand (a flight at its base, ready), with any units aboard, and are given their orders with origin `{ by: "plan" }`; orders that no longer fit (an attack on a unit not spotted) are rejected as a player's would be. The computer takes over units that arrive for a side it plays at its next review.
- Replays: commands with an origin (the computer's and the plan's) are left out by `commandsFromEvents`; replaying from the start state gives them again.
- Events: `unitReady` and `arrived` (with the `unit` and its `side`).

## Supply model

- Weapons with a counted **load** (shots as `ratePerMin` counts them) fire only what they have left, on land as in the air. Weapons without one never run dry.
- Land vehicles carry **fuel**: a unit's `fuel` is the share of full tanks left, and full tanks take it `fuelRangeKm` (its shortest-legged vehicle). Driving burns it in proportion to distance; a unit that runs dry stops where it is and keeps its orders until it is refuelled. Units on foot burn none.
- A **supply source** is a unit that carries `cargo` (tonnes): a supply unit (trucks) or a **depot**. A depot is a **fixed installation**: no mobility class and no flight. It never moves, takes no orders, and can be shot at and lose stock with the sites it loses, like a supply unit loses the cargo of trucks destroyed.
- Every `intervalSeconds`, each land unit that is at a halt and **out of combat** (not firing, suppression at most `maxSuppression`) and short of anything draws from the nearest friendly source within `rangeM` that has stock, is not broken and is not on the move (a supply unit draws on its own cargo first). A handover fills up to `refillPerHour` × the interval of a full load: fuel first, then each weapon in turn, paid for out of the source's stock by weight (`fuelT` of fuel per platform when full; `roundKg` per shot). A supply unit also reloads its cargo from a depot within reach, at the same rate. Depots are never refilled.
- A unit reports running **low** (below `lowLevel` of a full load) and running **out**, of fuel or of each weapon's ammunition, once per dip: it reports again only after it has been back above the low mark.
- Events: `ammoLow` / `ammoOut` (with the `weapon`), `fuelLow` / `fuelOut`, `resupplyStarted` and `resupplied` (with the source, `by`; drawing on its own cargo is not reported), `supplyExhausted` (a source has handed out its last tonne).

## Plans and phases

- A side's **plan** is its units' opening orders (given before H-hour, or on arrival) and then its **phases** (`createWorld({ phases })`), each a set of orders for some of its units, given together when the phase starts. A phase starts at a set time (`{ kind: "at", at }`), `delay` seconds after another phase starts or ends (`{ kind: "phase", phase, when, delay }`), or `delay` seconds after the attacker comes to hold an objective (`{ kind: "objectiveTaken", objective, delay }`).
- The `phases` system runs right after `arrivals`, so units that join this tick can be given a phase's orders, and before the computer reviews its units. Phases are looked at in the order given, so one that follows a phase listed before it can start in the same tick.
- When a phase starts, each of its units is given the phase's orders, replacing the ones it has, as a command with origin `{ by: "plan", phase }`; a replay leaves it out, and the phase gives it again. A unit still to arrive gets them as its orders on arrival. Orders that no longer fit (the unit is aboard a carrier or gone, an attack on a unit its side has not spotted) are rejected, as a player's would be.
- A phase **ends** once none of its units is still carrying out orders: each has run out of orders (whoever gave them), is aboard a carrier, is gone, or had the phase's orders rejected. A unit on patrol never runs out of orders, so a phase with a patrol in it does not end.
- The plan applies whoever plays the side: on a side the computer plays, the computer also gives its own orders as it reviews its units.
- Events: `phaseStarted` and `phaseEnded` (the `phase`, its `name` and its `side`).

## Objectives and victory

- **Objectives** are circles on the ground (`createWorld({ objectives })`: an id, a name, a position and a radius), held by the defender at H-hour unless given a `holder`. Each tick, last of all, the `victory` system looks at who is inside each one. Only land units that can still fight hold ground: not broken, with platforms left. Flights, ships, fixed installations (depots, naval bases) and units aboard a carrier do not count. An objective passes to a side whose units are inside it while the enemy has none there. With both sides inside it is **contested** and stays with its holder; with neither, it stays too. Both sides always know where the objectives are and who holds them.
- **Victory** (`createWorld({ victory: { needed, holdFor, timeLimit } })`): the attacker wins once it has held at least `needed` objectives for `holdFor` seconds without a break (losing one it needs starts the count again). Otherwise the defender wins when the clock reaches `timeLimit`. The outcome is set once, in `world.victory.outcome`, and stands: the run can go on, but nothing changes it. With no victory rules a run is never decided.
- Events: `objectiveTaken` (the `objective`, its `name`, the `side` that took it and the side it was taken `from`), `objectiveContested` (when both sides come to be inside it), `outcome` (the `winner`, the `reason`, `held` or `timeLimit`, and how many objectives the attacker `held`).
- Known limits: control is all or nothing, with no share by strength or by time spent inside; an objective has no value to the computer yet (its units do not go for them or defend them); only the attacker can win by taking objectives.

## AI model

- A side is handed to the computer with the command `{ kind: "setAi", side, enabled }` (logged and replayed like any other) and taken back the same way. Its state, `world.ai[side]`, holds each unit's **post** and when it next thinks.
- Every `thinkSeconds` the `ai` system (first in the tick) reviews each unit of the sides it plays, in list order, giving at most one new order each. It plays a **basic defence**:
  1. a broken unit falls back to the nearest friendly depot (once; that becomes its post); a broken ship to the nearest **harbour**, a depot or naval base with water within the supply range that its route reaches within that range;
  2. a unit attacking an enemy now more than `pursuitM` from its post breaks off and goes back; other units with orders carry on;
  3. a supply unit reloads at the nearest depot when its cargo is low and waits there until full; otherwise it drives to the nearest unit whose fuel or any ammunition is below `resupplyLevel` and that no supply source reaches (stopping half its reach short; one supply unit per unit), and goes back to its post once no unit near it is short of anything; a ship waits at a harbour with stock until it is full, and sails to the nearest one when any of its ammunition (mines included) is below `resupplyLevel`; a mine countermeasures ship sails into the nearest enemy minefield its side has found within `engageRadiusM` of its post, and stays in it while it clears it;
  4. a unit that is not firing, has at least `minAttackStrength` of its platforms, is not suppressed beyond `maxAttackSuppression` and is not low on fuel goes after the nearest enemy its side sees within `engageRadiusM` of its post that its weapons can hurt. Units with indirect-fire weapons (artillery) or missiles in flight (coastal missile batteries, missile ships) never move out: they fire from where they are;
  5. an idle unit more than `postToleranceM` from its post goes back to it;
  6. an idle flight patrols over its post (its patrol point when taken over, or the middle of the side's land posts); transport helicopters wait at their base: the computer plans no air assaults or landings.
- Posts are where each unit stood, or where its orders ended, when the computer took it over. The computer knows only its side's contacts, gives only orders a player could give, and draws no random numbers.
- Events: its orders are `command` events with `by: "ai"`, a `reason` (`withdraw`, `breakOff`, `engage`, `resupply`, `reload`, `rearm`, `sweep`, `return`, `patrol`) and, where there is one, the unit it is `about` (the depot or harbour, the unit to resupply, the target).

## Layout

```
src/core/      world state, fixed-step loop, seeded RNG, events, state hash,
               wall-clock tick scheduling for live play (clock.ts), great-circle helpers
src/air/       flight status helpers: in play, altitude, slant range, rounds left, rearming, time home
src/supply/    supply levels: fixed installations, full loads, cargo and fuel capacity, shortage reports
src/naval/     ship status (isShip), mine helpers (sweepers, mines aboard, fields to avoid, route crossings),
               carrier helpers for landing ships and helicopters (weights, lift and room aboard, landing rate, the beach)
src/combat/    unit strength and weapon reach, applying losses
src/terrain/   march rate per grid cell (land cover, roads, slope; water for ships), A* route planning,
               line of sight (terrain, forest and buildings, Earth curvature), the horizon
src/orders/    orders (move, attack, patrol, lay mines, land, embark, pickup) and commands (setOrders / addOrders / setAi), replay from the event log
src/systems/   arrivals (units becoming ready, reinforcements arriving), phases (each side's plan, phase by phase), ai (the computer's orders for the sides it plays), movement (land units and ships along
               planned routes, closing on attack targets), mines (laying, strikes, finding fields,
               rerouting, sweeping), amphibious (landing troops from ships and helicopters, embarking them, pickups), flight (take-off, patrols, strikes, air assault, fuel,
               landing and turnaround), sensors and fog of war (each side's contacts), combat (direct
               and indirect fire, air-to-air, air-to-ground and air defence, suppression, breaking,
               missile launches), missiles (salvos in flight, shot at by defences on the way),
               supply (fuel and ammunition from supply units and depots), victory (who holds each
               objective, and the outcome)
src/ai/        the computer opponent: a basic defence (milestone 2); attacker and defender doctrines (milestone 4)
test/          Vitest tests (determinism, maths, scenario regressions)
```
