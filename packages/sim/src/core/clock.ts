/**
 * Wall-clock → tick scheduling for live play.
 *
 * Wall-clock time only decides *how many* fixed ticks run, never what happens
 * inside them, so pausing or changing speed cannot change a run's outcome.
 */

export interface TickBudgetInput {
  /** Simulated seconds left over from the previous call (always < tickSeconds). */
  carrySeconds: number;
  /** Wall-clock milliseconds since the previous call. */
  elapsedMs: number;
  /** Simulated seconds per wall-clock second (1 = real time). */
  speed: number;
  /** Simulated seconds per tick (`world.tickSeconds`). */
  tickSeconds: number;
  /** Most ticks to run in one call. A larger backlog is dropped (the run slows down instead of freezing). */
  maxTicks: number;
}

export interface TickBudget {
  ticks: number;
  carrySeconds: number;
}

export function ticksDue({ carrySeconds, elapsedMs, speed, tickSeconds, maxTicks }: TickBudgetInput): TickBudget {
  if (!(tickSeconds > 0)) throw new Error("tickSeconds must be positive");
  const simSeconds = Math.max(0, carrySeconds) + (Math.max(0, elapsedMs) / 1000) * Math.max(0, speed);
  const due = Math.floor(simSeconds / tickSeconds);
  if (due > maxTicks) return { ticks: Math.max(0, maxTicks), carrySeconds: 0 };
  return { ticks: due, carrySeconds: Math.max(0, simSeconds - due * tickSeconds) };
}
