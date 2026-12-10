import { describe, expect, it } from "vitest";
import { formatCargo, formatFuel, isFixed, resupplyText, shortage, supplyLabelSuffix } from "../src/run/supply";
import type { UnitView } from "../src/workers/protocol";

const land = (extra: Partial<UnitView> = {}) =>
  ({ id: "a", mobility: "tracked", flight: null, fuel: 1, fuelRangeKm: 450, stores: [], cargo: null, resupplying: null, ...extra }) as UnitView;
const gun = (rounds: number, full = 40) => ({ weapon: "gun", name: "Tank gun", rounds, full });

describe("supply display", () => {
  it("tells fixed installations from units that move", () => {
    expect(isFixed(land({ mobility: null }))).toBe(true);
    expect(isFixed(land())).toBe(false);
    expect(isFixed(land({ mobility: null, flight: {} as UnitView["flight"] }))).toBe(false);
  });

  it("shows fuel as a share and the distance it still takes the unit", () => {
    expect(formatFuel(land({ fuel: 0.64 }))).toBe("64%, about 288 km");
    expect(formatFuel(land({ fuel: 0.01 }))).toBe("1%, about 4.5 km");
    expect(formatFuel(land({ fuel: 0 }))).toBe("Empty");
    expect(formatFuel(land({ fuel: null, fuelRangeKm: null }))).toBeNull();
  });

  it("shows a supply unit's cargo in tonnes", () => {
    expect(formatCargo(land({ cargo: { tonnes: 80.4, capacity: 100 } }))).toBe("80 of 100 t");
    expect(formatCargo(land({ cargo: { tonnes: 2.25, capacity: 2000 } }))).toBe("2.3 of 2,000 t");
    expect(formatCargo(land({ cargo: { tonnes: 0, capacity: 100 } }))).toBe("0 of 100 t");
    expect(formatCargo(land())).toBeNull();
  });

  it("marks the worst shortage on the label, fuel before ammunition", () => {
    expect(shortage(land({ stores: [gun(40)] }), 0.25)).toBeNull();
    expect(supplyLabelSuffix(land({ stores: [gun(9)] }), 0.25)).toBe(" (low ammo)");
    expect(supplyLabelSuffix(land({ stores: [gun(9)], fuel: 0.2 }), 0.25)).toBe(" (low fuel)");
    expect(supplyLabelSuffix(land({ stores: [gun(0)], fuel: 0.2 }), 0.25)).toBe(" (out of ammo)");
    expect(supplyLabelSuffix(land({ stores: [gun(0)], fuel: 0 }), 0.25)).toBe(" (out of fuel)");
    // Weapons whose platforms are all lost do not count as out of ammunition.
    expect(supplyLabelSuffix(land({ stores: [gun(0, 0)] }), 0.25)).toBe("");
    // A flight's stores are its own business: it rearms at its base.
    expect(supplyLabelSuffix(land({ stores: [gun(0)], flight: {} as UnitView["flight"], fuel: null }), 0.25)).toBe("");
  });

  it("says where a unit is drawing supplies from", () => {
    const nameOf = (id: string) => `Unit ${id}`;
    expect(resupplyText(land({ resupplying: "s" }), nameOf)).toBe("Drawing supplies from Unit s");
    expect(resupplyText(land({ resupplying: "a" }), nameOf)).toBe("Topping up from its own cargo");
    expect(resupplyText(land(), nameOf)).toBeNull();
  });
});
