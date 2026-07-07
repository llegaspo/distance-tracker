/*
 * Core trip math for the distance tracker.
 * Pure functions only — no @system.* imports — so the same file runs on the
 * watch and under Node for the test suite.
 *
 * Lite wearable JS supports only a subset of ES6 (let/const, arrow functions,
 * template strings, default params). No Promise, no spread, no Map/Set.
 */

var EARTH_RADIUS_M = 6371008.8;

/* Fixes reported less accurate than this are ignored (accuracy 0 = unknown,
 * which lite wearable chips report when they can't estimate — accept those). */
var MAX_ACCURACY_M = 30;

/* A movement segment shorter than this is treated as GPS jitter and not
 * accumulated, but we keep the anchor point so real slow movement still adds
 * up once it crosses the threshold. */
var MIN_SEGMENT_M = 3;

function toRad(deg) {
  return deg * Math.PI / 180;
}

/* Great-circle distance between two WGS84 points, in meters. */
function haversineMeters(lat1, lon1, lat2, lon2) {
  var dLat = toRad(lat2 - lat1);
  var dLon = toRad(lon2 - lon1);
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/* A trip accumulates path distance and tracks displacement from its start. */
function createTrip() {
  return {
    startLat: null,
    startLon: null,
    lastLat: null,
    lastLon: null,
    distanceM: 0,
    displacementM: 0,
    fixCount: 0,
    rejectedCount: 0
  };
}

/*
 * Feed one GPS fix into the trip. Returns true if the fix was accepted.
 * accuracy: meters, 0 when the chip cannot estimate it.
 */
function addFix(trip, lat, lon, accuracy) {
  if (typeof lat !== 'number' || typeof lon !== 'number' ||
      isNaN(lat) || isNaN(lon)) {
    trip.rejectedCount = trip.rejectedCount + 1;
    return false;
  }
  if (typeof accuracy === 'number' && accuracy > MAX_ACCURACY_M) {
    trip.rejectedCount = trip.rejectedCount + 1;
    return false;
  }

  if (trip.startLat === null) {
    trip.startLat = lat;
    trip.startLon = lon;
    trip.lastLat = lat;
    trip.lastLon = lon;
    trip.fixCount = 1;
    return true;
  }

  var segment = haversineMeters(trip.lastLat, trip.lastLon, lat, lon);
  if (segment >= MIN_SEGMENT_M) {
    trip.distanceM = trip.distanceM + segment;
    trip.lastLat = lat;
    trip.lastLon = lon;
  }
  trip.displacementM = haversineMeters(trip.startLat, trip.startLon, lat, lon);
  trip.fixCount = trip.fixCount + 1;
  return true;
}

/*
 * Fare = ratePerKm * km  +  timeSurcharge * floor(elapsedMinutes / intervalMinutes)
 * Any pricing input that is missing/zero simply contributes nothing, so the
 * price can be set before, during, or only after a trip.
 */
function computePrice(distanceM, ratePerKm, elapsedMs, surchargeAmount, surchargeIntervalMin) {
  var total = 0;
  if (typeof ratePerKm === 'number' && ratePerKm > 0 && distanceM > 0) {
    total = total + ratePerKm * (distanceM / 1000);
  }
  if (typeof surchargeAmount === 'number' && surchargeAmount > 0 &&
      typeof surchargeIntervalMin === 'number' && surchargeIntervalMin > 0 &&
      elapsedMs > 0) {
    var intervals = Math.floor(elapsedMs / (surchargeIntervalMin * 60000));
    total = total + surchargeAmount * intervals;
  }
  return Math.round(total * 100) / 100;
}

/* 1234.5m -> "1.23 km", 45.6m -> "46 m" */
function formatDistance(meters) {
  if (meters >= 1000) {
    return (Math.round(meters / 10) / 100) + ' km';
  }
  return Math.round(meters) + ' m';
}

/* 754000ms -> "12:34" ; 3725000ms -> "1:02:05" */
function formatElapsed(ms) {
  var totalSec = Math.floor(ms / 1000);
  var h = Math.floor(totalSec / 3600);
  var m = Math.floor((totalSec % 3600) / 60);
  var s = totalSec % 60;
  var mm = (m < 10 ? '0' : '') + m;
  var ss = (s < 10 ? '0' : '') + s;
  if (h > 0) {
    return h + ':' + mm + ':' + ss;
  }
  return m + ':' + ss;
}

export default {
  haversineMeters: haversineMeters,
  createTrip: createTrip,
  addFix: addFix,
  computePrice: computePrice,
  formatDistance: formatDistance,
  formatElapsed: formatElapsed,
  MAX_ACCURACY_M: MAX_ACCURACY_M,
  MIN_SEGMENT_M: MIN_SEGMENT_M
};
