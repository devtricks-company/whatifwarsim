import type { ObjectiveState, Outcome, SideId, VictoryState } from "@whatifsim/sim";
import { formatHOffset } from "./format";

const ROLE: Record<SideId, string> = { attacker: "attacker", defender: "defender" };

/** Who holds an objective, in words: "held by the attacker", "contested (held by the defender)". */
export function holderText(o: Pick<ObjectiveState, "holder" | "contested">): string {
  return o.contested ? `contested (held by the ${ROLE[o.holder]})` : `held by the ${ROLE[o.holder]}`;
}

/** The objective's label on the globe: its name over who holds it. */
export function objectiveLabel(o: Pick<ObjectiveState, "name" | "holder" | "contested">): string {
  return `${o.name}\n${holderText(o)}`;
}

/** How the run was decided, in words. */
export function outcomeText(outcome: Outcome, rules: VictoryState["rules"]): string {
  const at = formatHOffset(outcome.time);
  if (outcome.reason === "held") {
    const what = rules.needed === 1 ? "the objective it needed" : `the ${rules.needed} objectives it needed`;
    return `The attacker wins at ${at}: it held ${what} for ${duration(rules.holdFor)}.`;
  }
  return `The defender wins at ${at}: it held out until the time limit.`;
}

/**
 * Where the attacker stands while the run is undecided: how many objectives
 * it holds of those it needs, how long it has held them, and the time left.
 */
export function victoryProgress(victory: VictoryState, objectives: readonly Pick<ObjectiveState, "holder">[], time: number): string {
  const { rules, holdingSince } = victory;
  const held = objectives.filter((o) => o.holder === "attacker").length;
  const limit = `Time limit: ${formatHOffset(rules.timeLimit)} (${duration(Math.max(0, rules.timeLimit - time))} left).`;
  const needed = `${rules.needed} objective${rules.needed === 1 ? "" : "s"}`;
  if (holdingSince === null) return `The attacker holds ${held} of the ${needed} it needs. ${limit}`;
  const remaining = Math.max(0, rules.holdFor - (time - holdingSince));
  return `The attacker holds the ${needed} it needs: it wins if it keeps them ${duration(remaining)} more. ${limit}`;
}

/** "45 min", "2 h", "1 h 30 min". */
export function duration(seconds: number): string {
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
