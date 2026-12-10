import { describe, expect, it } from "vitest";
import { formatSimTime, formatSpeed } from "../src/run/format";

describe("formatSimTime", () => {
  it("formats time since H-hour", () => {
    expect(formatSimTime(0)).toBe("H+00:00:00");
    expect(formatSimTime(3725)).toBe("H+01:02:05");
    expect(formatSimTime(86_400 * 2 + 3 * 3600 + 4 * 60 + 5)).toBe("H+2d 03:04:05");
  });

  it("clamps negative and drops fractions", () => {
    expect(formatSimTime(-10)).toBe("H+00:00:00");
    expect(formatSimTime(59.9)).toBe("H+00:00:59");
  });
});

describe("formatSpeed", () => {
  it("adds thousands separators", () => {
    expect(formatSpeed(3600)).toBe("3,600×");
    expect(formatSpeed(1)).toBe("1×");
  });
});
