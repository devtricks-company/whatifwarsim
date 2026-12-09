import { describe, expect, it } from "vitest";
import { chance, createRng, nextFloat, nextInt } from "../src";

describe("rng", () => {
  it("produces the same sequence for the same seed", () => {
    const a = createRng(1234);
    const b = createRng(1234);
    for (let i = 0; i < 1000; i++) expect(nextFloat(a)).toBe(nextFloat(b));
  });

  it("produces different sequences for nearby seeds", () => {
    const a = createRng(1);
    const b = createRng(2);
    const same = Array.from({ length: 100 }, () => nextFloat(a) === nextFloat(b)).filter(Boolean).length;
    expect(same).toBe(0);
  });

  it("stays in range and is roughly uniform", () => {
    const s = createRng(99);
    let sum = 0;
    const n = 100_000;
    for (let i = 0; i < n; i++) {
      const x = nextFloat(s);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      sum += x;
    }
    expect(sum / n).toBeGreaterThan(0.49);
    expect(sum / n).toBeLessThan(0.51);
  });

  it("nextInt stays within bounds and hits every value", () => {
    const s = createRng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 10_000; i++) {
      const v = nextInt(s, 6);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(6);
      seen.add(v);
    }
    expect(seen.size).toBe(6);
  });

  it("chance matches its probability over many trials", () => {
    const s = createRng(2024);
    const n = 50_000;
    let hits = 0;
    for (let i = 0; i < n; i++) if (chance(s, 0.3)) hits++;
    expect(hits / n).toBeGreaterThan(0.29);
    expect(hits / n).toBeLessThan(0.31);
  });
});
