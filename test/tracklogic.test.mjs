import { test } from 'node:test';
import assert from 'node:assert/strict';
import logic from '../entry/src/main/js/MainAbility/common/tracklogic.js';

// ---- haversine ----

test('haversine: identical points -> 0', () => {
  assert.equal(logic.haversineMeters(48.8566, 2.3522, 48.8566, 2.3522), 0);
});

test('haversine: 0.001 deg latitude ~ 111.19 m', () => {
  const d = logic.haversineMeters(0, 0, 0.001, 0);
  assert.ok(Math.abs(d - 111.195) < 0.1, `got ${d}`);
});

test('haversine: 1 deg longitude at equator ~ 111.19 km', () => {
  const d = logic.haversineMeters(0, 0, 0, 1);
  assert.ok(Math.abs(d - 111195) < 100, `got ${d}`);
});

test('haversine: longitude degrees shrink with latitude (cos 60 = 0.5)', () => {
  const equator = logic.haversineMeters(0, 0, 0, 0.01);
  const lat60 = logic.haversineMeters(60, 0, 60, 0.01);
  assert.ok(Math.abs(lat60 / equator - 0.5) < 0.01, `ratio ${lat60 / equator}`);
});

test('haversine: known city pair Paris-London ~ 343-344 km', () => {
  const d = logic.haversineMeters(48.8566, 2.3522, 51.5074, -0.1278);
  assert.ok(d > 340000 && d < 348000, `got ${d}`);
});

// ---- trip accumulation ----

// ~0.00009 deg lat ~ 10 m
const LAT_10M = 0.00008993;

test('trip: first fix sets start, no distance', () => {
  const t = logic.createTrip();
  assert.equal(logic.addFix(t, 10, 10, 5), true);
  assert.equal(t.distanceM, 0);
  assert.equal(t.displacementM, 0);
  assert.equal(t.fixCount, 1);
});

test('trip: straight walk accumulates distance ~= displacement', () => {
  const t = logic.createTrip();
  for (let i = 0; i <= 10; i++) {
    logic.addFix(t, 10 + i * LAT_10M, 10, 5);
  }
  // 10 segments of ~10 m
  assert.ok(Math.abs(t.distanceM - 100) < 1, `distance ${t.distanceM}`);
  assert.ok(Math.abs(t.displacementM - 100) < 1, `displacement ${t.displacementM}`);
});

test('trip: square walk -> distance ~400 m, displacement ~0', () => {
  const t = logic.createTrip();
  const step = LAT_10M * 10; // ~100 m
  const corners = [
    [0, 0], [step, 0], [step, step], [0, step], [0, 0]
  ];
  // at the equator so east-west legs are not shortened by cos(latitude)
  for (const [lat, lon] of corners) {
    logic.addFix(t, lat, 20 + lon, 5);
  }
  assert.ok(Math.abs(t.distanceM - 400) < 6, `distance ${t.distanceM}`);
  assert.ok(t.displacementM < 1, `displacement ${t.displacementM}`);
});

test('trip: sub-3m jitter around a fixed point does not accumulate', () => {
  const t = logic.createTrip();
  const jitter = LAT_10M / 10; // ~1 m
  logic.addFix(t, 30, 30, 5);
  for (let i = 0; i < 50; i++) {
    // bounce between two points ~1 m apart
    logic.addFix(t, 30 + (i % 2) * jitter, 30, 5);
  }
  assert.equal(t.distanceM, 0, `distance ${t.distanceM}`);
});

test('trip: slow steady movement still accumulates (anchor advances)', () => {
  const t = logic.createTrip();
  const oneM = LAT_10M / 10;
  for (let i = 0; i <= 30; i++) {
    logic.addFix(t, 40 + i * oneM, 40, 5);
  }
  // true path 30 m; thresholding may lag by < MIN_SEGMENT_M
  assert.ok(t.distanceM > 27 && t.distanceM <= 30.5, `distance ${t.distanceM}`);
  assert.ok(Math.abs(t.displacementM - 30) < 0.5, `displacement ${t.displacementM}`);
});

test('trip: inaccurate fixes are rejected, accuracy 0 (unknown) accepted', () => {
  const t = logic.createTrip();
  assert.equal(logic.addFix(t, 10, 10, 31), false);
  assert.equal(t.rejectedCount, 1);
  assert.equal(logic.addFix(t, 10, 10, 0), true);
  assert.equal(logic.addFix(t, 10 + LAT_10M, 10, 30), true);
  assert.equal(t.fixCount, 2);
});

test('trip: NaN / non-number coordinates rejected', () => {
  const t = logic.createTrip();
  assert.equal(logic.addFix(t, NaN, 10, 5), false);
  assert.equal(logic.addFix(t, undefined, 10, 5), false);
  assert.equal(t.startLat, null);
});

// ---- pricing ----

test('price: distance only — 5 km at 2/km = 10', () => {
  assert.equal(logic.computePrice(5000, 2, 0, 0, 2), 10);
});

test('price: time surcharge only — 1 every 2 min, 7 min elapsed = 3', () => {
  assert.equal(logic.computePrice(0, 0, 7 * 60000, 1, 2), 3);
});

test('price: combined distance + surcharge', () => {
  // 3.5 km * 2/km = 7, plus 0.5 every 2 min for 9 min -> 4 intervals * 0.5 = 2
  assert.equal(logic.computePrice(3500, 2, 9 * 60000, 0.5, 2), 9);
});

test('price: surcharge interval boundary — exactly 2 min counts once', () => {
  assert.equal(logic.computePrice(0, 0, 2 * 60000, 1, 2), 1);
  assert.equal(logic.computePrice(0, 0, 2 * 60000 - 1, 1, 2), 0);
});

test('price: rate set after the trip still prices recorded distance', () => {
  // simulates: tracking stopped, user then enters rate 3
  assert.equal(logic.computePrice(2000, 3, 10 * 60000, 0, 2), 6);
});

test('price: no rate and no surcharge -> 0', () => {
  assert.equal(logic.computePrice(5000, 0, 600000, 0, 2), 0);
});

test('price: result rounded to 2 decimals', () => {
  // 1234 m at 1.5/km = 1.851 -> 1.85
  assert.equal(logic.computePrice(1234, 1.5, 0, 0, 2), 1.85);
});

test('price: zero interval never divides by zero', () => {
  assert.equal(logic.computePrice(1000, 1, 600000, 5, 0), 1);
});

// ---- formatting ----

test('formatDistance', () => {
  assert.equal(logic.formatDistance(45.6), '46 m');
  assert.equal(logic.formatDistance(999.4), '999 m');
  assert.equal(logic.formatDistance(1234.5), '1.23 km');
  assert.equal(logic.formatDistance(0), '0 m');
});

test('formatElapsed', () => {
  assert.equal(logic.formatElapsed(0), '0:00');
  assert.equal(logic.formatElapsed(754000), '12:34');
  assert.equal(logic.formatElapsed(3725000), '1:02:05');
});
