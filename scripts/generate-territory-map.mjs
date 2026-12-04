/**
 * ─────────────────────────────────────────────────────────────────────────────
 * TERRITORY MAP GEOMETRY GENERATOR
 * ─────────────────────────────────────────────────────────────────────────────
 * Run:  npm run generate:map
 * Out:  src/data/territory-geometry.ts  (committed — this does not run at build)
 *
 * Replaces the old WordPress map, which was an 869x919 PNG with five
 * <area shape="poly"> hotspots kept in register by jQuery (rwdImageMaps for the
 * coordinates, maphilight for the hover). This emits real SVG paths instead, so
 * the map is crisp at any size, themeable, and needs no JavaScript at all.
 *
 * SOURCE
 * us-atlas counties-10m.json and states-10m.json — TopoJSON derived from the US
 * Census Bureau's cartographic boundary files. Public domain.
 *
 * THE THREE SPLIT STATES
 * Mississippi, South Carolina and Florida are each divided between two
 * territories, and the dividing lines FOLLOW COUNTY BOUNDARIES — you can see
 * the staircase in the original PNG. So each territory here is built by merging
 * the counties that belong to it, which reproduces the company's real
 * boundaries exactly rather than approximating them.
 *
 * Which county belongs to which territory is in src/data/territory-counties.json,
 * read off the original map by scripts/derive-territory-counties.mjs. That is
 * where to look for how it was derived and which counties were uncertain.
 *
 * An earlier version of this file cut the three states along single lines of
 * latitude and longitude instead. It was close, and wrong where it mattered:
 * Columbia, South Carolina sits at 34.0007°N, so a cut at 34°N put the state
 * capital in the wrong manager's territory by seven hundredths of a degree.
 *
 * MERGING
 * topojson's merge() joins counties along the arcs they already share, so
 * territory edges are exact and there are no slivers between neighbours. That
 * is why this no longer needs a polygon clipping library.
 *
 * PUERTO RICO
 * Really 1,000 miles southeast of Florida. The current map moves it in beside
 * the mainland, which is the usual convention, and this does the same: it is
 * projected separately and fitted into its own box. It is NOT to scale or in
 * position relative to the mainland, which is why it is drawn in its own inset
 * frame with a label rather than floating in the ocean pretending otherwise.
 *
 * CITIES
 * The original printed fifteen cities, with a star on Birmingham for the head
 * office. They are the main thing that makes a territory map legible — a reader
 * locates themselves by the nearest city they recognise, not by the shape of a
 * state — so they are kept, with the same fifteen and the same star.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { feature, mesh, merge } from 'topojson-client';
import { geoAlbers, geoPath, geoMercator } from 'd3-geo';
import counties from 'us-atlas/counties-10m.json' with { type: 'json' };
import states from 'us-atlas/states-10m.json' with { type: 'json' };

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../src/data/territory-geometry.ts');
const ASSIGNMENTS = resolve(HERE, '../src/data/territory-counties.json');

// ── Canvas ────────────────────────────────────────────────────────────────────
const WIDTH = 840;
const HEIGHT = 760;
const PAD = 12;
// Where Puerto Rico's inset sits, and how much of the canvas it may use.
const PR_BOX = { x0: 660, y0: 548, x1: 816, y1: 634 };

// ── Territories ───────────────────────────────────────────────────────────────
// Shapes and names only. WHICH MANAGER COVERS A TERRITORY IS NOT HERE — that
// lives in src/data/territories.ts, so reassigning one is a one-line edit and
// never needs the geometry regenerated. Territories outlast the people in them.
//
// The ids match the keys in territory-counties.json; a mismatch throws below.
const TERRITORIES = [
  {
    id: 'tn-nms',
    name: 'Tennessee / Northern Mississippi',
    short: 'TN / N. MS',
  },
  {
    id: 'al-sms-nwfl',
    name: 'Alabama / Southern Mississippi / Florida Panhandle',
    short: 'AL / S. MS / FL Panhandle',
  },
  {
    id: 'va-nc-nsc',
    name: 'Virginia / North Carolina / Northern South Carolina',
    short: 'VA / NC / N. SC',
  },
  {
    id: 'ga-ssc',
    name: 'Georgia / Southern South Carolina',
    short: 'GA / S. SC',
  },
  {
    id: 'fl-pr',
    name: 'Florida / Puerto Rico',
    short: 'FL / PR',
    // Puerto Rico belongs to this territory but is drawn in the inset.
    inset: 'Puerto Rico',
  },
];

/** State FIPS prefix → abbreviation, for the labels drawn on the map. */
const STATE_FIPS = {
  '01': 'AL', '12': 'FL', '13': 'GA', '28': 'MS',
  '37': 'NC', '45': 'SC', '47': 'TN', '51': 'VA',
};

const STATE_NAMES = {
  AL: 'Alabama', FL: 'Florida', GA: 'Georgia', MS: 'Mississippi',
  NC: 'North Carolina', SC: 'South Carolina', TN: 'Tennessee', VA: 'Virginia',
};

/**
 * Where a split state's label goes.
 *
 * Florida is the one state whose own centroid is useless: it sits where the
 * panhandle meets the peninsula, which is exactly on a territory boundary, so
 * the label straddled two colours and hung off the coast. Measuring it from the
 * part of Florida in the peninsula territory puts it where a reader expects to
 * find it. The other two split states land somewhere sensible unaided.
 */
const LABEL_WITHIN = { FL: 'fl-pr' };

/**
 * Hand nudges for state labels, in final canvas pixels.
 *
 * A centroid is the right default and wrong twice, both times because a city
 * got there first: Nashville sits almost exactly on Tennessee's centre, and
 * Columbia on South Carolina's. Moving the state abbreviation is the better
 * fix of the two available — a city name carries more information than a state
 * outline that the reader can already see.
 *
 * TN drops to sit directly under Nashville, which keeps it near the middle of
 * the state where a reader looks for it; SC moves south-east towards the
 * coast, clear of Columbia and its name.
 *
 * Tennessee is a shallow band here, so TN has little room below Nashville
 * before it runs into the Mississippi and Alabama line. If the canvas or the
 * projection changes, check this one first.
 */
const LABEL_NUDGE = {
  TN: [-16, 15],
  SC: [12, 26],
  // Florida's centre of area lands on Tampa. Up the peninsula is the only way
  // out: the panhandle belongs to the other territory.
  FL: [0, -36],
};

/**
 * The fifteen cities the original map printed.
 *
 * `place` is which side of its marker the name sits on. It is CHOSEN BELOW by
 * measuring how much of the name would land on a territory fill either side,
 * because the coastal cities are the ones that decide it: Florida's peninsula
 * is barely wider than the word "Jacksonville", so a name put on the wrong
 * side ends up over the ocean. Set `place` here only to settle a collision
 * between two names, which measurement cannot see.
 */
const CITIES = [
  // Left would put Richmond's name straight through the VA label.
  { name: 'Richmond',     state: 'VA', lon: -77.4360, lat: 37.5407, place: 'right' },
  { name: 'Raleigh',      state: 'NC', lon: -78.6382, lat: 35.7796 },
  { name: 'Nashville',    state: 'TN', lon: -86.7816, lat: 36.1627 },
  { name: 'Charlotte',    state: 'NC', lon: -80.8431, lat: 35.2271 },
  { name: 'Memphis',      state: 'TN', lon: -90.0490, lat: 35.1495 },
  { name: 'Columbia',     state: 'SC', lon: -81.0348, lat: 34.0007 },
  { name: 'Atlanta',      state: 'GA', lon: -84.3880, lat: 33.7490 },
  { name: 'Birmingham',   state: 'AL', lon: -86.8104, lat: 33.5186, hq: true },
  { name: 'Montgomery',   state: 'AL', lon: -86.3000, lat: 32.3668 },
  { name: 'Jackson',      state: 'MS', lon: -90.1848, lat: 32.2988 },
  // Both of these would otherwise run west along the same line and meet.
  { name: 'Jacksonville', state: 'FL', lon: -81.6557, lat: 30.3322, place: 'right' },
  { name: 'Tallahassee',  state: 'FL', lon: -84.2807, lat: 30.4383, place: 'left' },
  { name: 'Mobile',       state: 'AL', lon: -88.0399, lat: 30.6954 },
  { name: 'Tampa',        state: 'FL', lon: -82.4572, lat: 27.9506 },
  { name: 'Miami',        state: 'FL', lon: -80.1918, lat: 25.7617 },
];

// Matching .city-label in TerritoryMap.astro. Only used to estimate how much
// of a name falls on a fill, so a rough average advance width is enough.
const CITY_FONT_PX = 15;
const CITY_CHAR_W = 8.2;
const CITY_GAP = 10;
/** Below this share of the name on a territory fill, it is styled for a light background. */
const ON_LAND_AT = 0.6;

// ── Build ─────────────────────────────────────────────────────────────────────

const COUNTY_TERRITORY = JSON.parse(readFileSync(ASSIGNMENTS, 'utf8')).counties;

const fipsOf = (g) => String(g.id).padStart(5, '0');
const allCounties = counties.objects.counties.geometries;
const ourCounties = allCounties.filter((g) => STATE_FIPS[fipsOf(g).slice(0, 2)]);

// Every county we cover must have an assignment, and every assignment must name
// a territory that exists. Both halves are checked so a half-finished edit to
// territory-counties.json fails here rather than producing a map with holes.
const ids = new Set(TERRITORIES.map((t) => t.id));
const missing = ourCounties.filter((g) => !COUNTY_TERRITORY[fipsOf(g)]);
if (missing.length) {
  throw new Error(
    `${missing.length} counties have no territory in territory-counties.json, ` +
      `starting with ${missing.slice(0, 5).map(fipsOf).join(', ')}. ` +
      `Re-run: npm run derive:counties`,
  );
}
for (const [fips, id] of Object.entries(COUNTY_TERRITORY)) {
  if (!ids.has(id)) {
    throw new Error(
      `County ${fips} is assigned to "${id}", which is not a territory here. ` +
        `Known: ${[...ids].join(', ')}`,
    );
  }
}

/** Counties grouped by territory, then merged along the arcs they share. */
const groups = new Map(TERRITORIES.map((t) => [t.id, []]));
for (const g of ourCounties) groups.get(COUNTY_TERRITORY[fipsOf(g)]).push(g);

const mainland = TERRITORIES.map((t) => {
  const group = groups.get(t.id);
  if (!group.length) throw new Error(`territory "${t.id}" ended up with no counties`);
  return { ...t, counties: group.length, geometry: merge(counties, group) };
});

const mainlandCollection = {
  type: 'FeatureCollection',
  features: mainland.map((t) => ({
    type: 'Feature',
    properties: { id: t.id },
    geometry: t.geometry,
  })),
};

// Albers equal-area, standard parallels inside the region so the shapes stay
// honest across it rather than being tuned for the whole country.
const projection = geoAlbers()
  .rotate([84, 0])
  .center([0, 32])
  .parallels([29, 37])
  .fitExtent(
    [
      [PAD, PAD],
      // Leave the inset's column clear so Puerto Rico does not overlap Florida.
      [PR_BOX.x0 - 24, HEIGHT - PAD],
    ],
    mainlandCollection,
  );

const path = geoPath(projection);
const round = (d) => d.replace(/-?\d+\.\d+/g, (n) => (+n).toFixed(1));

const territories = mainland.map((t) => ({
  id: t.id,
  name: t.name,
  short: t.short,
  d: round(path(t.geometry)),
}));

/**
 * No territory covers the whole canvas. A ring wound the wrong way reads to
 * d3-geo as "the whole sphere except this", which silently produces a path
 * that fills everything — it renders as a plausible-looking blob rather than
 * an error, so it is worth failing on here instead of discovering it in a
 * screenshot. Every one of these is a fraction of the map by construction.
 */
for (const t of mainland) {
  const [[x0, y0], [x1, y1]] = path.bounds(t.geometry);
  const coverage = ((x1 - x0) * (y1 - y0)) / (WIDTH * HEIGHT);
  if (!Number.isFinite(coverage) || coverage > 0.75) {
    throw new Error(
      `${t.id} covers ${(coverage * 100).toFixed(0)}% of the canvas — ` +
        `almost certainly a ring winding problem, not real geography.`,
    );
  }
}

// Puerto Rico: its own projection, fitted straight into the inset box, so its
// path comes out already in final canvas coordinates.
const prFeature = feature(states, states.objects.states).features.find(
  (f) => f.properties.name === 'Puerto Rico',
);
if (!prFeature) throw new Error('Puerto Rico is not in the states atlas');

const prPath = geoPath(
  geoMercator().fitExtent(
    [
      [PR_BOX.x0, PR_BOX.y0],
      [PR_BOX.x1, PR_BOX.y1],
    ],
    prFeature,
  ),
);
const inset = {
  id: 'pr',
  name: 'Puerto Rico',
  territory: 'fl-pr',
  d: round(prPath(prFeature)),
  box: PR_BOX,
};

/**
 * Internal state borders, so the states stay readable inside a territory fill.
 *
 * Meshed from the COUNTY topology rather than the state one. Both are 10m, but
 * they are quantised separately, so a state border taken from states-10m sits a
 * fraction of a pixel off the county-derived territory edges it is supposed to
 * lie along — visible as a hairline of fill peeking out along the Georgia line.
 * Taking both from the same topology makes them the same arcs.
 */
const stateOf = (g) => STATE_FIPS[fipsOf(g).slice(0, 2)];
const stateBorders = round(
  path(
    mesh(counties, counties.objects.counties, (a, b) => {
      const sa = stateOf(a);
      const sb = stateOf(b);
      return sa && sb && sa !== sb;
    }),
  ),
);

// Each state's own outline, used only to place its label.
const stateShapes = new Map(
  Object.keys(STATE_FIPS).map((fips) => [
    STATE_FIPS[fips],
    merge(counties, ourCounties.filter((g) => fipsOf(g).slice(0, 2) === fips)),
  ]),
);

// And, for Florida, the part of it inside one territory — see LABEL_WITHIN.
const labelShape = (abbr) => {
  const within = LABEL_WITHIN[abbr];
  if (!within) return stateShapes.get(abbr);
  const subset = ourCounties.filter(
    (g) => stateOf(g) === abbr && COUNTY_TERRITORY[fipsOf(g)] === within,
  );
  if (!subset.length) throw new Error(`no ${abbr} counties are in ${within}`);
  return merge(counties, subset);
};

const labels = Object.values(STATE_FIPS).map((abbr) => {
  const rings = labelShape(abbr).coordinates;
  const largest = rings.reduce((best, r) =>
    Math.abs(area(r[0])) > Math.abs(area(best[0])) ? r : best,
  );
  const [x, y] = projection(centroid(largest[0]));
  const [dx, dy] = LABEL_NUDGE[abbr] ?? [0, 0];
  return {
    abbr,
    name: STATE_NAMES[abbr],
    x: +(x + dx).toFixed(1),
    y: +(y + dy).toFixed(1),
  };
});

/**
 * Every territory fill, projected to canvas pixels — "where the land is".
 *
 * Used to decide which side of its marker each city's name goes on, and how
 * to colour it. Without this the coastal names are a coin toss: white text
 * with a dark halo is right on top of a dark territory fill and close to
 * illegible on the white page beside it, and Florida is narrow enough that
 * three of the fifteen names end up out over the water.
 */
const landPolys = mainland.flatMap((t) =>
  t.geometry.coordinates.map((rings) => rings.map((ring) => ring.map((p) => projection(p)))),
);

function onLand(x, y) {
  for (const rings of landPolys) {
    let inside = false;
    for (const ring of rings) {
      let hits = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hits = !hits;
      }
      if (hits) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

/** What share of the name's box would sit on a territory fill, 0 to 1. */
function coverage(name, x, y, place) {
  const w = name.length * CITY_CHAR_W;
  const left = place === 'left' ? x - CITY_GAP - w : x + CITY_GAP;
  let on = 0;
  let total = 0;
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 3; j++) {
      const px = left + ((i + 0.5) / 12) * w;
      const py = y - CITY_FONT_PX * 0.35 + ((j + 0.5) / 3) * CITY_FONT_PX * 0.7;
      total++;
      if (onLand(px, py)) on++;
    }
  }
  return on / total;
}

const cities = CITIES.map((c) => {
  const [x, y] = projection([c.lon, c.lat]);
  const right = coverage(c.name, x, y, 'right');
  const left = coverage(c.name, x, y, 'left');
  const place = c.place ?? (left > right ? 'left' : 'right');
  return {
    name: c.name,
    state: c.state,
    x: +x.toFixed(1),
    y: +y.toFixed(1),
    place,
    // Below the threshold the name is mostly over water or off the coast, so
    // it is drawn dark on a light halo instead of light on a dark one.
    land: (place === 'left' ? left : right) >= ON_LAND_AT,
    ...(c.hq ? { hq: true } : {}),
  };
});

// A city that projects outside the drawing area means the projection and the
// coordinates have drifted apart, which would otherwise show up as a marker
// stuck to an edge.
for (const c of cities) {
  if (c.x < 0 || c.y < 0 || c.x > WIDTH || c.y > HEIGHT) {
    throw new Error(`${c.name}, ${c.state} projects to ${c.x},${c.y}, off the canvas`);
  }
}

function area(ring) {
  let a = 0;
  for (let i = 0, n = ring.length - 1; i < n; i++) {
    a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return a / 2;
}
function centroid(ring) {
  let x = 0, y = 0, a = 0;
  for (let i = 0, n = ring.length - 1; i < n; i++) {
    const f = ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    a += f;
    x += (ring[i][0] + ring[i + 1][0]) * f;
    y += (ring[i][1] + ring[i + 1][1]) * f;
  }
  a *= 3;
  return [x / a, y / a];
}

// ── Emit ──────────────────────────────────────────────────────────────────────
const banner = `/**
 * GENERATED FILE — do not edit by hand.
 * Run \`npm run generate:map\` to rebuild it from scripts/generate-territory-map.mjs.
 *
 * Territory shapes are the counties in src/data/territory-counties.json merged
 * together, so the three split states divide exactly where the company's
 * original map divided them. See scripts/derive-territory-counties.mjs for how
 * that assignment was read off the original.
 *
 * Geometry from us-atlas counties-10m and states-10m (US Census cartographic
 * boundary files, public domain), projected to a ${WIDTH}x${HEIGHT} canvas.
 */`;

const src = `${banner}

export interface TerritoryShape {
  /** Stable id, also used as the SVG element id. */
  id: string;
  /** Full territory name, as the legend and the link's accessible name use it. */
  name: string;
  /** Compact form for the map legend. */
  short: string;
  /** SVG path data in the viewBox below. */
  d: string;
}

export interface MapLabel {
  abbr: string;
  name: string;
  x: number;
  y: number;
}

export interface MapCity {
  name: string;
  /** Two-letter state, used for the marker's accessible description. */
  state: string;
  x: number;
  y: number;
  /** Which side of the marker the name is drawn on. */
  place: 'left' | 'right';
  /**
   * Whether the name sits on a territory fill. False for the coastal cities
   * whose name reaches out over the water, which are drawn dark-on-light
   * instead of light-on-dark so they stay readable against the page.
   */
  land: boolean;
  /** Birmingham — the head office, drawn as a star rather than a dot. */
  hq?: boolean;
}

export const viewBox = '0 0 ${WIDTH} ${HEIGHT}';
export const canvas = { width: ${WIDTH}, height: ${HEIGHT} };

export const territories: TerritoryShape[] = ${JSON.stringify(territories, null, 2)};

/** Puerto Rico, drawn in an inset box: not to scale or in position. */
export const puertoRico = ${JSON.stringify(inset, null, 2)};

/** Borders between the states we cover, drawn over the territory fills. */
export const stateBorders = ${JSON.stringify(stateBorders)};

export const labels: MapLabel[] = ${JSON.stringify(labels, null, 2)};

/** The cities the original map printed, for orientation. */
export const cities: MapCity[] = ${JSON.stringify(cities, null, 2)};
`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, src);

console.log(`wrote ${OUT}`);
console.log(`  ${territories.length} territories, ${labels.length} labels, ${cities.length} cities`);
for (const t of mainland) {
  console.log(`  ${t.id.padEnd(14)} ${String(t.counties).padStart(3)} counties`);
}
console.log(`  pr inset       ${inset.d.length} chars`);
console.log(`  state borders  ${stateBorders.length} chars`);
