/**
 * The computer opponent. A side handed to it with a `setAi` command is
 * reviewed every `thinkSeconds` by the `ai` system (src/systems/ai.ts).
 *
 * Milestone 2: a basic defence (defence.ts): hold posts, engage enemies that
 * come near, fall back when broken, keep units supplied.
 * Milestone 4: attacker and defender doctrines per role and country.
 *
 * AI decisions are issued as ordinary orders, so they are deterministic and replayable.
 */
export { reviewDefence } from "./defence";
