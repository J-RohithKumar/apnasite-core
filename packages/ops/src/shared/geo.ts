export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface Geofence extends GeoPoint {
  radiusM: number;
  maxAccuracyM: number;
  driftToleranceM: number;
}

export interface AttendanceFix extends GeoPoint {
  accuracyM?: number | null;
}

export type GeofenceCheck =
  | { ok: true; distanceM: number }
  | {
      ok: false;
      code: "INVALID_FIX" | "ACCURACY_TOO_LOW" | "OUTSIDE_GEOFENCE";
      distanceM: number | null;
      message: string;
    };

const EARTH_RADIUS_M = 6_371_000;

/** Mirror of app.haversine_m(). */
export function haversineM(a: GeoPoint, b: GeoPoint): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;

  return EARTH_RADIUS_M * 2 * Math.asin(Math.sqrt(h));
}

function isValidFix(fix: AttendanceFix): boolean {
  return (
    Number.isFinite(fix.latitude) &&
    Number.isFinite(fix.longitude) &&
    fix.latitude >= -90 &&
    fix.latitude <= 90 &&
    fix.longitude >= -180 &&
    fix.longitude <= 180
  );
}

/**
 * Client-side pre-flight only. The database repeats this check, so a tampered
 * browser cannot bypass the geofence.
 */
export function evaluateGeofence(fix: AttendanceFix, geofence: Geofence): GeofenceCheck {
  if (!isValidFix(fix)) {
    return { ok: false, code: "INVALID_FIX", distanceM: null, message: "Location is unavailable." };
  }

  if (
    fix.accuracyM != null &&
    (!Number.isFinite(fix.accuracyM) || fix.accuracyM > geofence.maxAccuracyM)
  ) {
    return {
      ok: false,
      code: "ACCURACY_TOO_LOW",
      distanceM: null,
      message: `GPS accuracy is too low (${Math.round(fix.accuracyM ?? 0)} m). Move near a window and retry.`,
    };
  }

  const distanceM = Math.round(haversineM(fix, geofence));
  const allowed = geofence.radiusM + geofence.driftToleranceM;

  if (distanceM > allowed) {
    return {
      ok: false,
      code: "OUTSIDE_GEOFENCE",
      distanceM,
      message: `You are ${distanceM} m from the outlet (allowed ${geofence.radiusM} m).`,
    };
  }

  return { ok: true, distanceM };
}
