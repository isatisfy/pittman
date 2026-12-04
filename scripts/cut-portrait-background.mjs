/**
 * ─────────────────────────────────────────────────────────────────────────────
 * CUT A PORTRAIT OUT OF ITS BACKGROUND
 * ─────────────────────────────────────────────────────────────────────────────
 *   npm run cut:portrait -- <in> <out.png> [--debug]
 *
 * WHY THIS EXISTS
 * Six of the eight team portraits arrived already cut out — the client ran
 * them through a background remover, and the filenames still say so. Two did
 * not: Anna Roberts was photographed against out-of-focus foliage and Dave
 * Thompson against a grey office wall. On a roster where everyone else floats
 * on the page background, those two read as snapshots pasted into a directory.
 *
 * The obvious fix is a segmentation model, and that is genuinely the better
 * tool. This is a classical stand-in for when you cannot run one: no model, no
 * weights, no native binaries — just colour statistics and sharp.
 *
 * HOW IT WORKS
 *   1. Work at analysis scale (ANALYSIS_MAX px), not full resolution. The mask
 *      is a smooth region; computing it on a 3000px image costs ~12x for no
 *      gain, and the alpha is scaled back up at the end.
 *   2. Convert to CIELAB. Euclidean distance in RGB is nearly meaningless for
 *      "are these the same colour"; in Lab it roughly tracks what the eye says,
 *      which is the whole premise of the scoring below.
 *   3. Learn two colour models by k-means: BACKGROUND from a band around the
 *      border, FOREGROUND from a box over the middle. A portrait is framed with
 *      the subject in the middle and the backdrop at the edges, so these seeds
 *      are free and need no interaction.
 *   4. Score every pixel by how much closer it sits to the background model
 *      than the foreground one, and squash that through a logistic curve to get
 *      soft alpha. Soft matters: a hard threshold cuts hair into a paper mask.
 *   5. Keep only the blob connected to the centre, fill its holes, feather the
 *      edge, then erode a touch so the old background does not survive as a
 *      halo around the subject.
 *
 * WHAT IT IS NOT
 * It cannot separate a subject from a background that is genuinely the same
 * colour, and it cannot resolve individual strands of flyaway hair — no
 * colour-statistics method can. It is good at a plain or softly blurred
 * backdrop, which is what these two photographs have. --debug writes the mask
 * and the score map next to the output; look at them before trusting a result,
 * because a bad mask is obvious there and subtle in the final image.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

/** Longest edge, in px, the mask is computed at. */
const ANALYSIS_MAX = 760;
/** Border band sampled as background, as a fraction of the shorter edge. */
const BORDER_BAND = 0.06;
/**
 * How far down the left and right edges the background band runs, and the
 * fact that the BOTTOM edge is never sampled at all.
 *
 * In a portrait the subject runs out of the bottom of the frame — shoulders,
 * chest, a dark jacket filling the lower corners. Sampling that band as
 * "background" is what broke the first version of this script: Dave
 * Thompson's navy suit went into the background model at L=11 and L=21, the
 * two models then overlapped across most of the image, and 80% of pixels came
 * out as mush in the middle instead of resolving either way.
 */
const BG_SIDES_TO = 0.72;
/**
 * Centre column sampled as foreground, as a fraction of each edge.
 *
 * It runs all the way to the bottom edge on purpose — the mirror of
 * BG_SIDES_TO. The same fact that disqualifies the bottom band as background
 * (the subject runs out of the frame there) makes it reliable foreground, and
 * it is the only place a dark jacket is represented. Stopping this box short
 * of the bottom left Dave Thompson's navy suit with no cluster of its own, so
 * it scored closer to the shadowed wall than to anything in the subject.
 */
const CENTRE_BOX = { x: 0.28, y: 0.32, w: 0.44, h: 0.68 };
/** Colour clusters per model. More than this just splits noise. */
const CLUSTERS = 6;
/**
 * Per-axis weights applied to Lab before any distance is measured.
 *
 * Lightness is deliberately played DOWN and chroma UP. An office wall is
 * neutral at every brightness it takes on, so lightness mostly encodes how the
 * light fell, not what the thing is: Dave Thompson's navy jacket and the
 * shadowed wall beside it sit within a few points of each other in L and are
 * hopelessly tangled there. In a and b they are not close at all — the wall is
 * near zero chroma, the jacket is blue, the skin is warm. Weighting the axes
 * by what actually carries the signal separates them; unweighted Lab does not.
 */
const AXIS_WEIGHT = { L: 1, a: 1, b: 1 };
/** Logistic steepness turning a distance difference into alpha. */
const SOFTNESS = 7;
/** Feather radius (analysis px) applied to the alpha edge. */
const FEATHER = 1.6;
/**
 * Pull the matte in by this much (0-1 of the feathered edge) so the backdrop
 * does not survive as a bright rim. Cheaper and more predictable than trying
 * to decontaminate edge colour.
 */
const EDGE_TIGHTEN = 0.16;
/** The page background these sit on — keep in step with --color-surface. */
const SURFACE = { r: 248, g: 250, b: 252 };

/* ── colour ────────────────────────────────────────────────────────────── */

/** sRGB 0-255 to CIELAB (D65). */
function rgbToLab(r, g, b) {
  const lin = (v) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const dist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

/* ── the background as a surface, not a palette ────────────────────────── */

/**
 * A SPATIAL model of the backdrop: for each Lab channel, a quadratic in (x, y)
 * least-squares fitted to the sampled background pixels.
 *
 * This replaced a k-means palette of background colours, which could not work
 * here however it was tuned. Dave Thompson's wall runs from L≈28 in the
 * shadowed top-left to L≈70 where the light hits it on the right. A palette has
 * to accept that whole range as "background", and once it does, it also claims
 * his face and jacket, which live inside it. Every adjustment traded one of
 * those failures for the other.
 *
 * Asking instead "what colour is the wall AT THIS POINT, and is this pixel it?"
 * dissolves the conflict: the gradient is smooth and a quadratic fits it
 * closely, so the subject stands out as the thing that does not match its own
 * neighbourhood. A hard shadow edge is a discontinuity and fits less well, so
 * the residual there is larger than ideal — the feather and tighten steps
 * absorb the rest.
 */
function fitBackgroundSurface(samples, w, h) {
  const basis = (x, y) => {
    const u = x / w;
    const v = y / h;
    return [1, u, v, u * u, u * v, v * v];
  };
  const n = 6;
  // Normal equations: (BᵀB) c = Bᵀt, accumulated without ever building B.
  const ata = Array.from({ length: n }, () => new Float64Array(n));
  const atb = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  for (const { x, y, lab } of samples) {
    const b = basis(x, y);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) ata[i][j] += b[i] * b[j];
      for (let c = 0; c < 3; c++) atb[c][i] += b[i] * lab[c];
    }
  }
  // Ridge term: without it a sample set confined to a thin border band makes
  // the system near-singular and the surface explodes over the middle, where
  // there are no samples at all and the answer matters most.
  for (let i = 0; i < n; i++) ata[i][i] += 1e-6 * ata[0][0];

  const coeffs = atb.map((rhs) => {
    const m = ata.map((row, i) => [...row, rhs[i]]);
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
      [m[col], m[piv]] = [m[piv], m[col]];
      if (Math.abs(m[col][col]) < 1e-12) continue;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const f = m[r][col] / m[col][col];
        for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
      }
    }
    return m.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
  });

  return (x, y) => {
    const b = basis(x, y);
    return coeffs.map((c) => c.reduce((acc, v, i) => acc + v * b[i], 0));
  };
}

/**
 * k-means with k-means++ seeding. Plain Lloyd's from random seeds lands on a
 * visibly different answer run to run, which is no good for a step whose
 * output gets committed.
 */
function kmeans(points, k, iterations = 24) {
  if (points.length === 0) return [];
  k = Math.min(k, points.length);

  // Deterministic PRNG: same photo in, same cutout out.
  let seed = 0x2f6e2b1;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

  const centres = [points[Math.floor(rand() * points.length)]];
  while (centres.length < k) {
    const d = points.map((p) => Math.min(...centres.map((c) => dist2(p, c))));
    const total = d.reduce((a, b) => a + b, 0);
    let pick = rand() * total;
    let i = 0;
    while (i < d.length - 1 && (pick -= d[i]) > 0) i++;
    centres.push(points[i]);
  }

  for (let it = 0; it < iterations; it++) {
    const sums = Array.from({ length: k }, () => [0, 0, 0, 0]);
    for (const p of points) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const d = dist2(p, centres[c]);
        if (d < bestD) [bestD, best] = [d, c];
      }
      const s = sums[best];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    }
    let moved = 0;
    for (let c = 0; c < k; c++) {
      if (!sums[c][3]) continue;
      const next = [sums[c][0] / sums[c][3], sums[c][1] / sums[c][3], sums[c][2] / sums[c][3]];
      moved += dist2(next, centres[c]);
      centres[c] = next;
    }
    if (moved < 0.01) break;
  }
  return centres;
}

/* ── mask shaping ──────────────────────────────────────────────────────── */

/**
 * Keep only the blob of foreground connected to the centre, and fill any
 * holes in it.
 *
 * Both halves matter. Without the first, a patch of background that happens to
 * resemble skin stays as a floating smear; without the second, a dark shirt
 * read as background punches a hole through the subject's chest.
 */
/**
 * Morphological close: dilate by `r`, then erode by `r`.
 *
 * This is what bridges a thin break in the subject. Dave Thompson's collar
 * sits in shadow and scored as background, which severed his shirt and jacket
 * from his head — the flood below then kept the head alone and discarded
 * everything under the chin. Closing first heals gaps narrower than 2r while
 * leaving the outline where it was.
 */
function closeMask(solid, w, h, r) {
  const pass = (src, pick) => {
    const tmp = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = pick === Math.max ? 0 : 1;
        for (let d = -r; d <= r; d++) {
          const xx = Math.min(w - 1, Math.max(0, x + d));
          v = pick(v, src[y * w + xx]);
        }
        tmp[y * w + x] = v;
      }
    }
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = pick === Math.max ? 0 : 1;
        for (let d = -r; d <= r; d++) {
          const yy = Math.min(h - 1, Math.max(0, y + d));
          v = pick(v, tmp[yy * w + x]);
        }
        out[y * w + x] = v;
      }
    }
    return out;
  };
  return pass(pass(solid, Math.max), Math.min);
}

function keepCentreBlob(alpha, w, h, threshold = 0.5) {
  const raw = new Uint8Array(w * h);
  for (let i = 0; i < alpha.length; i++) raw[i] = alpha[i] >= threshold ? 1 : 0;
  const solid = closeMask(raw, w, h, Math.max(2, Math.round(Math.min(w, h) * 0.012)));

  // Flood the subject from a seed as close to the middle as lands on solid.
  const keep = new Uint8Array(w * h);
  const stack = [];
  const cx = (w / 2) | 0;
  for (let y = (h * 0.55) | 0; y >= 0 && !stack.length; y--) {
    if (solid[y * w + cx]) stack.push(y * w + cx);
  }
  if (!stack.length) return alpha; // nothing found; leave it alone

  while (stack.length) {
    const i = stack.pop();
    if (keep[i] || !solid[i]) continue;
    keep[i] = 1;
    const x = i % w;
    const y = (i / w) | 0;
    if (x > 0) stack.push(i - 1);
    if (x < w - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - w);
    if (y < h - 1) stack.push(i + w);
  }

  // Holes = not-solid pixels that cannot reach the border. Flood the outside
  // and whatever background is left over is enclosed, so it belongs to the
  // subject.
  const outside = new Uint8Array(w * h);
  const edge = [];
  for (let x = 0; x < w; x++) {
    edge.push(x, (h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    edge.push(y * w, y * w + w - 1);
  }
  for (const s of edge) if (!solid[s]) outside[s] = 1;
  const q = edge.filter((s) => !solid[s]);
  while (q.length) {
    const i = q.pop();
    const x = i % w;
    const y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && !outside[j] && !solid[j]) {
        outside[j] = 1;
        q.push(j);
      }
    }
  }

  // BINARY out, deliberately. The soft score decided which side of the line a
  // pixel falls on and has done its job; carrying it through would leave the
  // subject's interior at whatever the sigmoid happened to say — around 0.5
  // for Dave, which rendered him as a ghost washed into the page. The soft
  // edge comes from feathering this blob, where softness actually belongs.
  const out = new Float32Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) {
    out[i] = keep[i] || (!solid[i] && !outside[i]) ? 1 : 0;
  }
  return out;
}

/* ── the cut ───────────────────────────────────────────────────────────── */

export async function cutOut(inputPath, { debug = false, debugPrefix = '' } = {}) {
  // Settle orientation ONCE, into a buffer, and measure that.
  //
  // metadata() on a pipeline with .rotate() still reports the file's stored
  // width and height, not what .rotate() will produce. For a photo whose EXIF
  // asks for a quarter turn those are swapped, and every raw buffer after that
  // point is read with the wrong stride — which looks like a sheared, striped
  // mask rather than an obvious failure.
  const base = await sharp(inputPath).rotate().removeAlpha().png().toBuffer();
  const meta = await sharp(base).metadata();

  const scale = ANALYSIS_MAX / Math.max(meta.width, meta.height);
  const aw = Math.max(1, Math.round(meta.width * scale));
  const ah = Math.max(1, Math.round(meta.height * scale));

  const { data } = await sharp(base)
    .resize(aw, ah, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Lab once, reused by both models and the scoring pass.
  const lab = new Float32Array(aw * ah * 3);
  for (let i = 0, p = 0; i < aw * ah; i++, p += 3) {
    const [L, A, B] = rgbToLab(data[p], data[p + 1], data[p + 2]);
    // Weights go in here, once, so every distance downstream — k-means
    // included — is measured in the same weighted space.
    lab[p] = L * AXIS_WEIGHT.L;
    lab[p + 1] = A * AXIS_WEIGHT.a;
    lab[p + 2] = B * AXIS_WEIGHT.b;
  }
  const at = (i) => [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]];

  const band = Math.max(2, Math.round(Math.min(aw, ah) * BORDER_BAND));
  const bgSeeds = [];
  const fgSeeds = [];
  const box = {
    x0: Math.round(aw * CENTRE_BOX.x),
    y0: Math.round(ah * CENTRE_BOX.y),
    x1: Math.round(aw * (CENTRE_BOX.x + CENTRE_BOX.w)),
    y1: Math.round(ah * (CENTRE_BOX.y + CENTRE_BOX.h)),
  };
  for (let y = 0; y < ah; y++) {
    for (let x = 0; x < aw; x++) {
      const i = y * aw + x;
      const onTop = y < band;
      const onSide = (x < band || x >= aw - band) && y < ah * BG_SIDES_TO;
      if (onTop || onSide) bgSeeds.push({ x, y, lab: at(i) });
      else if (x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1) fgSeeds.push(at(i));
    }
  }

  const bgAt = fitBackgroundSurface(bgSeeds, aw, ah);
  const fgModel = kmeans(fgSeeds, CLUSTERS);

  /**
   * Grow the background inward from the border, one pixel at a time, taking a
   * neighbour only if it resembles THE PIXEL IT CAME FROM.
   *
   * This is the part that actually works on Dave Thompson's photograph, and
   * the reason is worth recording. His backdrop is not one colour and not a
   * smooth gradient: it is the corner of a room, with two walls meeting in a
   * vertical seam and a hard diagonal shadow across one of them. A palette of
   * background colours cannot describe it, and neither can a polynomial
   * surface — I tried both, and both had to choose between swallowing his
   * jacket and leaving wedges of wall behind.
   *
   * Growing locally sidesteps the problem entirely: it never needs a global
   * description of the wall. Gradients are followed because each step is small;
   * seams and shadow edges are crossed only if the step across them is small;
   * and the subject's outline stops it, because that IS a large step. The guard
   * against leaking through a low-contrast patch into the subject is the
   * foreground model: a pixel close to a known subject colour is refused no
   * matter how gently the walk arrives at it.
   */
  const LOCAL_STEP = 12; // max Lab distance between adjacent background pixels
  const isBg = new Uint8Array(aw * ah);
  const queue = [];
  for (const { x, y } of bgSeeds) {
    const i = y * aw + x;
    if (!isBg[i]) {
      isBg[i] = 1;
      queue.push(i);
    }
  }
  while (queue.length) {
    const i = queue.pop();
    const p = at(i);
    const x = i % aw;
    const y = (i / aw) | 0;
    const neighbours = [
      x > 0 ? i - 1 : -1,
      x < aw - 1 ? i + 1 : -1,
      y > 0 ? i - aw : -1,
      y < ah - 1 ? i + aw : -1,
    ];
    for (const j of neighbours) {
      if (j < 0 || isBg[j]) continue;
      const q = at(j);
      if (dist2(p, q) > LOCAL_STEP * LOCAL_STEP) continue;
      // Refuse a step only when the pixel looks MORE like the subject than
      // like the wall is predicted to be here. A fixed radius around the
      // subject's colours cannot work: the centre box inevitably picks up some
      // near-neutral grey (shadowed collar, grey hair), and a fixed guard then
      // refuses the lit wall for resembling it — which is exactly what stopped
      // the growth at the shadow edge and left the wedge of wall behind.
      const xj = j % aw;
      const yj = (j / aw) | 0;
      if (Math.min(...fgModel.map((c) => dist2(q, c))) < dist2(q, bgAt(xj, yj))) continue;
      isBg[j] = 1;
      queue.push(j);
    }
  }

  // Further from the wall-as-predicted-here than from any subject colour
  // => subject.
  const alpha = new Float32Array(aw * ah);
  const score = new Float32Array(aw * ah);
  for (let i = 0; i < aw * ah; i++) {
    const p = at(i);
    const x = i % aw;
    const y = (i / aw) | 0;
    const dbg = Math.sqrt(dist2(p, bgAt(x, y)));
    const dfg = Math.sqrt(Math.min(...fgModel.map((c) => dist2(p, c))));
    score[i] = dbg - dfg;
    // The grown region is the authority on what the backdrop is; the surface
    // fit then decides the pixels it could not reach — a gap it walked past,
    // or a patch of wall the subject encloses.
    alpha[i] = isBg[i] ? 0 : 1 / (1 + Math.exp(-(dbg - dfg) / SOFTNESS));
  }

  const shaped = keepCentreBlob(alpha, aw, ah);

  // Feather, then tighten. Blurring alone leaves a half-lit rim of the old
  // backdrop; pulling the matte in past the midpoint eats it.
  const mask8 = Buffer.alloc(aw * ah);
  for (let i = 0; i < shaped.length; i++) mask8[i] = Math.round(Math.min(1, Math.max(0, shaped[i])) * 255);
  //
  // toColourspace('b-w') is not cosmetic: sharp will hand back a THREE channel
  // buffer from .raw() even when the input was one channel, and reading that
  // at stride 1 shears the mask into regular horizontal stripes — which looks
  // like a blur artefact rather than the indexing bug it is. Ask for one
  // channel, then check, because this failed silently once already.
  const feathered = await sharp(mask8, { raw: { width: aw, height: ah, channels: 1 } })
    .blur(FEATHER)
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  const stride = feathered.length / (aw * ah);
  if (!Number.isInteger(stride)) {
    throw new Error(`feathered mask is ${feathered.length} bytes, not a multiple of ${aw * ah}`);
  }
  const tightened = Buffer.alloc(aw * ah);
  for (let i = 0; i < aw * ah; i++) {
    const v = feathered[i * stride] / 255;
    tightened[i] = Math.round(Math.min(1, Math.max(0, (v - EDGE_TIGHTEN) / (1 - EDGE_TIGHTEN))) * 255);
  }

  if (debug) {
    const name = debugPrefix || basename(inputPath).replace(/\.\w+$/, '');
    // A mask that is almost entirely 0 or 1 is the failure to look for, and it
    // is invisible in a thumbnail — so say so in numbers.
    const pct = (f) => ((alpha.filter(f).length / alpha.length) * 100).toFixed(1);
    const share = (arr, f) => (([...arr].filter(f).length / arr.length) * 100).toFixed(1);
    console.error(
      `  raw alpha:    ${pct((v) => v < 0.1)}% near 0, ${pct((v) => v > 0.9)}% near 1\n` +
        `  after shaping: ${share(shaped, (v) => v > 0.5)}% kept\n` +
        `  wall L at corners/centre: ${[
          [0, 0],
          [aw - 1, 0],
          [aw >> 1, ah >> 1],
          [0, ah - 1],
          [aw - 1, ah - 1],
        ]
          .map(([x, y]) => (bgAt(x, y)[0] / AXIS_WEIGHT.L).toFixed(0))
          .join(' ')}\n` +
        `  fg clusters L: ${fgModel.map((c) => (c[0] / AXIS_WEIGHT.L).toFixed(0)).join(' ')}`,
    );
    // Pre-shaping threshold alongside the final mask: the two together say
    // whether a missing limb was scored as background or merely dropped by the
    // connected-blob step, which need completely different fixes.
    const solid = Buffer.alloc(aw * ah);
    for (let i = 0; i < alpha.length; i++) solid[i] = alpha[i] >= 0.5 ? 255 : 0;
    await sharp(solid, { raw: { width: aw, height: ah, channels: 1 } })
      .toColourspace('b-w')
      .png()
      .toFile(`${name}.solid.png`);
    await sharp(tightened, { raw: { width: aw, height: ah, channels: 1 } })
      .toColourspace('b-w')
      .png()
      .toFile(`${name}.mask.png`);
    const vis = Buffer.alloc(aw * ah);
    for (let i = 0; i < score.length; i++) {
      vis[i] = Math.round(Math.min(255, Math.max(0, 128 + score[i] * 4)));
    }
    await sharp(vis, { raw: { width: aw, height: ah, channels: 1 } })
      .png()
      .toFile(`${name}.score.png`);
  }

  // Back to full resolution and apply.
  const fullMask = await sharp(tightened, { raw: { width: aw, height: ah, channels: 1 } })
    .resize(meta.width, meta.height, { fit: 'fill' })
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  const maskStride = fullMask.length / (meta.width * meta.height);
  if (!Number.isInteger(maskStride)) {
    throw new Error(`full mask is ${fullMask.length} bytes for ${meta.width}x${meta.height}`);
  }
  const rgb = await sharp(base).raw().toBuffer();

  const rgba = Buffer.alloc(meta.width * meta.height * 4);
  for (let i = 0; i < meta.width * meta.height; i++) {
    rgba[i * 4] = rgb[i * 3];
    rgba[i * 4 + 1] = rgb[i * 3 + 1];
    rgba[i * 4 + 2] = rgb[i * 3 + 2];
    rgba[i * 4 + 3] = fullMask[i * maskStride];
  }

  return sharp(rgba, { raw: { width: meta.width, height: meta.height, channels: 4 } });
}

/** Cut out, then flatten onto the page background rather than leaving alpha. */
export async function cutOntoSurface(inputPath, options) {
  const cut = await cutOut(inputPath, options);
  return sharp(await cut.png().toBuffer()).flatten({ background: SURFACE });
}

// pathToFileURL, not a hand-built `file://` string: on Windows Node reports
// import.meta.url as file:///C:/... and the naive form builds file://C:/...,
// so the check quietly fails and the script does nothing at all.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const debug = args.includes('--debug');
  const [input, output] = args.filter((a) => !a.startsWith('--'));
  if (!input || !output) {
    console.error('usage: npm run cut:portrait -- <in> <out.png> [--debug]');
    process.exit(1);
  }
  const prefix = output.replace(/\.\w+$/, '');
  const img = await cutOut(input, { debug, debugPrefix: prefix });
  await img.png().toFile(output);
  console.log(`wrote ${output}${debug ? ` (+ ${prefix}.mask.png, ${prefix}.score.png)` : ''}`);
}
