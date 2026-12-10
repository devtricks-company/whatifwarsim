import { beforeEach, describe, expect, it } from "vitest";
import { useScenarioStore } from "../src/state/scenarioStore";

const initial = useScenarioStore.getState();

describe("scenario store: drawing errors", () => {
  beforeEach(() => useScenarioStore.setState(initial, true));

  it("clears a drawing error once the user changes the margin", () => {
    const s = useScenarioStore.getState();
    s.startDrawing();
    s.finishDrawing({ error: "too small" });
    expect(useScenarioStore.getState().drawError).toBe("too small");
    s.setMarginKm(100);
    expect(useScenarioStore.getState().drawError).toBeNull();
  });

  it("clears a drawing error when a bake starts", () => {
    const s = useScenarioStore.getState();
    s.finishDrawing({ error: "too small" });
    s.bakeStarted();
    expect(useScenarioStore.getState().drawError).toBeNull();
  });
});
