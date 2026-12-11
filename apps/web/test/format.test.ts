import { describe, expect, it } from "vitest";
import { formatHOffset, formatLatLon, formatMissiles, formatMobility, formatSimTime, formatSpeed } from "../src/run/format";
import { WEAPONS } from "../src/run/simRules";

describe("formatHOffset", () => {
  it("gives a time after H-hour to the minute", () => {
    expect(formatHOffset(0)).toBe("H+0:00");
    expect(formatHOffset(300)).toBe("H+0:05");
    expect(formatHOffset(9000)).toBe("H+2:30");
    expect(formatHOffset(36 * 3600 + 29)).toBe("H+36:00");
  });
});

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

describe("formatLatLon", () => {
  it("writes hemispheres instead of signs", () => {
    expect(formatLatLon({ lon: 25.01234, lat: 35.1 })).toBe("35.1000° N 25.0123° E");
    expect(formatLatLon({ lon: -3.5, lat: -12.25 })).toBe("12.2500° S 3.5000° W");
  });
});

describe("formatMobility", () => {
  it("names the mobility class and top speed", () => {
    expect(formatMobility("foot", 5)).toBe("On foot, up to 5 km/h");
    expect(formatMobility("tracked", 60)).toBe("Tracked, up to 60 km/h");
    expect(formatMobility(null, 2000)).toBe("Flies, up to 2,000 km/h");
    expect(formatMobility("sea", 33)).toBe("Sails at 33 km/h (18 kn), on water only");
  });
});

describe("formatMissiles", () => {
  it("describes each missile in flight a unit carries, and that land launchers fire only at a halt", () => {
    const stores = (...weapons: string[]) => weapons.map((weapon) => ({ weapon }));
    expect(formatMissiles({ stores: stores("generic-coastal-anti-ship-missile"), mobility: "wheeled" }, WEAPONS)).toEqual([
      "Generic coastal anti-ship missile: 180 km reach, 2 per launcher in a salvo, flying at about 1,010 km/h, fired only at a halt",
    ]);
    expect(formatMissiles({ stores: stores("generic-naval-gun", "generic-anti-ship-missile", "generic-sam"), mobility: "sea" }, WEAPONS)).toEqual([
      "Generic subsonic anti-ship missile: 120 km reach, 4 per ship in a salvo, flying at about 1,010 km/h",
    ]);
    expect(formatMissiles({ stores: stores("generic-tank-gun"), mobility: "tracked" }, WEAPONS)).toEqual([]);
  });
});
