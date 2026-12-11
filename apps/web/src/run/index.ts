/**
 * Live run.
 * Milestone 1 (done): sim worker client, time controls (1×–3600×, pause, step),
 * event log, demo scenario.
 * Milestone 2 slice 1 (done): orders. Select a unit, right-click to send it,
 * Shift + right-click to add a stop, Hold; routes drawn on the globe.
 * Milestone 2 slice 2 (done): fog of war. View as spectator, attacker or
 * defender; enemy units appear once spotted and fade to their last known position.
 * Milestone 2 slice 3 (done): ground combat. Units built from equipment
 * templates fire on enemies their side sees (fire lines, losses, strength, broken
 * and destroyed units); right-click a spotted enemy to attack it.
 * Milestone 2 slice 4 (done): air. Fighter flights patrol from airbases, a strike
 * flight waits for orders, a SAM battery covers the defender; flights take off,
 * fight, turn for home on low fuel or empty racks, and are refuelled and rearmed.
 * Pick a flight under Air, right-click the map to patrol or a spotted enemy to strike.
 * Milestone 2 slice 5 (done): supply. Land weapons carry counted ammunition and
 * vehicles burn fuel; units at a halt and out of the fight refill from a nearby
 * supply platoon or depot (solid ring), and supply platoons reload at depots.
 * The unit panel shows fuel, ammunition and supplies; labels flag shortages.
 * Milestone 2 slice 6 (done): a computer opponent. The demo hands the defender
 * to the computer (a basic defence: hold posts, engage attackers that come
 * near, fall back when broken, keep units supplied); take it over or hand it
 * back under Sides. Its orders show in the log with their reasons.
 * Milestone 3 slice 1: ships. With a baked theater that has a sea, each side
 * gets a naval base on its stretch of coast and ships off it (a surface group
 * sent at the defender's frigate). Ships sail water-only routes, see as far as
 * the horizon from their masts, fire with guns and SAMs, and rearm at a
 * naval base. Select one and right-click open water to send it.
 * Slice 2: anti-ship missiles. Frigates fire salvos of four missiles per ship
 * at enemy ships their side sees, even past their own horizon; the salvos fly
 * across the globe as darts, and SAMs and close-in guns that see them shoot
 * them down on the way. The log reports launches, interceptions and hits.
 * Slice 3: coastal missile batteries and fast attack craft. The demo adds a
 * squadron of three missile boats ahead of the attacker's frigates and a
 * battery of four launcher trucks and a radar on high ground by the
 * defender's base. A unit with missiles lists them (reach, salvo, speed).
 * Slice 4: naval mines. Select a ship with mines aboard and Alt + right-click
 * open water to lay them there; minefields show as dashed circles (a side
 * sees its own, and the enemy's once found). The demo's defender minelayer
 * lays a field across the attacker's approach at H-hour; the attacker's mine
 * countermeasures group waits at its base to be sent in to clear it. Ships
 * steer round minefields their side has found.
 * Slice 5: amphibious landings. Select a landing ship with troops aboard and
 * right-click a point ashore: it sails to the nearest water and lands them,
 * one unit after another, and each moves on to the point. Select a land unit
 * and right-click a friendly landing ship to put it aboard. The panel lists
 * a ship's troops aboard and a land unit's weight; units aboard are out of
 * the fight, and go down with the ship. The demo's attacker amphibious group
 * lands a marine company and a tank platoon at H-hour.
 * Slice 6: air assault, and the computer player at sea. Helicopters fly low
 * (hills hide them) and are drawn as helicopters. Select a transport
 * helicopter flight with troops aboard and right-click a point on land: it
 * flies there, sets them down and flies home. Right-click a friendly light
 * land unit instead to fly to it and pick it up (Shift + right-click a point
 * on land after that to set it down there). The demo's attacker has a transport flight with an air assault
 * company aboard and an attack helicopter flight, both waiting at its
 * airbase for the player. A side the computer plays now sends ships short of
 * ammunition, or broken, to the nearest harbour, and its mine countermeasures
 * ships into enemy minefields it has found near their posts.
 */
export {};
