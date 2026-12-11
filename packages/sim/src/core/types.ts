import type { TheaterGrid } from "@whatifsim/geo/grid";
import type { OrderSpec } from "../orders/commands";
import type { RngState } from "./rng";

export type SideId = "attacker" | "defender";
export const SIDES: readonly SideId[] = ["attacker", "defender"];

export interface GeoPoint {
  lon: number;
  lat: number;
}

export interface SimEvent {
  tick: number;
  /** Simulated seconds since H-hour when the event happened. */
  time: number;
  type: string;
  payload?: Record<string, unknown>;
}

/** How a land unit moves: decides its speed on each kind of ground. */
export type MobilityClass = "tracked" | "wheeled" | "foot";
export const MOBILITY_CLASSES: readonly MobilityClass[] = ["tracked", "wheeled", "foot"];

/** How a unit moves: over land by a mobility class (see MovementTable), or by sea: on water only, at its own speed. */
export type Mobility = MobilityClass | "sea";

/** Land-cover classes of the baked grid that have their own off-road speed. */
export type TerrainKey = "open" | "rough" | "forest" | "urban" | "wetland";
export const TERRAIN_KEYS: readonly TerrainKey[] = ["open", "rough", "forest", "urban", "wetland"];

/** March rates of one mobility class. Plain numbers: their sources and confidence live in the data package. */
export interface MobilityProfile {
  /** Unit march rate on a usable road, km/h. */
  roadKph: number;
  /** Unit march rate off road for each land-cover class, km/h. 0 = impassable. */
  terrainKph: Record<TerrainKey, number>;
  /** Slope (rise over run, e.g. 0.3 = 30 %) at which off-road speed falls to zero. */
  maxSlope: number;
}

export type MovementTable = Record<MobilityClass, MobilityProfile>;

/** What a unit counts as when something tries to detect or shoot it (same list as the data package). */
export type TargetClass =
  | "infantry"
  | "soft-vehicle"
  | "light-armor"
  | "heavy-armor"
  | "structure"
  | "fortification"
  | "fixed-wing"
  | "rotary-wing"
  | "uav"
  | "missile"
  | "mine"
  | "small-boat"
  | "surface-ship"
  | "submarine";
export const TARGET_CLASSES: readonly TargetClass[] = [
  "infantry",
  "soft-vehicle",
  "light-armor",
  "heavy-armor",
  "structure",
  "fortification",
  "fixed-wing",
  "rotary-wing",
  "uav",
  "missile",
  "mine",
  "small-boat",
  "surface-ship",
  "submarine",
];

/** How easy a unit is to detect (same list as the data package). */
export type Signature = "very-low" | "low" | "medium" | "high" | "very-high";
export const SIGNATURES: readonly Signature[] = ["very-low", "low", "medium", "high", "very-high"];

/** One of a unit's sensors, as plain numbers (sources and confidence stay in the data package). */
export interface SensorSpec {
  name: string;
  /** Range against a high-signature target in the open, metres. */
  rangeM: number;
  /** Target classes it can detect. */
  detects: TargetClass[];
  /** Needs a clear line of sight (eyes, optics, radar). */
  lineOfSight: boolean;
}

/** The assumptions behind fog of war, as plain numbers (from the data package's DetectionModel). */
export interface DetectionModel {
  /** How often every unit looks around, seconds. */
  scanSeconds: number;
  /** How long a side keeps an enemy's last known position after losing sight of it, seconds. */
  memorySeconds: number;
  /** Range factor by target signature. */
  signatureFactor: Record<Signature, number>;
  /** Range factor for a target standing in each kind of ground. */
  concealment: Record<TerrainKey, number>;
  /** Height of the cover in each kind of ground, metres; blocks sight lines that pass through it. */
  clutterHeightM: Record<TerrainKey, number>;
  /** Observer eye or sensor height above the ground, metres. */
  observerHeightM: number;
  /** Height of a target that has to be visible, metres. */
  targetHeightM: number;
}

/** How the missiles of a weapon that fires missiles in flight fly (anti-ship and cruise missiles). */
export interface MissileSpec {
  /** Flight speed, m/s. */
  speedMps: number;
  /** Height it flies at above the ground or the sea, metres: what a sight line to it has to clear. */
  heightM: number;
  /** How easy it is to detect. */
  signature: Signature;
  /** Missiles each platform fires together at one target. */
  salvo: number;
}

/** How the mines of a mine weapon work once laid (naval mines). */
export interface MineSpec {
  /** Width of the lane in which a passing ship sets a mine off, metres: twice the reach of its fuze to either side. */
  dangerWidthM: number;
}

/** One weapon type, as plain numbers (from the data package's Weapon record). */
export interface WeaponSpec {
  name: string;
  minRangeM: number;
  maxRangeM: number;
  /** Shots (or rounds, bursts, salvos) per minute per weapon in combat. */
  ratePerMin: number;
  /** Kill chance per shot against one platform of each target class it can engage. */
  pk: Partial<Record<TargetClass, number>>;
  /** Fires over hills at targets other units see (artillery, mortars), instead of at targets in its own line of sight. */
  indirect: boolean;
  /** Weight of one shot as `ratePerMin` counts them, kg: what resupply hauls for it. 0 if unknown (resupplied for nothing). */
  roundKg: number;
  /**
   * Set for a weapon whose shots fly to the target as missiles in flight
   * (`WorldState.missiles`): they are fired in salvos, take time to arrive and
   * can be shot down on the way. Unset: shots land at once.
   */
  missile?: MissileSpec;
  /**
   * Set for mines: they are never fired, only laid by ships (a `layMines`
   * order) into minefields (`WorldState.minefields`) that enemy ships set off
   * as they pass. Their ranges and rate of fire do not apply in combat; the
   * rate of fire is how many each mount lays per minute.
   */
  mine?: MineSpec;
}

/** Weapon types by id. */
export type WeaponTable = Record<string, WeaponSpec>;

/** The assumptions behind ground combat, as plain numbers (from the data package's CombatModel). */
export interface CombatModel {
  /** How often units fire, seconds. */
  intervalSeconds: number;
  /** Share of a direct-fire weapon's rate of fire that becomes aimed shots in a sustained fight. */
  directFireShare: number;
  /** The same for indirect fire. */
  indirectFireShare: number;
  /** Kill chance at a weapon's maximum range as a fraction of its pk; falls linearly from the full pk at zero range. */
  pkAtMaxRange: number;
  /** Kill-chance factor for a target in each kind of ground. */
  cover: Record<TerrainKey, number>;
  /** Kill-chance factor when the firing unit is on the move. */
  movingFireFactor: number;
  /** Suppression added per shot received, divided by the platforms still fighting. */
  suppressionPerShot: number;
  /** Time for suppression to halve once fire stops, seconds. */
  suppressionHalfLifeSeconds: number;
  /** Rate-of-fire factor at full suppression. */
  suppressedFireFactor: number;
  /** Strength below which a unit stops attacking. */
  breakpoint: number;
  /** An attacking unit closes to this share of its weapon range against the target. */
  standoff: number;
}

/** How flights are run, as plain numbers (from the data package's AirModel). */
export interface AirModel {
  /** Height above the ground that aircraft fly their missions at, metres. */
  cruiseAltitudeM: number;
  /** Time on the ground between missions to refuel and rearm, seconds. */
  turnaroundSeconds: number;
  /** A flight turns for home when its fuel left ≤ (1 + fuelReserve) × the time it needs to fly home. */
  fuelReserve: number;
  /** Share of an aircraft's rate of fire that becomes aimed shots. */
  airborneFireShare: number;
  /** Share of a ground weapon's rate of fire against aircraft that becomes aimed shots. */
  airDefenseShare: number;
}

/** How ships fight, as plain numbers (from the data package's NavalModel). */
export interface NavalModel {
  /** Share of a ship's weapons' rate of fire that becomes aimed shots at ships, boats and targets ashore (at aircraft, `airDefenseShare` applies). */
  fireShare: number;
  /** Kill-chance factor when a ship fires under way (in place of the combat model's `movingFireFactor`). */
  movingFireFactor: number;
  /** Mines laid at one point are spread evenly over a circle of this radius, metres. */
  minefieldRadiusM: number;
  /**
   * Landing ships put troops ashore on, and take them aboard from, land within
   * this distance (their landing craft and boats ferry them), metres.
   */
  shoreRangeM: number;
}

/** How land units are kept supplied, as plain numbers (from the data package's SupplyModel). */
export interface SupplyModel {
  /** How often supplies are handed over, seconds. */
  intervalSeconds: number;
  /** A unit within this distance of a friendly supply source can draw on it, metres. */
  rangeM: number;
  /** Share of a full load a unit takes on per hour (of each weapon's ammunition, of its fuel, of a supply unit's cargo). */
  refillPerHour: number;
  /** Share of a full load below which a unit reports it is running low. */
  lowLevel: number;
  /** Suppression above which a unit cannot take on supplies (a unit that is firing cannot either). */
  maxSuppression: number;
}

/** What the computer sets out to do with a side: hold its ground, or take the objectives it does not hold. */
export type AiPosture = "defence" | "attack";
export const AI_POSTURES: readonly AiPosture[] = ["defence", "attack"];

/** A doctrine: how the computer plays a side, as plain numbers (from the data package's AiDoctrine). */
export interface AiModel {
  name: string;
  posture: AiPosture;
  /** How often it reviews its units and gives orders, seconds. */
  thinkSeconds: number;
  /** A unit goes after an enemy it can see this close to its post, metres. */
  engageRadiusM: number;
  /** A unit breaks off an attack whose target is further than this from its post, metres. */
  pursuitM: number;
  /** Share of its platforms a unit needs left to go on the attack. */
  minAttackStrength: number;
  /** Suppression above which a unit stays where it is instead of attacking. */
  maxAttackSuppression: number;
  /** Share of full fuel or of any weapon's ammunition below which a unit is sent supplies. */
  resupplyLevel: number;
  /** A unit further than this from its post is sent back when it has nothing else to do, metres. */
  postToleranceM: number;
  /** Defence: units posted within this distance of an objective the enemy has taken are posted to it, to take it back, metres; 0: none are. */
  counterattackM: number;
  /** Attack: how far a unit moves forward at a time before it halts and looks again, metres. */
  boundM: number;
  /** Attack: a unit this much nearer the target than the middle of the force waits for the others, metres. */
  cohesionM: number;
}

/** The computer's memory for a side it plays. */
export interface SideAi {
  /** The doctrine it plays the side by. */
  doctrine: AiModel;
  /**
   * Where each of its units belongs, by unit id: where it stood (or was
   * headed) when the computer took it over; for a flight, where it patrols.
   */
  posts: Record<string, GeoPoint>;
  /** Tick at which it next reviews its units. */
  nextThink: number;
}

/** What a side knows about one enemy unit. */
export interface Contact {
  /** The enemy unit's id. */
  unit: string;
  /** Where it was when last seen. */
  position: GeoPoint;
  /** Simulated seconds when the side first saw it, and when it last saw it. */
  firstSeen: number;
  lastSeen: number;
  /** Seen at the latest scan. False: only its last known position is known. */
  inSight: boolean;
}

/**
 * Static inputs handed to every system beside the world. Not part of
 * `WorldState`, so it is never cloned, posted every tick or hashed.
 * A run is reproducible only with the same context.
 */
export interface SimContext {
  /** Baked terrain of the theater, or null to move in straight lines over open ground (and see over flat ground). */
  grid: TheaterGrid | null;
  /** March rates by mobility class and ground. */
  movement: MovementTable;
  /** How units spot each other. */
  detection: DetectionModel;
  /** Weapon types the units carry, by id. */
  weapons: WeaponTable;
  /** How ground fire is resolved. */
  combat: CombatModel;
  /** How flights are run. */
  air: AirModel;
  /** How ships fight. */
  naval: NavalModel;
  /** How land units and ships are resupplied. */
  supply: SupplyModel;
  /** How the computer plays a side. */
  ai: AiModel;
}

/** Go to a point, following the fastest route over the terrain. */
export interface MoveOrder {
  kind: "move";
  /** Unique within the world (`o1`, `o2`, …). */
  id: string;
  /** Where the unit was sent. */
  to: GeoPoint;
  /**
   * Planned route. `path[0]` is where the order starts; the last point is `to`,
   * or the closest reachable point when `blocked`. Planned when the order is
   * given, so it can be shown before the unit sets off.
   */
  path: GeoPoint[];
  /** True when `to` cannot be reached; the route ends at the closest point the unit can reach. */
  blocked: boolean;
  /** Index in `path` of the next point to reach. 0 until the order starts. */
  next: number;
}

/**
 * Close on an enemy unit and fight it: follow a route toward where the side
 * last saw it until within `standoff` × weapon range, then halt and fire.
 * Ends when the target is destroyed or the side loses track of it.
 */
export interface AttackOrder {
  kind: "attack";
  id: string;
  /** The enemy unit's id. */
  target: string;
  /** Where the route leads: the target's known position when the route was last planned. */
  to: GeoPoint;
  path: GeoPoint[];
  blocked: boolean;
  next: number;
  /** In range of the target: halted and firing. */
  engaged: boolean;
}

/**
 * Aircraft only: fly to a point and hold there (on station), engaging any enemy
 * that comes within reach of its weapons. It is never completed: when fuel or
 * weapons run low the flight goes home, refuels and rearms, then flies back.
 * Ends only when the player gives the flight other orders.
 */
export interface PatrolOrder {
  kind: "patrol";
  id: string;
  /** The patrol station. */
  to: GeoPoint;
  /** Straight line from where the order starts to the station. */
  path: GeoPoint[];
  /** Always false: aircraft can reach any point. */
  blocked: boolean;
  next: number;
  /** Arrived and holding over the station. */
  onStation: boolean;
}

/**
 * Ships only: sail to a point and lay mines there, at the weapon's rate, into
 * a new minefield centred where it starts laying, until it has none left.
 */
export interface LayMinesOrder {
  kind: "layMines";
  id: string;
  /** Where to lay them. */
  to: GeoPoint;
  path: GeoPoint[];
  blocked: boolean;
  next: number;
  /** The minefield it is laying, from the first mine on; null until then. */
  field: string | null;
  /** Share of a mine laid toward the next one (mines go into the field whole). */
  carry: number;
}

/**
 * Carriers with troops aboard only. A landing ship sails to the water nearest
 * a point and puts the units aboard ashore there, one after another at its
 * landing rate; each then moves on to the point. A transport helicopter
 * flight flies to the point (on land) and sets them down on it. Ends once
 * none are left aboard.
 */
export interface LandOrder {
  kind: "land";
  id: string;
  /** Where the troops are to go: normally a point on land; a ship's route ends on the water nearest it. */
  to: GeoPoint;
  path: GeoPoint[];
  blocked: boolean;
  next: number;
  /** Where the troops come ashore: the land within the naval model's `shoreRangeM` of the ship nearest `to` (for helicopters, `to` itself). Null until it arrives. */
  beach: GeoPoint | null;
  /** Tonnes landed toward the next unit (units go ashore whole). */
  carry: number;
  /** Units it has put ashore. */
  landed: number;
}

/**
 * Land units only: go to a friendly landing ship and board it. The route
 * leads to where the ship will be once its orders are done (on the water: to
 * the closest point on land), and the unit boards once within the naval
 * model's `shoreRangeM` of the ship while the ship is at a halt, at the
 * ship's landing rate. Always a unit's last order.
 */
export interface EmbarkOrder {
  kind: "embark";
  id: string;
  /** The landing ship's id. */
  ship: string;
  /** Where the route leads: where the ship was to be when the route was last planned. */
  to: GeoPoint;
  path: GeoPoint[];
  blocked: boolean;
  next: number;
  /** Tonnes of it taken aboard so far. */
  carry: number;
}

/**
 * Transport helicopter flights only: fly to a friendly land unit and take it
 * aboard. The flight follows the unit, and the unit boards once the flight is
 * over it (within the naval model's `shoreRangeM`), at the flight's landing
 * rate; it then leaves the world's unit list, its orders cleared. Ends once
 * it is aboard, or without it when it is gone or there is no room for it.
 */
export interface PickupOrder {
  kind: "pickup";
  id: string;
  /** The land unit's id. */
  troops: string;
  /** Where the flight is heading: where the unit was last tick. */
  to: GeoPoint;
  path: GeoPoint[];
  blocked: boolean;
  next: number;
  /** Tonnes of it taken aboard so far. */
  carry: number;
}

/**
 * Orders. Land units take move and attack orders and follow routes over the
 * terrain, and embark on landing ships; ships take the same orders, lay
 * mines and land troops, and follow routes over the water. Aircraft take
 * attack orders (a strike on a ground unit or a ship, or an intercept of an
 * enemy flight) and patrol orders, and fly straight lines; transport
 * helicopters also pick troops up and land them.
 */
export type Order = MoveOrder | AttackOrder | PatrolOrder | LayMinesOrder | LandOrder | EmbarkOrder | PickupOrder;

/** One kind of weapon on a platform. */
export interface WeaponMount {
  /** Id in `SimContext.weapons`. */
  weapon: string;
  /** How many each platform carries (that can fire at once). */
  count: number;
  /**
   * Shots each weapon carries when full (as the weapon's `ratePerMin` counts them).
   * Omitted: ammunition is not counted (unlimited).
   */
  load?: number;
  /** With a `load`: rounds left in the whole element for this mount. Set by `createWorld` and on rearming. */
  rounds?: number;
}

/** The platforms of one type in a unit (e.g. its 14 tanks). */
export interface ElementState {
  /** Platform id in the data package. */
  platform: string;
  name: string;
  targetClass: TargetClass;
  /** Platforms still fighting. */
  count: number;
  /** Platforms at the start. */
  initial: number;
  weapons: WeaponMount[];
  /** Land vehicles: fuel in each platform's tanks when full, tonnes. Omitted: uses none (soldiers on foot, installations, aircraft). */
  fuelT?: number;
  /** Supplies each platform carries for others when full (a truck's payload, a depot site's storage), tonnes. */
  cargoT?: number;
  /** Mine countermeasures vessels: mines each platform clears per hour in a minefield it is in. Omitted: none. */
  sweepPerHour?: number;
  /** Land platforms: weight of each, tonnes: what a landing ship has to lift. Omitted: it cannot embark. */
  weightT?: number;
  /** Landing ships: tonnes of land units (troops and vehicles) each platform carries. Omitted: none. */
  liftT?: number;
  /** Landing ships: tonnes of land units each platform puts ashore, or takes aboard, per hour. */
  landingTPerHour?: number;
}

/** A target a unit is engaging: one of its weapons had it in reach in the latest combat round (whether or not a shot came off). */
export interface FireRecord {
  target: string;
  indirect: boolean;
}

/** Where a flight is: on the ground at its base, or in the air. */
export type FlightStatus =
  /** On the ground at its base, fuelled and armed: takes off as soon as it has an order. */
  | "ready"
  /** Flying its orders. */
  | "airborne"
  /** Flying home: out of orders, low on fuel, or out of weapons. */
  | "returning"
  /** On the ground at its base, being refuelled and rearmed until `readyAt`. */
  | "turnaround";

/** Why a flight turned for home. */
export type ReturnReason = "orders" | "fuel" | "weapons";

/** An aircraft unit's flight: its base, fuel and where it is in its sortie. */
export interface FlightState {
  /** Home airfield: where it takes off, lands, refuels and rearms. */
  base: GeoPoint;
  status: FlightStatus;
  /** Speed on a mission (the slowest aircraft's cruise speed), km/h. */
  cruiseKph: number;
  /** Flying time on full tanks, seconds. */
  enduranceSeconds: number;
  /** Flying time left, seconds. */
  fuelSeconds: number;
  /** While returning: why. A flight sent home only because it ran out of orders can be given new ones; one short of fuel or weapons lands first. */
  returnReason: ReturnReason | null;
  /** While turning around: when it is ready to fly again, simulated seconds since H-hour. */
  readyAt: number;
  /** Height above the ground it flies at, metres (helicopters fly low); null: the air model's `cruiseAltitudeM`. */
  altitudeM: number | null;
}

/** A flight as given to `createWorld`: it starts on the ground at its base, fuelled and armed. */
export type FlightSpec = Pick<FlightState, "base" | "cruiseKph" | "enduranceSeconds"> & Partial<Pick<FlightState, "altitudeM">>;

/**
 * A unit: an aggregate of platforms. A land unit moves over the terrain; a
 * ship unit (`mobility` "sea": one ship or a group sailing together) moves
 * over the water; an aircraft unit (a flight, with `flight` set) flies from
 * its base; a fixed installation (no mobility and no flight, e.g. a supply
 * depot or a naval base) never moves.
 */
export interface UnitState {
  id: string;
  side: SideId;
  name: string;
  /** Where it is; for a flight on the ground, its base. */
  position: GeoPoint;
  /** How it moves: over the ground by its mobility class, or by sea; null for aircraft and fixed installations. */
  mobility: Mobility | null;
  /**
   * Top speed of the unit's slowest vehicle (or soldiers), km/h. Caps every march rate.
   * A ship unit sails at this speed: its slowest ship's cruise speed.
   */
  maxSpeedKph: number;
  /**
   * Ships: height of its main radar above the waterline (its tallest ship), metres. Its sensors look from there, and
   * it is also how high the unit shows over the horizon. Null for everything else: the detection model's observer and
   * target heights apply (and the cruise altitude in the air).
   */
  heightM: number | null;
  /** What it counts as for enemy sensors: its most visible platforms. */
  targetClass: TargetClass;
  signature: Signature;
  sensors: SensorSpec[];
  /** Its platforms, by type. Empty for a unit that does not fight (it cannot be hit either). */
  elements: ElementState[];
  /** 0–1: how much incoming fire is holding it down; slows its own fire. */
  suppression: number;
  /** Below the breakpoint: it halted, and no longer attacks or fires (it can still be ordered to move). */
  broken: boolean;
  /** Targets it is engaging (see FireRecord). */
  firing: FireRecord[];
  /** Order queue: the first order is being carried out; the rest follow in turn. Empty = holding (a flight: going home). */
  orders: Order[];
  /**
   * Not ready yet: simulated seconds since H-hour from which it carries out its
   * orders (the `arrivals` system clears it then); null once ready. Until then
   * it holds where it is (a flight stays on the ground) and boards nothing,
   * but it sees, fires back, takes on supplies and can be hit. Orders given
   * meanwhile wait in its queue.
   */
  readyAt: number | null;
  /** Aircraft only: its base, fuel and sortie. Null for land units. */
  flight: FlightState | null;
  /** Distance it can drive on full tanks (its shortest-legged vehicle), km; null when it burns no fuel moving. */
  fuelRangeKm: number | null;
  /**
   * Share of full tanks left, 0–1; null when it burns no fuel (on foot, installations; ships, whose range far exceeds
   * a theater; a flight's fuel is in `flight`).
   */
  fuel: number | null;
  /** Supplies carried for others, tonnes (a supply unit or depot); null for units that carry none. */
  cargo: number | null;
  /**
   * The supply source it is drawing on (possibly itself), or null: set at a
   * handover, kept while fighting pauses it, cleared once it is full, moves
   * off or has no source in reach.
   */
  resupplying: string | null;
  /**
   * What it has reported running short of, and how short: keyed "fuel" or
   * "ammo:<weapon id>". An entry stays until the level is back above the low
   * mark, so a unit kept going on a trickle of supplies reports it only once.
   */
  shortages: Record<string, "low" | "out">;
  /**
   * Landing ships: the land units aboard, in the order they boarded (and will
   * land). They are out of the world's unit list while aboard, so they neither
   * see, are seen, fight nor take supplies, and share the ship's fate.
   */
  embarked: UnitState[];
}

/**
 * A unit as given to `createWorld`: orders are added afterwards with commands,
 * it starts unsuppressed, a flight starts ready at its base, and weapons with
 * a load, fuel tanks and cargo start full. A landing ship may start with
 * land units aboard (`embarked`). With a `readyAt` after H-hour it starts
 * not ready (see `UnitState.readyAt`).
 */
export type UnitSpec = Omit<
  UnitState,
  | "orders"
  | "suppression"
  | "broken"
  | "firing"
  | "flight"
  | "fuelRangeKm"
  | "fuel"
  | "cargo"
  | "resupplying"
  | "shortages"
  | "heightM"
  | "embarked"
  | "readyAt"
> & {
  flight?: FlightSpec | null;
  fuelRangeKm?: number | null;
  heightM?: number | null;
  embarked?: UnitSpec[];
  readyAt?: number | null;
};

/**
 * A unit that is not in the theater yet: it arrives where it stands (a
 * flight: at its base, ready) at `arrivesAt`, with the units aboard it, and
 * is then given `orders` (see the `arrivals` system). Until then it is out of
 * play: nothing sees it, and no order can name it.
 */
export interface Reinforcement {
  /** Simulated seconds since H-hour. */
  arrivesAt: number;
  unit: UnitState;
  /** Its orders on arrival; empty: it holds where it arrives (a flight waits at its base). */
  orders: OrderSpec[];
}

/**
 * A salvo of missiles in flight, fired together by one unit at one enemy
 * unit. It homes on the target's position and enemy defences shoot at it on
 * the way; the missiles left when it arrives each get one try at the target.
 */
export interface MissileState {
  /** Unique within the world (`m1`, `m2`, …). */
  id: string;
  /** The side that fired it. */
  side: SideId;
  /** Weapon id in `SimContext.weapons`. */
  weapon: string;
  /** The unit that fired it. */
  shooter: string;
  /** The enemy unit it flies at. */
  target: string;
  position: GeoPoint;
  /** Missiles fired in the salvo. */
  fired: number;
  /** Missiles still flying. */
  count: number;
  /** Distance flown, metres: it falls short once past its weapon's maximum range. */
  flownM: number;
  /** The other side had it on a sensor in the latest tick. */
  spotted: boolean;
}

/**
 * Mines laid by one side, spread evenly over a circle. Enemy ships moving
 * through it may set them off; mine countermeasures vessels clear them.
 */
export interface MinefieldState {
  /** Unique within the world (`f1`, `f2`, …). */
  id: string;
  /** The side that laid it. Its own ships know the safe lanes and never set its mines off. */
  side: SideId;
  /** Weapon id of its mines in `SimContext.weapons`. */
  weapon: string;
  /** Centre. */
  position: GeoPoint;
  radiusM: number;
  /** Mines left. */
  mines: number;
  /** Mines laid in it in all. */
  laid: number;
  /** The other side knows where it is: one of its ships set a mine off, or found the field. */
  discovered: boolean;
  /** Share of a mine its sweepers have cleared toward the next one. */
  swept: number;
}

/**
 * An area on the ground that one side holds and the other tries to take (see
 * the `victory` system): a circle around `position`.
 */
export interface ObjectiveState {
  /** Unique within the world. */
  id: string;
  name: string;
  position: GeoPoint;
  radiusM: number;
  /** The side that controls it: the last side to have had land units in it with none of the other side's there. */
  holder: SideId;
  /** Both sides have land units in it: it stays with its holder until one of them is left. */
  contested: boolean;
}

/** How a run is decided: the attacker has to take objectives and keep them; the defender has to hold out. */
export interface VictoryRules {
  /** Objectives the attacker has to control at once. */
  needed: number;
  /** How long it has to keep controlling that many to win, seconds. */
  holdFor: number;
  /** Simulated seconds since H-hour at which the defender wins, unless the attacker has won by then. */
  timeLimit: number;
}

/** Who won a run, when, and how. */
export interface Outcome {
  winner: SideId;
  /** Simulated seconds since H-hour. */
  time: number;
  /** "held": the attacker kept the objectives it needed for long enough; "timeLimit": the defender held out until the time limit. */
  reason: "held" | "timeLimit";
}

export interface VictoryState {
  rules: VictoryRules;
  /** Since when the attacker has controlled at least `rules.needed` objectives without a break; null while it does not. */
  holdingSince: number | null;
  /** Set once the run is decided, and never changed after. */
  outcome: Outcome | null;
}

/**
 * When a phase of a side's plan starts:
 * - `at`: at a set time, seconds after H-hour;
 * - `phase`: `delay` seconds after another phase starts, or after it ends;
 * - `objectiveTaken`: `delay` seconds after the attacker comes to hold the objective.
 */
export type PhaseStart =
  | { kind: "at"; at: number }
  | { kind: "phase"; phase: string; when: "starts" | "ends"; delay: number }
  | { kind: "objectiveTaken"; objective: string; delay: number };

/** Orders a phase gives one unit when it starts. */
export interface PhaseTask {
  unit: string;
  orders: OrderSpec[];
}

/** A phase of a side's plan: orders given to its units together, when its start comes (see the `phases` system). */
export interface PhaseState {
  /** Unique within the world. */
  id: string;
  side: SideId;
  name: string;
  start: PhaseStart;
  tasks: PhaseTask[];
  /** When its start condition was first met (the delay runs from then); null until it is. */
  armedAt: number | null;
  /** Null until it has started. */
  startedAt: number | null;
  /** Null until it has ended. */
  endedAt: number | null;
  /** Units of the phase still carrying out its orders, once it has started. */
  pending: string[];
}

/** Complete simulation state. Must stay JSON-serialisable. */
export interface WorldState {
  seed: number;
  tick: number;
  /** Simulated seconds since H-hour at the start of the current tick. */
  time: number;
  /** Simulated seconds advanced by each step. */
  tickSeconds: number;
  rng: RngState;
  units: UnitState[];
  /** Units still to arrive, earliest first (in the order given for the same time). */
  reinforcements: Reinforcement[];
  /** Salvos of missiles in flight, in the order they were fired. */
  missiles: MissileState[];
  /** Minefields, in the order they were laid. */
  minefields: MinefieldState[];
  /** The areas the attacker has to take, in the order given. */
  objectives: ObjectiveState[];
  /** Both sides' plans, phase by phase, in the order given. */
  phases: PhaseState[];
  /** How the run is decided, and whether it has been; null: it is never decided (it just runs). */
  victory: VictoryState | null;
  events: SimEvent[];
  /** Number of the next order id to hand out. */
  nextOrderId: number;
  /** Number of the next missile salvo id to hand out. */
  nextMissileId: number;
  /** Number of the next minefield id to hand out. */
  nextMinefieldId: number;
  /** Each side's picture of the enemy (fog of war), in the order the units were first seen. */
  contacts: Record<SideId, Contact[]>;
  /** The computer's state for each side it plays; null for a side the player commands. */
  ai: Record<SideId, SideAi | null>;
}

/** A system reads and mutates the world for one tick. Must be deterministic. */
export type System = (world: WorldState, ctx: SimContext) => void;
