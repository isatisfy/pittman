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
 * us-atlas states-10m.json — TopoJSON derived from the US Census Bureau's
 * cartographic boundary files. Public domain.
 *
 * THE THREE SPLIT STATES
 * Three states are divided between two territories. The client confirmed the
 * splits are approximate and do not need county-level accuracy, so each is cut
 * with a single straight line in lon/lat space. The latitudes and longitudes
 * below were read off the existing PNG by calibrating pixel positions against
 * the cities printed on it, so the new map divides territory where the old one
 * did:
 *
 *   Mississippi   33.0°N   Jackson falls in the southern (Alabama) territory,
 *                          as it does on the current map.
 *   South Carolina 34.0°N  Columbia falls in the northern (Virginia) territory.
 *   Florida        84.2°W  Tallahassee falls in the panhandle (Alabama)
 *                          territory.
 *
 * PUERTO RICO
 * Really 1,000 miles southeast of Florida. The current map moves it in beside
 * the mainland, which is the usual convention, and this does the same: it is
 * projected separately and fitted into its own box. It is NOT to scale or in
 * position relative to the mainland, which is why it is drawn in its own inset
 * frame with a label rather than floating in the ocean pretending otherwise.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { feature, mesh } from 'topojson-client';
import { geoAlbers, geoPath, geoMercator } from 'd3-geo';
import polygonClipping from 'polygon-clipping';
import topology from 'us-atlas/states-10m.json' with { type: 'json' };

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../src/data/territory-geometry.ts');

// ── Canvas ────────────────────────────────────────────────────────────────────
const WIDTH = 840;
const HEIGHT = 760;
const PAD = 12;
// Where Puerto Rico's inset sits, and how much of the canvas it may use.
const PR_BOX = { x0: 660, y0: 548, x1: 816, y1: 634 };

// ── Splits ────────────────────────────────────────────────────────────────────
const MS_SPLIT_LAT = 33.0;
const SC_SPLIT_LAT = 34.0;
const FL_SPLIT_LON = -84.2;

// Rectangles big enough to cover any state, used as half-planes to cut with.
const BIG = 1e3;
const northOf = (lat) => [[[-BIG, lat], [BIG, lat], [BIG, BIG], [-BIG, BIG], [-BIG, lat]]];
const southOf = (lat) => [[[-BIG, -BIG], [BIG, -BIG], [BIG, lat], [-BIG, lat], [-BIG, -BIG]]];
const westOf = (lon) => [[[-BIG, -BIG], [lon, -BIG], [lon, BIG], [-BIG, BIG], [-BIG, -BIG]]];
const eastOf = (lon) => [[[lon, -BIG], [BIG, -BIG], [BIG, BIG], [lon, BIG], [lon, -BIG]]];

// ── Territories ───────────────────────────────────────────────────────────────
// Shapes and names only. WHICH MANAGER COVERS A TERRITORY IS NOT HERE — that
// lives in src/data/territories.ts, so reassigning one is a one-line edit and
// never needs the geometry regenerated. Territories outlast the people in them.
const TERRITORIES = [
  {
    id: 'tn-nms',
    name: 'Tennessee / Northern Mississippi',
    short: 'TN / N. MS',
    parts: [{ state: 'Tennessee' }, { state: 'Mississippi', clip: northOf(MS_SPLIT_LAT) }],
  },
  {
    id: 'al-sms-nwfl',
    name: 'Alabama / Southern Mississippi / Florida Panhandle',
    short: 'AL / S. MS / FL Panhandle',
    parts: [
      { state: 'Alabama' },
      { state: 'Mississippi', clip: southOf(MS_SPLIT_LAT) },
      { state: 'Florida', clip: westOf(FL_SPLIT_LON) },
    ],
  },
  {
    id: 'va-nc-nsc',
    name: 'Virginia / North Carolina / Northern South Carolina',
    short: 'VA / NC / N. SC',
    parts: [
      { state: 'Virginia' },
      { state: 'North Carolina' },
      { state: 'South Carolina', clip: northOf(SC_SPLIT_LAT) },
    ],
  },
  {
    id: 'ga-ssc',
    name: 'Georgia / Southern South Carolina',
    short: 'GA / S. SC',
    parts: [{ state: 'Georgia' }, { state: 'South Carolina', clip: southOf(SC_SPLIT_LAT) }],
  },
  {
    id: 'fl-pr',
    name: 'Florida / Puerto Rico',
    short: 'FL / PR',
    parts: [{ state: 'Florida', clip: eastOf(FL_SPLIT_LON) }],
    // Puerto Rico belongs to this territory but is drawn in the inset.
    inset: 'Puerto Rico',
  },
];

// Abbreviations for the labels drawn on the map.
const ABBR = {
  Tennessee: 'TN',
  Mississippi: 'MS',
  Alabama: 'AL',
  Georgia: 'GA',
  Florida: 'FL',
  'South Carolina': 'SC',
  'North Carolina': 'NC',
  Virginia: 'VA',
};

// ── Build ─────────────────────────────────────────────────────────────────────
const states = feature(topology, topology.objects.states);
const byName = new Map(states.features.map((f) => [f.properties.name, f]));

/** A feature's rings as the [[x,y],...] arrays polygon-clipping expects. */
const toRings = (geom) =>
  geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;

/**
 * polygon-clipping emits rings the way RFC 7946 specifies — exterior rings
 * counterclockwise. d3-geo uses the opposite convention, the same one the
 * TopoJSON source already follows, and reads a counterclockwise exterior as
 * "the whole sphere except this", so a clipped state came out as a vast filled
 * wedge with global bounds. Reversing every ring puts the clipped output back
 * in step with the unclipped states, which are left exactly as the atlas has
 * them.
 */
const reverseRings = (polys) => polys.map((rings) => rings.map((ring) => [...ring].reverse()));

function clipped(stateName, clip) {
  const f = byName.get(stateName);
  if (!f) throw new Error(`state not in atlas: ${stateName}`);
  if (!clip) return toRings(f.geometry);
  const out = polygonClipping.intersection(toRings(f.geometry), clip);
  if (!out.length) throw new Error(`clip removed all of ${stateName}`);
  return reverseRings(out);
}

/** One MultiPolygon per territory, in lon/lat. */
const mainland = TERRITORIES.map((t) => ({
  ...t,
  geometry: {
    type: 'MultiPolygon',
    coordinates: t.parts.flatMap((p) => clipped(p.state, p.clip)),
  },
}));

const mainlandCollection = {
  type: 'FeatureCollection',
  features: mainland.map((t) => ({ type: 'Feature', properties: { id: t.id }, geometry: t.geometry })),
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
const prFeature = byName.get('Puerto Rico');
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

// Internal state borders, so the states stay readable inside a territory fill.
const ourStates = new Set(Object.keys(ABBR));
const borderMesh = mesh(
  topology,
  topology.objects.states,
  (a, b) => a !== b && ourStates.has(a.properties.name) && ourStates.has(b.properties.name),
);
const stateBorders = round(path(borderMesh));

// Labels, at the centroid of each state's largest piece.
//
// Florida is the one state whose centroid is useless: it sits where the
// panhandle meets the peninsula, which is exactly on the territory boundary,
// so the label straddled two colours and hung off the coast. Measuring it from
// the peninsula alone puts it where a reader expects to find it. The other two
// split states land somewhere sensible on their own.
const LABEL_PIECE = { Florida: eastOf(FL_SPLIT_LON) };

const labels = Object.entries(ABBR).map(([name, abbr]) => {
  const f = byName.get(name);
  const piece = LABEL_PIECE[name];
  const rings = piece
    ? reverseRings(polygonClipping.intersection(toRings(f.geometry), piece))
    : toRings(f.geometry);
  const largest = rings.reduce((best, r) =>
    Math.abs(area(r[0])) > Math.abs(area(best[0])) ? r : best,
  );
  const [x, y] = projection(centroid(largest[0]));
  return { abbr, name, x: +x.toFixed(1), y: +y.toFixed(1) };
});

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
 * Run \`npm run generate:map\` to rebuild it from scripts/generate-territory-map.mjs,
 * which documents where the three state splits come from.
 *
 * Geometry derived from us-atlas states-10m (US Census cartographic boundary
 * files, public domain), projected to a ${WIDTH}x${HEIGHT} canvas.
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

export const viewBox = '0 0 ${WIDTH} ${HEIGHT}';
export const canvas = { width: ${WIDTH}, height: ${HEIGHT} };

export const territories: TerritoryShape[] = ${JSON.stringify(territories, null, 2)};

/** Puerto Rico, drawn in an inset box: not to scale or in position. */
export const puertoRico = ${JSON.stringify(inset, null, 2)};

/** Borders between the states we cover, drawn over the territory fills. */
export const stateBorders = ${JSON.stringify(stateBorders)};

export const labels: MapLabel[] = ${JSON.stringify(labels, null, 2)};
`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, src);

console.log(`wrote ${OUT}`);
console.log(`  ${territories.length} territories, ${labels.length} labels`);
for (const t of territories) console.log(`  ${t.id.padEnd(14)} ${t.d.length} chars`);
console.log(`  pr inset       ${inset.d.length} chars`);
console.log(`  state borders  ${stateBorders.length} chars`);
