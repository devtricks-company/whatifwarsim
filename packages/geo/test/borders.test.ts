import { describe, expect, it } from "vitest";
import { decodeCountryBorders } from "../src";
import { encodeTile, TEST_EXTENT } from "./mvtEncode";

const HALF = TEST_EXTENT / 2;

describe("decodeCountryBorders", () => {
  it("keeps land borders between countries, in tile units, and marks disputed ones", () => {
    const bytes = encodeTile({
      boundary: [
        { type: 2, cls: "", props: { admin_level: 2, maritime: 0, disputed: 0 }, parts: [[[0, HALF], [TEST_EXTENT, HALF]]] },
        { type: 2, cls: "", props: { admin_level: 2, maritime: 0, disputed: 1 }, parts: [[[HALF, 0], [HALF, TEST_EXTENT]]] },
        { type: 2, cls: "", props: { admin_level: 2, maritime: 1, disputed: 0 }, parts: [[[0, 0], [10, 10]]] },
        { type: 2, cls: "", props: { admin_level: 4, maritime: 0, disputed: 0 }, parts: [[[0, 0], [20, 20]]] },
      ],
      water: [{ type: 3, cls: "ocean", parts: [[[0, 0], [TEST_EXTENT, 0], [TEST_EXTENT, TEST_EXTENT], [0, TEST_EXTENT]]] }],
    });
    expect(decodeCountryBorders(bytes)).toEqual([
      { disputed: false, points: [0, 0.5, 1, 0.5] },
      { disputed: true, points: [0.5, 0, 0.5, 1] },
    ]);
  });

  it("finds nothing in a tile without a boundary layer", () => {
    expect(decodeCountryBorders(encodeTile({ water: [] }))).toEqual([]);
    expect(decodeCountryBorders(new Uint8Array())).toEqual([]);
  });
});
