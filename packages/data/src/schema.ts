import { z } from "zod";

// ---------------------------------------------------------------------------
// Provenance
// ---------------------------------------------------------------------------

export const Confidence = z.enum(["high", "medium", "low", "unverified"]);
export type Confidence = z.infer<typeof Confidence>;

export const Source = z.object({
  citation: z.string().min(1),
  url: z.url().optional(),
  accessed: z.iso.date().optional(),
});
export type Source = z.infer<typeof Source>;

export const ReviewStatus = z.enum(["draft", "reviewed"]);

/**
 * A number that drives combat results. Carries its own confidence and,
 * optionally, its own source (otherwise the record's `sources` apply).
 */
export function sourced<T extends z.ZodType>(value: T) {
  return z.object({ value, confidence: Confidence, source: Source.optional() });
}

/** Fields shared by every record. */
const recordMeta = {
  sources: z.array(Source).min(1),
  confidence: Confidence,
  review: ReviewStatus,
  /** True for placeholder records that do not describe a specific real system. */
  generic: z.boolean().optional(),
  notes: z.string().optional(),
};

export const Id = z.string().regex(/^[a-z0-9]+(?:[-.][a-z0-9]+)*$/, "ids must be lower-case kebab-case");
export const CountryCode = z.string().regex(/^[A-Z]{3}$/, "use an ISO 3166-1 alpha-3 code, e.g. USA");

// ---------------------------------------------------------------------------
// Classifications
// ---------------------------------------------------------------------------

export const Domain = z.enum(["land", "air", "sea", "subsurface"]);
export type Domain = z.infer<typeof Domain>;

/** What a platform counts as when something shoots at it or tries to detect it. */
export const TargetClass = z.enum([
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
]);
export type TargetClass = z.infer<typeof TargetClass>;

export const Signature = z.enum(["very-low", "low", "medium", "high", "very-high"]);

export const PlatformCategory = z.enum([
  // land
  "infantry",
  "tank",
  "ifv",
  "apc",
  "recon",
  "artillery",
  "rocket-artillery",
  "mortar",
  "air-defense",
  "radar",
  "coastal-missile",
  "engineer",
  "logistics",
  "headquarters",
  // air
  "fighter",
  "multirole",
  "attack-aircraft",
  "bomber",
  "tanker",
  "transport-aircraft",
  "awacs",
  "attack-helicopter",
  "transport-helicopter",
  "uav",
  // sea
  "aircraft-carrier",
  "destroyer",
  "frigate",
  "corvette",
  "fast-attack-craft",
  "patrol-boat",
  "amphibious-ship",
  "landing-craft",
  "mine-warfare",
  "submarine",
  "auxiliary",
]);

export const WeaponKind = z.enum([
  "small-arms",
  "machine-gun",
  "autocannon",
  "tank-gun",
  "atgm",
  /** An unguided shoulder-fired anti-tank rocket (RPG-7 and the like): short range, aimed like a gun. */
  "anti-tank-rocket",
  "mortar",
  "howitzer",
  "rocket-artillery",
  "sam",
  "aam",
  "air-to-surface",
  "anti-ship-missile",
  "cruise-missile",
  "ballistic-missile",
  "bomb",
  "naval-gun",
  "ciws",
  "torpedo",
  "mine",
]);

export const SensorKind = z.enum([
  "visual",
  "eo-ir",
  "ground-radar",
  "air-search-radar",
  "fire-control-radar",
  "surface-search-radar",
  "sonar",
  "esm",
]);
export type SensorKind = z.infer<typeof SensorKind>;

/** How a land platform moves: decides its march rate on each kind of ground (see MobilityProfile). */
export const MobilityClass = z.enum(["tracked", "wheeled", "foot"]);
export type MobilityClass = z.infer<typeof MobilityClass>;

export const Echelon = z.enum([
  "team",
  "platoon",
  "company",
  "battalion",
  "regiment",
  "brigade",
  "battery",
  "flight",
  "squadron",
  "ship",
  "task-group",
]);

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

export const Platform = z
  .object({
    id: Id,
    name: z.string().min(1),
    domain: Domain,
    category: PlatformCategory,
    targetClass: TargetClass,
    signature: Signature,
    /** Top speed; 0 for a fixed installation (a land platform with no mobility class, e.g. a supply depot). */
    maxSpeedKph: sourced(z.number().nonnegative()),
    /** Aircraft: speed on a mission (transit and patrol), well below top speed. Ships: the economical speed they sail at. */
    cruiseSpeedKph: sourced(z.number().positive()).optional(),
    /** Distance it can fly or drive on internal fuel. For aircraft, with the cruise speed, this sets how long a flight can stay up. */
    rangeKm: sourced(z.number().positive()).optional(),
    /** Land vehicles: fuel in their own tanks when full, litres (with `rangeKm`, what refuelling has to haul). */
    fuelCapacityL: sourced(z.number().positive()).optional(),
    /** Supplies it can carry for others (a supply truck's payload, a depot's storage), tonnes. */
    cargoCapacityT: sourced(z.number().positive()).optional(),
    /** Land platforms only: which march rates apply. None: a fixed installation that cannot move. */
    mobility: MobilityClass.optional(),
    /**
     * Ships only: height of its main radar above the waterline, metres. Its sensors look from there, and it is also the
     * height an enemy has to see over the horizon (a simplification: the mast shows before the hull does).
     */
    heightM: sourced(z.number().positive()).optional(),
    /**
     * Mine countermeasures vessels: mines one of them clears per hour, hunting or sweeping, in a minefield it is in
     * that its side knows of.
     */
    sweepRatePerHour: sourced(z.number().positive()).optional(),
    /** Land platforms that move: combat weight, tonnes (soldiers with their kit for a squad): what a landing ship or helicopter has to lift. */
    weightT: sourced(z.number().positive()).optional(),
    /** Landing ships and transport helicopters: tonnes of land units (troops and vehicles with their kit) one of them carries. */
    liftCapacityT: sourced(z.number().positive()).optional(),
    /**
     * Landing ships and transport helicopters: tonnes of land units one of them puts ashore, or takes aboard, per hour
     * (by landing craft or over a bow ramp; for a helicopter, troops jumping out on the ground).
     */
    landingRateTPerHour: sourced(z.number().positive()).optional(),
    /**
     * Aircraft that fly low on a mission (helicopters): height above the ground, metres. Others fly at the air model's
     * cruise altitude.
     */
    flightAltitudeM: sourced(z.number().positive()).optional(),
    crew: z.number().int().nonnegative().optional(),
    weapons: z
      .array(
        z.object({
          weaponId: Id,
          /** Weapons of this type on one platform that can fire at the same time (guns, launch rails, hardpoints in use). */
          count: z.number().int().positive(),
          /**
           * Shots each weapon carries when full, counted as `ratePerMin` counts them (rounds, bursts or
           * salvos). Aircraft rearm at their base; land units are resupplied. Omitted: not counted (unlimited).
           */
          load: z.number().int().positive().optional(),
        }),
      )
      .default([]),
    sensors: z.array(Id).default([]),
    ...recordMeta,
  })
  .refine((p) => p.domain !== "air" || (p.cruiseSpeedKph !== undefined && p.rangeKm !== undefined), {
    message: "aircraft need cruiseSpeedKph and rangeKm (they decide how far and how long a flight can go)",
    path: ["cruiseSpeedKph"],
  })
  .refine((p) => p.cruiseSpeedKph === undefined || p.cruiseSpeedKph.value <= p.maxSpeedKph.value, {
    message: "cruiseSpeedKph must be ≤ maxSpeedKph",
    path: ["cruiseSpeedKph"],
  })
  .refine((p) => (p.domain === "land" && p.mobility === undefined) === (p.maxSpeedKph.value === 0), {
    message: "a land platform with no mobility class is a fixed installation with maxSpeedKph 0; anything else moves (maxSpeedKph > 0)",
    path: ["maxSpeedKph"],
  })
  .refine((p) => (p.mobility !== "tracked" && p.mobility !== "wheeled") || (p.rangeKm !== undefined && p.fuelCapacityL !== undefined), {
    message: "land vehicles need rangeKm and fuelCapacityL (they decide how far it drives and how much fuel it takes)",
    path: ["fuelCapacityL"],
  })
  .refine((p) => p.domain === "land" || p.mobility === undefined, {
    message: "only land platforms have a mobility class",
    path: ["mobility"],
  })
  .refine((p) => p.domain !== "sea" || (p.cruiseSpeedKph !== undefined && p.heightM !== undefined), {
    message: "ships need cruiseSpeedKph and heightM (the speed they sail at, and how far over the horizon they see and are seen)",
    path: ["heightM"],
  })
  .refine((p) => p.domain === "sea" || p.heightM === undefined, {
    message: "only ships have a heightM",
    path: ["heightM"],
  })
  .refine((p) => p.domain === "sea" || p.sweepRatePerHour === undefined, {
    message: "only ships clear mines (sweepRatePerHour)",
    path: ["sweepRatePerHour"],
  })
  .refine((p) => (p.domain === "land" && p.mobility !== undefined) === (p.weightT !== undefined), {
    message: "land platforms that move need a weightT (what a landing ship has to lift), and only they have one",
    path: ["weightT"],
  })
  .refine((p) => (p.liftCapacityT === undefined) === (p.landingRateTPerHour === undefined), {
    message: "a landing ship or transport helicopter needs both liftCapacityT and landingRateTPerHour",
    path: ["landingRateTPerHour"],
  })
  .refine((p) => p.domain === "sea" || (p.domain === "air" && p.targetClass === "rotary-wing") || p.liftCapacityT === undefined, {
    message: "only ships and helicopters carry troops (liftCapacityT)",
    path: ["liftCapacityT"],
  })
  .refine((p) => p.domain === "air" || p.flightAltitudeM === undefined, {
    message: "only aircraft have a flightAltitudeM",
    path: ["flightAltitudeM"],
  })
  .refine((p) => p.domain !== "air" || p.targetClass !== "rotary-wing" || p.flightAltitudeM !== undefined, {
    message: "helicopters need a flightAltitudeM (they fly low, under radar and behind hills)",
    path: ["flightAltitudeM"],
  });
export type Platform = z.infer<typeof Platform>;

/**
 * Weapon kinds whose shots fly to the target as missiles in flight: fired in
 * salvos, they take time to arrive and can be shot down on the way.
 */
export const MISSILE_IN_FLIGHT_KINDS = ["anti-ship-missile", "cruise-missile"] as const satisfies readonly z.infer<typeof WeaponKind>[];
const inFlight = (kind: string) => (MISSILE_IN_FLIGHT_KINDS as readonly string[]).includes(kind);

export const Weapon = z
  .object({
    id: Id,
    name: z.string().min(1),
    kind: WeaponKind,
    minRangeKm: sourced(z.number().nonnegative()),
    maxRangeKm: sourced(z.number().positive()),
    /** Missiles in flight: flight speed, m/s. */
    speedMps: sourced(z.number().positive()).optional(),
    /** Missiles in flight: height it flies at above the ground or the sea, m (a sea-skimmer's few metres keep it under the radar horizon). */
    flightHeightM: sourced(z.number().positive()).optional(),
    /** Missiles in flight: how easy the missile is to detect. */
    signature: Signature.optional(),
    /** Sustained rate of fire per weapon: shots (or rounds, bursts, salvos) per minute. */
    ratePerMin: sourced(z.number().positive()),
    /**
     * Weight of one shot as `ratePerMin` counts them (one round, or a whole burst or salvo), kg, packing included:
     * what resupply has to haul. Needed for every weapon a land platform carries a counted load of.
     */
    roundWeightKg: sourced(z.number().positive()).optional(),
    /**
     * Probability of kill per shot (or per salvo; for missiles in flight, per missile that gets through) against each
     * target class it can engage. Against "missile": per shot at a missile in flight (SAMs, close-in weapons).
     */
    pk: z.partialRecord(TargetClass, sourced(z.number().min(0).max(1))),
    /** Missiles in flight: how many each platform fires together at one target. */
    salvo: z.number().int().positive().default(1),
    /**
     * Mines: width of the lane in which a passing ship sets one off, metres (twice the reach of its fuze to either
     * side). A mine is laid, never fired: its ranges do not apply, and `ratePerMin` is how many each mount lays a minute.
     */
    dangerWidthM: sourced(z.number().positive()).optional(),
    ...recordMeta,
  })
  .refine((w) => w.maxRangeKm.value >= w.minRangeKm.value, { message: "maxRangeKm must be ≥ minRangeKm", path: ["maxRangeKm"] })
  .refine((w) => Object.keys(w.pk).length > 0, { message: "pk must list at least one target class", path: ["pk"] })
  .refine((w) => !inFlight(w.kind) || (w.speedMps !== undefined && w.flightHeightM !== undefined && w.signature !== undefined), {
    message: "anti-ship and cruise missiles need speedMps, flightHeightM and signature (they fly to the target and can be shot down on the way)",
    path: ["speedMps"],
  })
  .refine((w) => inFlight(w.kind) || (w.flightHeightM === undefined && w.signature === undefined), {
    message: "only anti-ship and cruise missiles have a flightHeightM and a signature",
    path: ["flightHeightM"],
  })
  .refine((w) => (w.kind === "mine") === (w.dangerWidthM !== undefined), {
    message: "mines need a dangerWidthM (how close a ship must pass to set one off), and only mines have one",
    path: ["dangerWidthM"],
  });
export type Weapon = z.infer<typeof Weapon>;

export const Sensor = z.object({
  id: Id,
  name: z.string().min(1),
  kind: SensorKind,
  rangeKm: sourced(z.number().positive()),
  detects: z.array(TargetClass).min(1),
  ...recordMeta,
});
export type Sensor = z.infer<typeof Sensor>;

export const UnitTemplate = z.object({
  id: Id,
  name: z.string().min(1),
  echelon: Echelon,
  domain: Domain,
  /** Countries that field this organisation. Omit for generic templates. */
  countries: z.array(CountryCode).optional(),
  composition: z.array(z.object({ platformId: Id, count: z.number().int().positive() })).min(1),
  ...recordMeta,
});
export type UnitTemplate = z.infer<typeof UnitTemplate>;

/** A march rate in km/h; 0 = impassable. */
const MarchRate = sourced(z.number().nonnegative());

/**
 * March rates of one mobility class: how fast a whole unit moves (a column on a
 * road, a formation across country), not the top speed of a single vehicle.
 * Every unit is also capped by its own top speed.
 */
export const MobilityProfile = z.object({
  id: MobilityClass,
  name: z.string().min(1),
  /** On a usable road (motorway down to tertiary). Roads ignore slope; a road over water is a bridge. */
  roadKph: sourced(z.number().positive()),
  /** Off road, for each land-cover class of the baked grid. */
  terrainKph: z.object({ open: MarchRate, rough: MarchRate, forest: MarchRate, urban: MarchRate, wetland: MarchRate }),
  /** Off-road speed falls linearly with slope and reaches zero at this slope, in percent (100 % = 45°). */
  maxSlopePct: sourced(z.number().positive()),
  ...recordMeta,
});
export type MobilityProfile = z.infer<typeof MobilityProfile>;

/** A factor applied to a detection range, 0–2. */
const RangeFactor = sourced(z.number().min(0).max(2));
const Height = sourced(z.number().nonnegative());

/**
 * How units spot each other: the assumptions behind fog of war. A sensor's
 * range is scaled by the target's signature and by the cover the target is in;
 * terrain, the cover in between (forest, buildings) and the Earth's curvature
 * block the line of sight. The engine uses the record with id "standard".
 */
export const DetectionModel = z.object({
  id: Id,
  name: z.string().min(1),
  /** How often every unit looks around, seconds. */
  scanSeconds: sourced(z.number().positive()),
  /** How long a side keeps an enemy's last known position after losing sight of it, seconds. */
  memorySeconds: sourced(z.number().nonnegative()),
  /** Detection range factor by target signature (1 = the sensor's listed range). */
  signatureFactor: z.object({ "very-low": RangeFactor, low: RangeFactor, medium: RangeFactor, high: RangeFactor, "very-high": RangeFactor }),
  /** Detection range factor for a target standing in each kind of ground (cover and concealment). */
  concealmentFactor: z.object({ open: RangeFactor, rough: RangeFactor, forest: RangeFactor, urban: RangeFactor, wetland: RangeFactor }),
  /** Height of the cover in each kind of ground, metres: blocks sight lines that pass through it. */
  clutterHeightM: z.object({ open: Height, rough: Height, forest: Height, urban: Height, wetland: Height }),
  /** Eye or sensor height of a ground observer above the ground, metres. */
  observerHeightM: sourced(z.number().positive()),
  /** Height of a ground target that has to be visible, metres. */
  targetHeightM: sourced(z.number().positive()),
  ...recordMeta,
});
export type DetectionModel = z.infer<typeof DetectionModel>;

/** A multiplier, 0–1. */
const Fraction = sourced(z.number().min(0).max(1));

/**
 * How ground combat is resolved: the assumptions behind every shot. A shot's
 * kill chance is the weapon's pk against the target's class × the range
 * factor × the cover of the target's ground. Fire also suppresses: it slows a
 * unit's own fire until it recovers. The engine uses the record with id "standard".
 */
export const CombatModel = z.object({
  id: Id,
  name: z.string().min(1),
  /** How often units fire, seconds. */
  intervalSeconds: sourced(z.number().positive()),
  /**
   * Share of a direct-fire weapon's rate of fire that becomes aimed shots at the
   * enemy in a sustained fight; the rest of the time goes into finding targets,
   * moving between positions and keeping under cover.
   */
  directFireShare: Fraction,
  /** The same for artillery and mortars, which fire at known positions. */
  indirectFireShare: Fraction,
  /** Kill chance at a weapon's maximum range, as a fraction of its listed pk (falls linearly from the full pk at zero range). */
  pkAtMaxRange: Fraction,
  /** Kill-chance factor for a target in each kind of ground (cover and protection). */
  coverFactor: z.object({ open: Fraction, rough: Fraction, forest: Fraction, urban: Fraction, wetland: Fraction }),
  /** Kill-chance factor when the firing unit is on the move. */
  movingFireFactor: Fraction,
  /** Suppression added to a unit per shot it receives, divided by its platforms still fighting (suppression runs 0–1). */
  suppressionPerShot: sourced(z.number().nonnegative()),
  /** Time for suppression to halve once fire stops, seconds. */
  suppressionHalfLifeSeconds: sourced(z.number().positive()),
  /** Rate-of-fire factor for a fully suppressed unit (1 = suppression has no effect). */
  suppressedFireFactor: Fraction,
  /** Strength (share of platforms still fighting) below which a unit stops attacking. */
  breakpoint: Fraction,
  /** An attacking unit closes to this share of its weapon range against the target, then halts and fires. */
  standoff: Fraction,
  ...recordMeta,
});
export type CombatModel = z.infer<typeof CombatModel>;

/**
 * How flights are run: the assumptions behind air missions. A flight takes
 * off from its base, flies at its cruise speed and the cruise altitude, turns
 * for home when its fuel (with a reserve) or its weapons run low, and is
 * refuelled and rearmed on the ground before it can fly again. The engine uses
 * the record with id "standard".
 */
export const AirModel = z.object({
  id: Id,
  name: z.string().min(1),
  /** Height above the ground that aircraft fly their missions at, metres: decides who can see them over hills. */
  cruiseAltitudeM: sourced(z.number().positive()),
  /** Time on the ground between missions to refuel and rearm, minutes. */
  turnaroundMinutes: sourced(z.number().positive()),
  /** Fuel kept in hand beyond the flight home, as a share of it: a flight turns for home when fuel left ≤ (1 + reserve) × the time home. */
  fuelReserve: Fraction,
  /** Share of an aircraft's rate of fire that becomes aimed shots (missiles launched, bombs released). */
  airborneFireShare: Fraction,
  /** Share of a ground weapon's rate of fire against aircraft that becomes aimed shots (SAMs, guns). */
  airDefenseShare: Fraction,
  ...recordMeta,
});
export type AirModel = z.infer<typeof AirModel>;

/**
 * How ships fight: the assumptions behind naval fire, mines and landings. Ships sail on
 * water only, at their cruise speed; their sensors look from their mast
 * height, so the horizon limits what they see. The engine uses the record
 * with id "standard".
 */
export const NavalModel = z.object({
  id: Id,
  name: z.string().min(1),
  /**
   * Share of a ship's weapons' rate of fire that becomes aimed shots at ships, boats and targets ashore (fire at
   * aircraft uses the air model's air defence share instead).
   */
  fireShare: Fraction,
  /** Kill-chance factor when a ship fires under way (stabilised mounts and fire control lose little). */
  movingFireFactor: Fraction,
  /** Mines a ship lays at one point are spread evenly over a circle of this radius, km. */
  minefieldRadiusKm: sourced(z.number().positive()),
  /** Landing ships put troops ashore on, and take them aboard from, land within this distance, km (their landing craft and boats ferry them). */
  shoreRangeKm: sourced(z.number().positive()),
  ...recordMeta,
});
export type NavalModel = z.infer<typeof NavalModel>;

/**
 * How land units are kept supplied. Units carry counted ammunition and fuel;
 * firing and driving use them up. A unit near a friendly supply source (a
 * supply unit at a halt, or a depot) takes them on again, paid for by weight
 * out of the source's stock; supply units reload at depots.
 */
export const SupplyModel = z.object({
  id: Id,
  name: z.string().min(1),
  /** How often supplies are handed over, seconds. */
  intervalSeconds: sourced(z.number().positive()),
  /** Distance from a supply source within which a unit can draw on it, km. */
  resupplyRangeKm: sourced(z.number().positive()),
  /** Time to fill a unit up from empty (ammunition and fuel at once; a supply unit's cargo at a depot), minutes. */
  fullRefillMinutes: sourced(z.number().positive()),
  /** Share of a full load below which a unit reports it is running low. */
  lowLevel: Fraction,
  /** Suppression above which a unit is too busy under fire to take on supplies (a unit that is firing cannot either). */
  maxSuppression: Fraction,
  /** Weight of a litre of vehicle fuel, kg (diesel is about 0.84). */
  fuelDensityKgPerL: sourced(z.number().positive()),
  ...recordMeta,
});
export type SupplyModel = z.infer<typeof SupplyModel>;

/** What the computer sets out to do with a side: hold its ground, or take the objectives it does not hold. */
export const AiPosture = z.enum(["defence", "attack"]);
export type AiPosture = z.infer<typeof AiPosture>;

/**
 * A doctrine: how the computer plays a side. Both postures share the basics:
 * each unit holds a post, engages enemies that come near it, falls back when
 * broken, and supply units keep the others going. In defence, units near an
 * objective the enemy has taken may counterattack it; on the attack, the
 * force advances by bounds on the objectives its side does not hold.
 */
export const AiDoctrine = z
  .object({
    id: Id,
    name: z.string().min(1),
    posture: AiPosture,
    /** One sentence on how it plays, shown where the doctrine is chosen. */
    summary: z.string().min(1),
    /** How often the computer reviews its units and gives orders, seconds. */
    thinkSeconds: sourced(z.number().positive()),
    /** A unit goes after an enemy it can see this close to its post, km. */
    engageRadiusKm: sourced(z.number().positive()),
    /** A unit breaks off an attack whose target is further than this from its post, km. */
    pursuitKm: sourced(z.number().positive()),
    /** Share of its platforms a unit needs left to go on the attack. */
    minAttackStrength: Fraction,
    /** Suppression above which a unit stays where it is instead of attacking. */
    maxAttackSuppression: Fraction,
    /** Share of full fuel or of any weapon's ammunition below which a unit is sent supplies. */
    resupplyLevel: Fraction,
    /** A unit further than this from its post is sent back to it when it has nothing else to do, km. */
    postToleranceKm: sourced(z.number().positive()),
    /** Defence only: units posted within this distance of an objective the enemy has taken go to take it back, km; 0: none do. */
    counterattackKm: sourced(z.number().nonnegative()).optional(),
    /** Attack only: how far a unit moves forward at a time before it halts and looks again, km. */
    boundKm: sourced(z.number().positive()).optional(),
    /** Attack only: a unit this much nearer the target than the middle of the force waits for the others, km. */
    cohesionKm: sourced(z.number().nonnegative()).optional(),
    ...recordMeta,
  })
  .refine((d) => d.pursuitKm.value >= d.engageRadiusKm.value, { message: "pursuitKm must be ≥ engageRadiusKm", path: ["pursuitKm"] })
  .superRefine((d, ctx) => {
    const attack = d.posture === "attack";
    const needs = attack ? (["boundKm", "cohesionKm"] as const) : (["counterattackKm"] as const);
    const forbids = attack ? (["counterattackKm"] as const) : (["boundKm", "cohesionKm"] as const);
    for (const k of needs) if (d[k] === undefined) ctx.addIssue({ code: "custom", message: `a doctrine in ${d.posture} needs ${k}`, path: [k] });
    for (const k of forbids) if (d[k] !== undefined) ctx.addIssue({ code: "custom", message: `${k} is only for doctrines in ${attack ? "defence" : "attack"}`, path: [k] });
  });
export type AiDoctrine = z.infer<typeof AiDoctrine>;

export const CountryInventory = z.object({
  country: CountryCode,
  name: z.string().min(1),
  /** Year the inventory figures describe. */
  asOf: z.number().int().min(1900).max(2100),
  entries: z.array(z.object({ platformId: Id, count: sourced(z.number().int().nonnegative()) })),
  /**
   * Platforms the country fields in any number, not counted: support that public counts of equipment leave out
   * (supply trucks, depot sites, naval base berths).
   */
  unlimited: z.array(Id).default([]),
  ...recordMeta,
});
export type CountryInventory = z.infer<typeof CountryInventory>;
