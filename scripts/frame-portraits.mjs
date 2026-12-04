/**
 * ─────────────────────────────────────────────────────────────────────────────
 * PORTRAIT FRAMER
 * ─────────────────────────────────────────────────────────────────────────────
 * Run:  npm run frame:portraits -- <folder-of-source-images>
 * Out:  src/assets/images/team/<slug>.(png|jpg)  — 360x360, committed
 *
 * The team photos come from the current site in two different shapes, and the
 * roster only looks like a roster if they end up the same size, cropped to the
 * same part of the body, on the same background:
 *
 *   CUTOUTS  Studio shots with the background already removed, 500x500 with
 *            transparency. Trimmed to the subject, scaled so the shoulders
 *            span most of the frame, and cut off at the chest.
 *
 *   PHOTOS   Ordinary photographs — Dave's and Anna's. There is no subject
 *            to trim to, so these carry an explicit crop box measured by eye,
 *            in source pixels. Nothing clever: a face detector would be a
 *            dependency and a surprise, and there are eight of these.
 *
 * SOURCES are not in this repository. They are the client's own images and
 * they are large; the framed output is what the site needs. Each entry below
 * records the URL it came from, so the folder can be rebuilt:
 *
 *   mkdir portraits && cd portraits
 *   curl -O <url>   # for each url listed in SOURCES
 *   cd .. && npm run frame:portraits -- ./portraits
 *
 * Re-running is safe: a source that is not in the folder is skipped with a
 * note, so you can reframe one person without fetching all eight.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(HERE, '../src/assets/images/team');

/** Output size. The page never shows them larger than 180px, so this is 2x. */
const SIZE = 360;

/**
 * The page background the cutouts sit on, so a transparent PNG does not go
 * grey on top of a card. Matches --color-surface in src/styles/theme.css; if
 * that changes, this has to change with it.
 */
const BACKDROP = '#f8fafc';

/** How much of the frame's width the subject's shoulders should span. */
const SHOULDER_SPAN = 0.94;
/** Gap above the head, as a fraction of the frame. */
const HEADROOM = 0.05;

const SOURCES = [
  {
    slug: 'john-pittman',
    kind: 'cutout',
    file: 'John-2-PixTeller-removebg-preview.png',
    url: 'https://www.pittmanindustrial.com/storage/John-2-PixTeller-removebg-preview.png',
  },
  {
    slug: 'amanda-hudson',
    kind: 'cutout',
    file: 'Amanda-PixTeller-removebg-preview-removebg-preview.png',
    url: 'https://www.pittmanindustrial.com/storage/Amanda-PixTeller-removebg-preview-removebg-preview.png',
  },
  {
    slug: 'liz-pittman',
    kind: 'cutout',
    file: 'Liz-PixTeller-removebg-preview.png',
    url: 'https://www.pittmanindustrial.com/storage/Liz-PixTeller-removebg-preview.png',
  },
  {
    slug: 'anna-roberts',
    kind: 'photo',
    file: 'Anna-pic.jpg',
    url: 'https://www.pittmanindustrial.com/storage/Anna-pic.jpg',
    // 1696x3263 and already cropped tight: her head is cut at the top of the
    // frame and her chin sits at 63% of its height, so it has to be widened
    // rather than cropped. See framePadded.
    pad: { side: 2600, top: 450 },
  },
];

/**
 * Trim the transparent border, scale the subject to the frame, and cut.
 *
 * sharp's trim() reports where it cut from, which is the only way to know how
 * wide the subject actually is — a 500x500 cutout is mostly empty, so scaling
 * the file rather than the person gives every portrait a different head size.
 * That was the original fault with these: one of them sat noticeably smaller
 * than the rest and looked like a different kind of photograph.
 */
async function frameCutout(src) {
  const trimmed = sharp(src).trim({ threshold: 1 });
  const { data, info } = await trimmed.toBuffer({ resolveWithObject: true });

  const scale = (SIZE * SHOULDER_SPAN) / info.width;
  const width = Math.round(info.width * scale);
  const height = Math.round(info.height * scale);

  const left = Math.round((SIZE - width) / 2);
  const top = Math.round(SIZE * HEADROOM);

  // The scaled subject is taller than the frame, so it has to be clipped.
  // sharp refuses to composite an image larger than its canvas, and it
  // applies extract BEFORE composite within one pipeline — so cropping and
  // compositing in a single chain crops the canvas first and then rejects the
  // subject. Two passes: compose at full height, then cut to the frame.
  const canvasH = Math.max(SIZE, top + height);
  const scaled = await sharp(data, { limitInputPixels: false })
    .resize(width, height)
    .toBuffer();

  const composed = await sharp({
    create: { width: SIZE, height: canvasH, channels: 4, background: BACKDROP },
  })
    .composite([{ input: scaled, left: Math.max(0, left), top }])
    .png()
    .toBuffer();

  return sharp(composed)
    .extract({ left: 0, top: 0, width: SIZE, height: SIZE })
    .flatten({ background: BACKDROP });
}

/** An ordinary photograph: take the crop box as given and resize it. */
function framePhoto(src, crop) {
  return sharp(src).extract(crop).resize(SIZE, SIZE).flatten({ background: BACKDROP });
}

/** Width of the edge slice the side padding is grown from, in source pixels. */
const EDGE_STRIP = 60;

/**
 * A photograph too narrow to crop square, widened on both sides.
 *
 * Anna's photo is 1696x3263 and already cropped tight: the top of her head is
 * cut off in the source and her chin sits at 63% of its height, so her head
 * is wider than any square we can take out of it. Every straight square crop
 * either loses the chin or turns into a face close-up that looks nothing like
 * the rest of the roster. The picture has to get wider, not smaller.
 *
 * WHAT DID NOT WORK, since the obvious things are obvious:
 *   - Filling the square with a blurred, enlarged copy of the whole photo.
 *     The copy is recognisably her, so the result is a strip of duplicated
 *     hair down each side.
 *   - sharp's extendWith: 'copy'. Replicating one column of pixels for 780 of
 *     them gives hard horizontal banding.
 *
 * What works is between the two: take a narrow slice of each edge, stretch it
 * across the padding and blur it hard. Her background is already out of focus
 * there, so it continues as a soft wash of the right colours with nothing in
 * it to recognise.
 *
 * `side` is the square's size in source pixels and `top` where it starts, both
 * measured by eye against a percentage grid laid over the source.
 */
async function framePadded(src, { side, top }) {
  const { width, height } = await sharp(src).metadata();
  if (top + side > height) {
    throw new Error(`pad box runs past the bottom of ${src} (${top}+${side} > ${height})`);
  }
  if (side <= width) {
    throw new Error(`${src} is already ${width}px wide — it needs a crop, not padding`);
  }

  const pad = Math.round((side - width) / 2);
  const body = await sharp(src)
    .extract({ left: 0, top, width, height: side })
    .jpeg({ quality: 95 })
    .toBuffer();

  const wash = async (left) =>
    sharp(await sharp(body).extract({ left, top: 0, width: EDGE_STRIP, height: side }).toBuffer())
      .resize(pad, side, { fit: 'fill' })
      .blur(Math.round(side / 25))
      .jpeg({ quality: 95 })
      .toBuffer();

  const composed = await sharp({
    create: { width: side, height: side, channels: 3, background: BACKDROP },
  })
    .composite([
      { input: await wash(0), left: 0, top: 0 },
      { input: await wash(width - EDGE_STRIP), left: side - pad, top: 0 },
      { input: body, left: pad, top: 0 },
    ])
    .jpeg({ quality: 95 })
    .toBuffer();

  return sharp(composed).resize(SIZE, SIZE).flatten({ background: BACKDROP });
}

const folder = process.argv[2];
if (!folder) {
  console.error('Usage: npm run frame:portraits -- <folder-of-source-images>');
  console.error('\nSource images (not in this repo):');
  for (const s of SOURCES) console.error(`  ${s.url}`);
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });

let made = 0;
for (const s of SOURCES) {
  const src = join(resolve(folder), s.file);
  if (!existsSync(src)) {
    console.log(`  skipped ${s.slug.padEnd(14)} (${s.file} not in the folder)`);
    continue;
  }

  let pipeline;
  if (s.kind === 'cutout') pipeline = await frameCutout(src);
  else if (s.pad) pipeline = await framePadded(src, s.pad);
  else pipeline = framePhoto(src, s.crop);

  // PNG for the cutouts so the flat backdrop stays flat; JPEG for photographs,
  // which compress far better and have no flat areas to band.
  const ext = s.kind === 'cutout' ? 'png' : 'jpg';
  const out = join(OUT_DIR, `${s.slug}.${ext}`);
  const info =
    ext === 'png'
      ? await pipeline.png({ compressionLevel: 9 }).toFile(out)
      : await pipeline.jpeg({ quality: 86, mozjpeg: true }).toFile(out);

  console.log(
    `  ${s.slug.padEnd(14)} -> ${s.slug}.${ext}  ${info.width}x${info.height}  ` +
      `${(info.size / 1024).toFixed(0)} KB`,
  );
  made++;
}

console.log(`\nframed ${made} of ${SOURCES.length}`);
