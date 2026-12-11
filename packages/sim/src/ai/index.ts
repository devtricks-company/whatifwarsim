/**
 * The computer player. A side handed to it with a `setAi` command, with a
 * doctrine, is reviewed every `thinkSeconds` by the `ai` system
 * (src/systems/ai.ts).
 *
 * review.ts: the review, shared by both postures: hold posts, engage enemies
 * that come near, fall back when broken, keep units supplied. In defence it
 * may also counterattack lost objectives; on the attack (attack.ts) it goes
 * after the objectives its side does not hold, a bound at a time.
 *
 * Its decisions are issued as ordinary orders, so they are deterministic and replayable.
 */
export { reviewSide } from "./review";
export { isArtillery, isManoeuvre, planAttack, type AttackPlan } from "./attack";
