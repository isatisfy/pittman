/**
 * ─────────────────────────────────────────────────────────────────────────────
 * FLATTEN THE BUYING-GROUP LOGOS ONTO THEIR BACKGROUND
 * ─────────────────────────────────────────────────────────────────────────────
 *   npm run flatten:logos
 *
 * WHY THIS EXISTS
 * PageSpeed Insights flagged two of the association logos in the homepage
 * marquee as oversized — dpa.webp at 9.5 KB and ibc.webp at 6.8 KB. Those are
 * marks that DISPLAY at 64x48 and 132x31. Nine kilobytes for twelve thousand
 * pixels is close to uncompressed, and the usual levers did nothing:
 *
 *   dpa, 128w:   q80 9.5 KB    q65 8.7 KB    q50 8.3 KB    lossless 16.8 KB
 *
 * Quality was not the problem. The alpha channel was. WebP stores alpha
 * separately from colour, and for a flat logo with anti-aliased edges across
 * a wide transparent field that channel costs more than the picture does.
 * Flattening the transparency onto the colour the logo actually sits on
 * removes the channel entirely:
 *
 *   ten logos:   with alpha 82.6 KB  ->  flattened 32.9 KB   (-60%)
 *
 * WHY IT IS SAFE HERE, AND WHERE IT WOULD NOT BE
 * These ten are used in exactly one place — the marquee inside Audiences on
 * the homepage, which sits directly on a section with bg-background. One
 * known, solid colour behind them, so a baked-in background is invisible.
 *
 * The manufacturer logos in src/assets/images/manufacturers are NOT treated
 * this way and must not be. They appear on bg-surface in the homepage strip
 * and on bg-background in the cards on /manufacturers. Baking either colour
 * in would draw a faint rectangle around every logo on the other page. If
 * those two backgrounds are ever unified, the same trick is worth about as
 * much again — until then, leave them transparent.
 *
 * REVERSIBILITY
 * This rewrites the PNGs in place. The transparent originals are in git
 * history; `git log --` the file to get one back. Re-running on an already
 * flattened file is a no-op, so it is safe in a loop or a hook.
 *
 * IF THE MARQUEE EVER MOVES to a dark band or a tinted section, these logos
 * will show white boxes. Restore the originals from git and re-run this with
 * BACKGROUND changed to the new colour.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import sharp from 'sharp';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'src/assets/images/buying-groups');

/**
 * --color-background from src/styles/theme.css. The Audiences section the
 * marquee lives in is bg-background; keep this in step with that token if it
 * ever changes.
 */
const BACKGROUND = '#FFFFFF';

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

const files = (await readdir(DIR)).filter((f) => /\.png$/i.test(f)).sort();

if (files.length === 0) {
  console.error(`No PNGs in ${DIR}`);
  process.exit(1);
}

let before = 0;
let after = 0;
let flattened = 0;

for (const file of files) {
  const full = path.join(DIR, file);
  const original = await readFile(full);
  const meta = await sharp(original).metadata();

  before += original.length;

  if (!meta.hasAlpha) {
    after += original.length;
    console.log(`  ${file.padEnd(14)} already opaque, left alone`);
    continue;
  }

  // The resize/encode here is only so the saving can be reported honestly in
  // the units that actually ship. What gets WRITTEN is a full-size opaque PNG;
  // Astro's own pipeline does the resizing and the WebP encoding at build.
  const opaque = await sharp(original).flatten({ background: BACKGROUND }).png().toBuffer();
  await writeFile(full, opaque);

  const webpBefore = await sharp(original).webp({ quality: 80 }).toBuffer();
  const webpAfter = await sharp(opaque).webp({ quality: 80 }).toBuffer();

  after += opaque.length;
  flattened += 1;

  console.log(
    `  ${file.padEnd(14)} flattened — as webp ${kb(webpBefore.length)} -> ${kb(webpAfter.length)}`,
  );
}

console.log(
  `\n${flattened} of ${files.length} flattened onto ${BACKGROUND}. ` +
    `PNG sources ${kb(before)} -> ${kb(after)}.`,
);
console.log('The number that matters is the WebP each one builds to — see above.');
