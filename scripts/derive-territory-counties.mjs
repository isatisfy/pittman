/**
 * ─────────────────────────────────────────────────────────────────────────────
 * DERIVE TERRITORY → COUNTY ASSIGNMENTS FROM THE LEGACY MAP
 * ─────────────────────────────────────────────────────────────────────────────
 *   npm run derive:counties
 *
 * Reads scripts/reference/legacy-territory-map.png — the territory map from the
 * WordPress site — and works out which territory each county belonged to, so
 * the new SVG map can reproduce the company's real boundaries instead of
 * approximating them with straight lines of latitude.
 *
 * WHY THIS EXISTS
 * The first pass cut the three split states along lat/lon lines. That is close
 * but wrong in the places it matters: Columbia, SC sits at 34.0007°N, so a cut
 * at 34°N put the state capital in the wrong manager's territory by seven
 * hundredths of a degree. The legacy map's splits follow county lines, and the
 * company has presumably been quoting those boundaries to customers for years,
 * so the map should say what they say.
 *
 * HOW IT WORKS
 *  1. Georeference. The legacy map has 15 yellow city markers on it. Their
 *     real coordinates are known, and their pixel positions were measured by
 *     blob detection, which gives 15 control points. Fit lon/lat → pixel, and
 *     report the residuals so a bad fit is visible rather than silent.
 *  2. Sample. For each of the 749 counties in the eight states, take points
 *     inside the county, convert them to pixels, and read the colour.
 *  3. Vote. Pixels that are not one of the five territory fills — borders,
 *     labels, city markers, anti-aliasing between two fills — are discarded.
 *     The rest are a majority vote, and the margin is reported.
 *
 * Output: src/data/territory-counties.json, which generate-territory-map.mjs
 * reads. Nothing here runs at build time.
 *
 * READING THE OUTPUT
 * `confidence` is the winning share of classifiable samples. Anything under
 * 0.9 is listed at the end for review: usually a county the legacy map drew a
 * boundary straight through, which is worth a human glance. The low-confidence
 * list is the honest part of this script — a georeferenced colour sample is
 * evidence, not gospel.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

import sharp from 'sharp';
import { feature } from 'topojson-client';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const MAP_PNG = join(here, 'reference', 'legacy-territory-map.png');
const OUT = join(root, 'src', 'data', 'territory-counties.json');

/* ── Control points ─────────────────────────────────────────────────────────
 * Pixel positions are the centres of the yellow city markers on the legacy
 * PNG, found by connected-component detection on the marker colour (#fff208)
 * rather than by eye. Birmingham is a star rather than a square — it is the
 * head office — so its centroid is a shade less exact than the others.
 * City coordinates are the standard municipal centroids.
 */
const CONTROL = [
  { city: 'Richmond, VA',     lon: -77.4360, lat: 37.5407, px: 650, py: 113 },
  { city: 'Raleigh, NC',      lon: -78.6382, lat: 35.7796, px: 611, py: 231 },
  { city: 'Nashville, TN',    lon: -86.7816, lat: 36.1627, px: 222, py: 259 },
  { city: 'Charlotte, NC',    lon: -80.8431, lat: 35.2271, px: 511, py: 285 },
  { city: 'Memphis, TN',      lon: -90.0490, lat: 35.1495, px:  78, py: 333 },
  { city: 'Columbia, SC',     lon: -81.0348, lat: 34.0007, px: 511, py: 362 },
  { city: 'Atlanta, GA',      lon: -84.3880, lat: 33.7490, px: 354, py: 397 },
  { city: 'Birmingham, AL',   lon: -86.8104, lat: 33.5186, px: 236, py: 421 },
  { city: 'Montgomery, AL',   lon: -86.3000, lat: 32.3668, px: 270, py: 496 },
  { city: 'Jackson, MS',      lon: -90.1848, lat: 32.2988, px:  75, py: 509 },
  { city: 'Jacksonville, FL', lon: -81.6557, lat: 30.3322, px: 511, py: 593 },
  { city: 'Tallahassee, FL',  lon: -84.2807, lat: 30.4383, px: 377, py: 604 },
  { city: 'Mobile, AL',       lon: -88.0399, lat: 30.6954, px: 188, py: 606 },
  { city: 'Tampa, FL',        lon: -82.4572, lat: 27.9506, px: 491, py: 751 },
  { city: 'Miami, FL',        lon: -80.1918, lat: 25.7617, px: 627, py: 868 },
];

/* ── The legacy palette ─────────────────────────────────────────────────────
 * Measured off the PNG, not guessed. The ids match TERRITORIES in
 * generate-territory-map.mjs, which is the join between this file and the map.
 */
const PALETTE = [
  {
    id: 'va-nc-nsc',
    hex: '#59a5d6',
    note: 'light blue — VA / NC / northern SC',
    name: 'Virginia / North Carolina / Northern South Carolina',
  },
  {
    id: 'al-sms-nwfl',
    hex: '#ae0940',
    note: 'crimson — AL / southern MS / NW FL',
    name: 'Alabama / Southern Mississippi / Florida Panhandle',
  },
  {
    id: 'ga-ssc',
    hex: '#001441',
    note: 'navy — GA / southern SC',
    name: 'Georgia / Southern South Carolina',
  },
  {
    id: 'fl-pr',
    hex: '#0a533e',
    note: 'green — FL peninsula / Puerto Rico',
    name: 'Florida / Puerto Rico',
  },
  {
    id: 'tn-nms',
    hex: '#f7941d',
    note: 'orange — TN / northern MS',
    name: 'Tennessee / Northern Mississippi',
  },
];

/** How far a pixel may sit from a palette colour and still count as that fill. */
const COLOUR_TOLERANCE = 46;
/** Samples nearer than this to the county's own outline do not vote. */
const EDGE_MARGIN = 1.5;
/** A sample must have this many pixels of unbroken colour around it to count. */
const SOLID_RADIUS = 3;
/** Flagged for review below this winning share of classifiable samples. */
const REVIEW_BELOW = 0.9;

const STATES = {
  '01': 'AL', '12': 'FL', '13': 'GA', '28': 'MS',
  '37': 'NC', '45': 'SC', '47': 'TN', '51': 'VA',
};

/**
 * Five of the eight states are not split at all — the legacy map draws each of
 * them in a single colour, and only Mississippi, South Carolina and Florida
 * have a boundary running through them.
 *
 * That is a fact about the territories, so it is asserted rather than
 * rediscovered. It settles the cases where sampling cannot: Bristol, Virginia
 * is thirteen square miles pressed against the Tennessee line, so on an 869px
 * raster it reads as Tennessee orange, and Falls Church and Norfolk are small
 * enough that the map's own labels cover them. Every one of those is in a
 * state that only has one answer.
 *
 * The script also CHECKS this: a sampled county that disagrees with its state
 * is reported, so if the company ever splits one of these the next run says so
 * instead of quietly overriding the evidence.
 */
const WHOLE_STATES = {
  AL: 'al-sms-nwfl',
  GA: 'ga-ssc',
  NC: 'va-nc-nsc',
  TN: 'tn-nms',
  VA: 'va-nc-nsc',
};

const rgb = (hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const TARGETS = PALETTE.map((p) => ({ ...p, rgb: rgb(p.hex) }));

/* ── Least squares ─────────────────────────────────────────────────────────── */

/** Gaussian elimination with partial pivoting. Small systems, so this is fine. */
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) throw new Error('singular system in the transform fit');
    [M[col], M[pivot]] = [M[pivot], M[col]];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Fit coefficients so that basis(lon,lat)·c ≈ value, over all control points. */
function fitOne(basis, values) {
  const rows = CONTROL.map((p) => basis(p.lon, p.lat));
  const k = rows[0].length;
  const AtA = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)),
  );
  const Atb = Array.from({ length: k }, (_, i) =>
    rows.reduce((s, r, n) => s + r[i] * values[n], 0),
  );
  return solve(AtA, Atb);
}

const BASES = {
  // Six parameters per axis. Enough for a rotation, a shear and two scales.
  affine: (lon, lat) => [1, lon, lat],
  // Absorbs the curvature of whatever projection the original was drawn in.
  quadratic: (lon, lat) => [1, lon, lat, lon * lon, lon * lat, lat * lat],
};

function fitTransform(name) {
  const basis = BASES[name];
  const cx = fitOne(basis, CONTROL.map((p) => p.px));
  const cy = fitOne(basis, CONTROL.map((p) => p.py));
  const project = (lon, lat) => {
    const b = basis(lon, lat);
    return [
      b.reduce((s, v, i) => s + v * cx[i], 0),
      b.reduce((s, v, i) => s + v * cy[i], 0),
    ];
  };
  const residuals = CONTROL.map((p) => {
    const [x, y] = project(p.lon, p.lat);
    return { city: p.city, dx: x - p.px, dy: y - p.py, d: Math.hypot(x - p.px, y - p.py) };
  });
  const max = Math.max(...residuals.map((r) => r.d));
  const rms = Math.sqrt(residuals.reduce((s, r) => s + r.d * r.d, 0) / residuals.length);
  return { name, project, residuals, max, rms };
}

/* ── Geometry helpers ──────────────────────────────────────────────────────── */

const ringsOf = (geom) =>
  geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;

/** Ray casting. A point on an exterior ring but inside a hole is outside. */
function inPolygon(polys, lon, lat) {
  for (const rings of polys) {
    let inside = false;
    for (const ring of rings) {
      let hits = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
          hits = !hits;
        }
      }
      // First ring is the exterior, the rest are holes; each flip toggles.
      if (hits) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

function bounds(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const rings of polys) {
    for (const [lon, lat] of rings[0]) {
      if (lon < x0) x0 = lon;
      if (lon > x1) x1 = lon;
      if (lat < y0) y0 = lat;
      if (lat > y1) y1 = lat;
    }
  }
  return [x0, y0, x1, y1];
}

/**
 * Points inside the county. Starts coarse and refines, because the eight
 * states include Virginia's independent cities — some only a couple of miles
 * across, which a 12×12 grid over their bounding box can miss entirely.
 */
function samplePoints(polys, want = 40) {
  const [x0, y0, x1, y1] = bounds(polys);
  for (const n of [12, 24, 48, 96]) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const lon = x0 + ((i + 0.5) / n) * (x1 - x0);
        const lat = y0 + ((j + 0.5) / n) * (y1 - y0);
        if (inPolygon(polys, lon, lat)) pts.push([lon, lat]);
      }
    }
    if (pts.length >= want || n === 96) return pts;
  }
  return [];
}

/** Shortest distance from a point to a line segment, in pixels. */
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * How far inside the county a point sits, in map pixels.
 *
 * WHY THIS MATTERS MORE THAN IT SOUNDS
 * The legacy map is an 869px raster of the whole south-east, so a county is
 * often only twenty or thirty pixels across and its outline is drawn in a
 * white stroke two or three pixels wide. The Census boundaries are not the
 * same generalisation the original artist used either, so near a county's rim
 * the two disagree by a pixel or two. Sample a county uniformly and a tenth of
 * the readings come from the neighbour across the line — which is exactly how
 * Montgomery County, Mississippi first came back 53/47 between two territories
 * that the map actually draws it wholly inside of.
 *
 * Weighting the vote towards the middle of each county removes that noise, and
 * leaves the genuinely ambiguous cases genuinely ambiguous.
 */
function depths(polys, pts, project) {
  const segs = [];
  for (const rings of polys) {
    for (const ring of rings) {
      const px = ring.map(([lon, lat]) => project(lon, lat));
      for (let i = 1; i < px.length; i++) segs.push([...px[i - 1], ...px[i]]);
    }
  }
  return pts.map(([lon, lat]) => {
    const [x, y] = project(lon, lat);
    let min = Infinity;
    for (const s of segs) {
      const d = distToSegment(x, y, s[0], s[1], s[2], s[3]);
      if (d < min) min = d;
    }
    return { lon, lat, x, y, depth: min };
  });
}

/* ── Main ──────────────────────────────────────────────────────────────────── */

console.log('Georeferencing the legacy map\n');

const affine = fitTransform('affine');
const quadratic = fitTransform('quadratic');

for (const fit of [affine, quadratic]) {
  console.log(`  ${fit.name.padEnd(10)} rms ${fit.rms.toFixed(2)}px   max ${fit.max.toFixed(2)}px`);
}

// The quadratic has more freedom, so it will always fit the control points at
// least as well; prefer it only when it is actually better, to avoid letting
// 6 parameters chase noise in 15 measurements for no gain.
const fit = quadratic.rms < affine.rms * 0.75 ? quadratic : affine;
console.log(`\n  using the ${fit.name} fit`);
console.log('\n  residual per control point:');
for (const r of [...fit.residuals].sort((a, b) => b.d - a.d)) {
  console.log(
    `    ${r.city.padEnd(18)} ${r.d.toFixed(1).padStart(5)}px ` +
      `(dx ${r.dx.toFixed(1)}, dy ${r.dy.toFixed(1)})`,
  );
}
if (fit.max > 12) {
  throw new Error(
    `Worst control point is off by ${fit.max.toFixed(1)}px. The fit is not good ` +
      `enough to read county colours from — check the marker pixel positions.`,
  );
}

const { data, info } = await sharp(MAP_PNG).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height, channels } = info;
console.log(`\n  legacy map: ${width}×${height}`);

/** The nearest palette colour, or null if the pixel is not a territory fill. */
function classify(x, y) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= width || py >= height) return null;
  const i = (py * width + px) * channels;
  if (channels === 4 && data[i + 3] < 200) return null; // transparent
  const r = data[i], g = data[i + 1], b = data[i + 2];
  let best = null;
  let bestD = Infinity;
  for (const t of TARGETS) {
    const d = Math.hypot(r - t.rgb[0], g - t.rgb[1], b - t.rgb[2]);
    if (d < bestD) { bestD = d; best = t.id; }
  }
  return bestD <= COLOUR_TOLERANCE ? best : null;
}

/**
 * The territory at (x, y), but only if the whole neighbourhood agrees.
 *
 * The legacy map draws NO county lines — the only white on it is state
 * borders and the territory boundaries themselves. So a sample with white
 * anywhere near it is a sample near an edge, and an edge is the one place
 * where this whole method is weakest: the boundary stroke is six pixels wide,
 * the fit is good to about three, and the counties either side of the
 * Mississippi split are barely a dozen pixels across.
 *
 * Requiring a clear disc around each sample throws those readings away and
 * keeps the ones taken from solid colour, which is the difference between
 * Carroll County reading 53/47 and reading what the map actually says.
 */
function classifySolid(x, y, radius = SOLID_RADIUS) {
  const id = classify(x, y);
  if (!id) return null;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      if (classify(x + dx, y + dy) !== id) return null;
    }
  }
  return id;
}

/** Count how the given samples classify, under whichever reader is passed. */
function tally(points, read) {
  const counts = new Map();
  let total = 0;
  for (const p of points) {
    const id = read(p.x, p.y);
    if (!id) continue;
    total++;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return { counts, total };
}

const topo = JSON.parse(
  readFileSync(join(root, 'node_modules', 'us-atlas', 'counties-10m.json'), 'utf8'),
);
const counties = feature(topo, topo.objects.counties).features.filter((f) =>
  STATES[String(f.id).padStart(5, '0').slice(0, 2)],
);
console.log(`  counties to classify: ${counties.length}\n`);

const assignments = {};
const unresolved = [];
const review = [];
/** Sampled one way, but its state only has one answer — see WHOLE_STATES. */
const overridden = [];
/** Too small or too obscured on the raster to read; its state decided it. */
const covered = [];

for (const county of counties) {
  const fips = String(county.id).padStart(5, '0');
  const state = STATES[fips.slice(0, 2)];
  const name = county.properties.name;
  const polys = ringsOf(county.geometry);

  // Deepest-first, so the vote is decided by the middle of the county rather
  // than by its rim. Everything shallower than a few pixels is thrown away,
  // unless that would leave too little to vote on at all.
  const scored = depths(polys, samplePoints(polys), fit.project).sort((a, b) => b.depth - a.depth);
  const interior = scored.filter((p) => p.depth >= EDGE_MARGIN);
  const voting = interior.length >= 6 ? interior : scored.slice(0, Math.max(6, scored.length >> 2));

  // Solid readings first. Where a county is too small to hold any — Virginia's
  // independent cities, the narrow ones along the Mississippi split — fall
  // back to plain samples and say so in the confidence.
  let votes = tally(voting, classifySolid);
  let strict = true;
  if (votes.total === 0) {
    votes = tally(voting, classify);
    strict = false;
  }
  const classifiable = votes.total;

  const whole = WHOLE_STATES[state];

  if (!classifiable) {
    if (whole) {
      assignments[fips] = whole;
      covered.push({ fips, state, name, winner: whole });
    } else {
      unresolved.push({ fips, state, name });
    }
    continue;
  }

  const ranked = [...votes.counts.entries()].sort((a, b) => b[1] - a[1]);
  const [winner, count] = ranked[0];
  const confidence = count / classifiable;

  if (whole) {
    if (winner !== whole) {
      overridden.push({ fips, state, name, read: winner, used: whole, confidence });
    }
    assignments[fips] = whole;
    continue;
  }

  assignments[fips] = winner;

  if (confidence < REVIEW_BELOW) {
    review.push({
      fips, state, name, winner, confidence, strict,
      runnerUp: ranked[1] ? `${ranked[1][0]} ${(ranked[1][1] / classifiable * 100).toFixed(0)}%` : '—',
      samples: classifiable,
    });
  }
}

const byTerritory = new Map();
for (const [fips, id] of Object.entries(assignments)) {
  byTerritory.set(id, (byTerritory.get(id) ?? 0) + 1);
}

console.log('Counties per territory');
for (const t of PALETTE) {
  console.log(`  ${t.id.padEnd(13)} ${String(byTerritory.get(t.id) ?? 0).padStart(3)}  ${t.note}`);
}

if (covered.length) {
  console.log(`\nToo small or obscured to read (${covered.length}) — taken from their state:`);
  for (const c of covered) {
    console.log(`  ${c.fips} ${`${c.name}, ${c.state}`.padEnd(26)} → ${c.winner}`);
  }
}

if (overridden.length) {
  console.log(`\nSampled against their state (${overridden.length}) — bleed across a state line:`);
  for (const o of overridden) {
    console.log(
      `  ${o.fips} ${`${o.name}, ${o.state}`.padEnd(26)} read ${o.read} ` +
        `at ${(o.confidence * 100).toFixed(0)}%, used ${o.used}`,
    );
  }
}

if (unresolved.length) {
  console.log(`\nNo territory colour found (${unresolved.length}) — left unassigned:`);
  for (const u of unresolved.slice(0, 40)) console.log(`  ${u.fips} ${u.name}, ${u.state}`);
  if (unresolved.length > 40) console.log(`  … and ${unresolved.length - 40} more`);
}

if (review.length) {
  console.log(`\nWorth a look (${review.length}) — the legacy map drew a boundary through these:`);
  for (const r of review.sort((a, b) => a.confidence - b.confidence)) {
    console.log(
      `  ${r.fips} ${`${r.name}, ${r.state}`.padEnd(26)} → ${r.winner.padEnd(13)} ` +
        `${(r.confidence * 100).toFixed(0)}% of ${r.samples}  (next: ${r.runnerUp})` +
        `${r.strict ? '' : '  [no solid colour — edge samples only]'}`,
    );
  }
}

// Spot checks on the cities, which is what the whole exercise is for.
console.log('\nCity check');
const CITY_COUNTY = {
  'Richmond, VA': '51760', 'Raleigh, NC': '37183', 'Nashville, TN': '47037',
  'Charlotte, NC': '37119', 'Memphis, TN': '47157', 'Columbia, SC': '45079',
  'Atlanta, GA': '13121', 'Birmingham, AL': '01073', 'Montgomery, AL': '01101',
  'Jackson, MS': '28049', 'Jacksonville, FL': '12031', 'Tallahassee, FL': '12073',
  'Mobile, AL': '01097', 'Tampa, FL': '12057', 'Miami, FL': '12086',
};
for (const [city, fips] of Object.entries(CITY_COUNTY)) {
  console.log(`  ${city.padEnd(18)} ${fips}  ${assignments[fips] ?? '— UNASSIGNED —'}`);
}

/**
 * A human-readable list of the split states, for the client to check.
 *
 * Only Mississippi, South Carolina and Florida are divided — the other five
 * states belong to one territory each, which needs no list. This is the
 * document to put in front of the company: the question "is this where your
 * boundary runs" is theirs to answer, and nobody can answer it from a JSON
 * file keyed by FIPS code.
 */
const SPLIT = ['MS', 'SC', 'FL'];
const names = new Map(counties.map((c) => [String(c.id).padStart(5, '0'), c.properties.name]));
const uncertain = new Map(review.map((r) => [r.fips, r]));

let md =
  '# Territory boundaries in the split states\n\n' +
  'Generated by `npm run derive:counties` from the territory map on the current\n' +
  'site — do not edit by hand.\n\n' +
  'Alabama, Georgia, North Carolina, Tennessee and Virginia each belong to a\n' +
  'single territory, so they are not listed here. These three are divided, and\n' +
  'the division follows county lines.\n\n' +
  '**Please check the counties marked ⚠︎.** The original map draws its boundary\n' +
  'straight through them and it is only a few pixels wide there, so which side\n' +
  'they fall on was read from a handful of dots of colour. Everything else was\n' +
  'unambiguous.\n';

for (const abbr of SPLIT) {
  const prefix = Object.keys(STATES).find((k) => STATES[k] === abbr);
  const inState = Object.entries(assignments)
    .filter(([fips]) => fips.startsWith(prefix))
    .sort((a, b) => (names.get(a[0]) ?? '').localeCompare(names.get(b[0]) ?? ''));

  md += `\n## ${abbr}\n`;
  for (const t of PALETTE) {
    const list = inState.filter(([, id]) => id === t.id);
    if (!list.length) continue;
    md += `\n### ${t.name} (${list.length} counties)\n\n`;
    md += `${list
      .map(([fips]) => `${names.get(fips)}${uncertain.has(fips) ? ' ⚠︎' : ''}`)
      .join(', ')}\n`;
  }
}

writeFileSync(resolve(here, 'reference', 'split-state-counties.md'), md);

writeFileSync(
  OUT,
  `${JSON.stringify(
    {
      _comment:
        'GENERATED by scripts/derive-territory-counties.mjs — do not edit by hand. ' +
        'County FIPS -> territory id, read off the legacy WordPress territory map ' +
        'so the new SVG map reproduces the company\'s real boundaries. Regenerate ' +
        'with: npm run derive:counties',
      _source: 'scripts/reference/legacy-territory-map.png',
      _fit: { kind: fit.name, rmsPx: Number(fit.rms.toFixed(3)), maxPx: Number(fit.max.toFixed(3)) },
      counties: assignments,
    },
    null,
    2,
  )}\n`,
);
console.log(`\nWrote ${Object.keys(assignments).length} assignments to src/data/territory-counties.json`);
