import { describe, expect, it } from "vitest";
import { evaluateGeofence, haversineM, type Geofence } from "./geo";

const BENGALURU = { latitude: 12.9716, longitude: 77.5946 };

const GEOFENCE: Geofence = {
  ...BENGALURU,
  radiusM: 150,
  maxAccuracyM: 80,
  driftToleranceM: 40,
};

describe("haversineM", () => {
  it("returns zero for the same point", () => {
    expect(haversineM(BENGALURU, BENGALURU)).toBe(0);
  });

  it("matches one degree of latitude", () => {
    expect(haversineM({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })).toBeCloseTo(
      111194.93,
      0,
    );
  });

  it("is symmetric", () => {
    const a = { latitude: 12.9716, longitude: 77.5946 };
    const b = { latitude: 12.9352, longitude: 77.6245 };

    expect(haversineM(a, b)).toBeCloseTo(haversineM(b, a), 6);
  });
});

describe("evaluateGeofence", () => {
  it("accepts a fix inside the radius", () => {
    expect(evaluateGeofence({ ...BENGALURU, accuracyM: 10 }, GEOFENCE)).toEqual({
      ok: true,
      distanceM: 0,
    });
  });

  it("accepts a fix inside the radius plus drift tolerance", () => {
    // ~167 m north, outside the 150 m radius but inside 150 + 40.
    const check = evaluateGeofence(
      { latitude: 12.9731, longitude: 77.5946, accuracyM: 15 },
      GEOFENCE,
    );

    expect(check.ok).toBe(true);
    if (check.ok) expect(check.distanceM).toBeGreaterThan(150);
  });

  it("rejects a fix outside the radius plus drift tolerance", () => {
    const check = evaluateGeofence(
      { latitude: 12.98, longitude: 77.5946, accuracyM: 10 },
      GEOFENCE,
    );

    expect(check.ok).toBe(false);
    if (!check.ok) {
      expect(check.code).toBe("OUTSIDE_GEOFENCE");
      expect(check.distanceM).toBeGreaterThan(900);
    }
  });

  it("rejects a fix with poor GPS accuracy", () => {
    const check = evaluateGeofence({ ...BENGALURU, accuracyM: 100 }, GEOFENCE);

    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.code).toBe("ACCURACY_TOO_LOW");
  });

  it("accepts a fix with unknown accuracy", () => {
    expect(evaluateGeofence({ ...BENGALURU, accuracyM: null }, GEOFENCE).ok).toBe(true);
  });

  it("rejects invalid coordinates", () => {
    const check = evaluateGeofence({ latitude: 100, longitude: 77.5946 }, GEOFENCE);

    expect(check.ok).toBe(false);
    if (!check.ok) {
      expect(check.code).toBe("INVALID_FIX");
      expect(check.distanceM).toBeNull();
    }
  });
});
