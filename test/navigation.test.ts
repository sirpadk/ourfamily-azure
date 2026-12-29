import test from "node:test";
import assert from "node:assert/strict";
import { geoOrthographic } from "d3-geo";
import {
  beginTreePinch,
  rotateGlobe,
  wheelAction,
  zoomGlobe,
} from "../web/navigation.ts";
import { span, density, matches, shiftPeriod } from "../web/periods.ts";

test("swipes, mouse wheel ticks and trackpad pinches use distinct gestures", () => {
  const swipe = {
    deltaX: 7,
    deltaY: -4,
    ctrlKey: false,
    metaKey: false,
    deltaMode: 0,
  };
  assert.deepEqual(wheelAction(swipe), { dx: -7, dy: 4 });
  assert(wheelAction({ ...swipe, ctrlKey: true }).factor! > 1);
  assert(wheelAction({ ...swipe, deltaX: 0, deltaY: 120 }).factor! < 1);
  assert(wheelAction({ ...swipe, deltaX: 0, deltaMode: 1 }).factor! > 1);
  const p = rotateGlobe({ lng: 179, lat: 80, k: 1 }, 200, -40, 60);
  assert(p.lng < 0 && p.lat === 90);
});
test("pinching keeps the place under the cursor at different latitudes and across the antimeridian", () => {
  for (const lat of [-63, 0, 42, 67])
    for (const lng of [-178, 30, 171]) {
      const camera = { lng, lat, k: 1 };
      const map = ({ lng, lat, k }: typeof camera) =>
        geoOrthographic()
          .rotate([-lng, -lat])
          .translate([0, 0])
          .scale(340 * k);
      const xy: [number, number] = [84, -43];
      const place = map(camera).invert!(xy)!;
      const zoomed = zoomGlobe(camera, 340, 1.6, ...xy);
      const [x, y] = map(zoomed)(place)!;
      assert(Math.hypot(x - xy[0], y - xy[1]) < 0.001);
      const back = zoomGlobe(zoomed, 340 * zoomed.k, 1 / 1.6, ...xy);
      assert(
        Math.abs(back.lat - lat) < 0.001 && Math.abs(back.lng - lng) < 0.001,
      );
    }
});
test("a period overlaps years, candidate dates stay discrete, and one record counts once per bin", () => {
  const candidates = span({
    when: {
      original: "1900 or 1902",
      normalized: { kind: "alternatives", dates: ["1900", "1902"] },
    },
  });
  const period = span({ year: 1900, endYear: 1902 });
  const open = span({
    when: {
      original: "before 1900",
      normalized: { kind: "before", date: "1900" },
    },
  });
  const noDate = span({ when: { original: "unknown" } });
  const series = [period, candidates, noDate, open];
  assert.deepEqual(
    density(series, 3)?.bins.map((b) => b.count),
    [2, 1, 2],
  );
  assert.equal(density(series, 1)?.peak, 2);
  assert.equal(density([open, noDate], 10), null);
  assert(matches(open, "Open dates"));
  assert(matches(noDate, "Undated"));
  assert.equal(
    series.filter((v) => matches(v, { start: 1901, end: 1901 })).length,
    1,
  );
  assert.equal(series.filter((v) => matches(v, "all")).length, 4);
  assert.equal(density([span({ year: 1880 })], 15)?.bins.length, 1);
});
test("moving the time window preserves its size at either boundary", () => {
  const domain = { start: 1830, end: 2022 };
  const window = { start: 1920, end: 1940 };
  assert.deepEqual(shiftPeriod(window, 1000, domain), {
    start: 2002,
    end: 2022,
  });
  assert.deepEqual(shiftPeriod(window, -1000, domain), {
    start: 1830,
    end: 1850,
  });
});

test("two fingers can pan perpendicular to their span without zooming", () => {
  const start = { x: 195, y: 333, k: 0.5 };
  const move = beginTreePinch(
    start,
    [145, 407],
    [245, 407],
    { left: 0, top: 100 },
    true,
  );
  move([145, 467], [245, 407]);
  assert.deepEqual(move([145, 467], [245, 467]), { ...start, y: 393 });
});

test("a moving pinch keeps the midpoint anchored in a scrolled viewport", () => {
  const move = beginTreePinch(
    { x: 50, y: 40, k: 0.5 },
    [110, 160],
    [210, 160],
    { left: 10, top: 60 },
    true,
  );
  // Midpoint in the chart moves from (150, 100) to (180, 160).
  const end = move([90, 220], [290, 220]);
  assert.deepEqual(end, { x: -20, y: 40, k: 1 });
  assert.deepEqual(move([210, 160], [110, 160]), { x: 50, y: 40, k: 0.5 });
});

test("fan and classic tree still pan at both zoom limits", () => {
  for (const fan of [true, false]) {
    for (const k of fan ? [0.08, 8] : [0.18, 3]) {
      const move = beginTreePinch(
        { x: 100, y: 100, k },
        [50, 100],
        [150, 100],
        { left: 0, top: 0 },
        fan,
      );
      const half = k > 1 ? 80 : 0;
      assert.deepEqual(move([120 - half, 110], [120 + half, 110]), {
        x: 120,
        y: 110,
        k,
      });
    }
  }
});

test("a large classic tree can pinch from and back to its fitted overview", () => {
  const pinch = beginTreePinch(
    { x: 50, y: 0, k: 0.06 },
    [0, 0],
    [100, 0],
    { left: 0, top: 0 },
    false,
    0.06,
  );
  assert.equal(pinch([0, 0], [150, 0]).k, 0.09);
  assert.equal(pinch([0, 0], [30, 0]).k, 0.06);
});
