import { test, expect } from '@playwright/test';

/**
 * Text contrast, measured rather than eyeballed.
 *
 * This exists because of one badge. "PRIMARY FOCUS" on the homepage was gold
 * text on a pale gold chip and composited to 4.46:1 against a requirement of
 * 4.5 — failing by four hundredths, invisible to anyone reading the markup,
 * and caught only when PageSpeed Insights ran over the deployed site. Nothing
 * about the source said "this fails": both colours are design-system tokens
 * and both are fine on their own.
 *
 * HOW IT MEASURES
 * The hard part is the background. A colour like bg-accent/20 is translucent,
 * so the real background is that tint composited over the card, over the
 * section, over the body — and Tailwind v4 emits it as oklab(), which no
 * hand-rolled rgb() parser will read. Both problems go away by handing the
 * work to the browser: paint each layer onto a canvas in order and read the
 * pixel back. That is the same compositing the user's screen does.
 *
 * WHAT IT SKIPS, AND WHY THAT IS HONEST
 * Text sitting on a background IMAGE cannot be measured this way — there is no
 * single background colour to measure against. Those elements are counted and
 * reported rather than silently passed, so the count going up is visible.
 *
 * This is a floor, not a guarantee of good design. It catches regressions of
 * exactly the kind that produced it.
 */

/** Pages worth guarding: every distinct layout and colour band on the site. */
const PAGES = [
  '/',
  '/about/pittman-industrial-marketing',
  '/about/our-team',
  '/products',
  '/services',
  '/services/request',
  '/manufacturers',
  '/contact',
];

interface Failure {
  text: string;
  tag: string;
  cls: string;
  px: number;
  bold: boolean;
  ratio: number;
  need: number;
  fg: string;
  bg: number[];
}

interface Result {
  scanned: number;
  skippedOverImage: number;
  failures: Failure[];
}

/**
 * Runs in the page. Returns every text element whose contrast is below the
 * WCAG AA threshold for its size.
 */
/* eslint-disable */
function scanPage(): Result {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 8;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  /** Paint the layers outermost-first and read the resulting pixel. */
  const composite = (layers: string[]): number[] => {
    ctx.clearRect(0, 0, 8, 8);
    for (const colour of layers) {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 8, 8);
    }
    const d = ctx.getImageData(4, 4, 1, 1).data;
    return [d[0], d[1], d[2]];
  };

  const luminance = (c: number[]): number => {
    const f = (v: number) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };

  const contrast = (a: number[], b: number[]): number => {
    const [l1, l2] = [luminance(a), luminance(b)];
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const transparent = (c: string) => !c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)';

  const failures: Failure[] = [];
  let scanned = 0;
  let skippedOverImage = 0;

  const elements = [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    if (!el.offsetParent && style.position !== 'fixed') return false;
    // Only elements holding their own text; a wrapper would be measured twice.
    return [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim().length > 1);
  });

  for (const el of elements) {
    const style = getComputedStyle(el);

    // Build the background stack, and bail out if anything in it is an image.
    const layers: string[] = [];
    let overImage = false;
    for (let n: HTMLElement | null = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage && s.backgroundImage !== 'none') overImage = true;
      if (!transparent(s.backgroundColor)) layers.push(s.backgroundColor);
    }
    if (overImage) {
      skippedOverImage += 1;
      continue;
    }
    layers.push('white'); // the canvas starts transparent; the page does not
    layers.reverse();

    scanned += 1;

    const px = parseFloat(style.fontSize);
    const bold = parseInt(style.fontWeight, 10) >= 700;
    // WCAG "large text": 24px, or 18.66px when bold.
    const need = px >= 24 || (bold && px >= 18.66) ? 3 : 4.5;

    const fg = composite([...layers, style.color]);
    const bg = composite(layers);
    const ratio = Math.round(contrast(fg, bg) * 100) / 100;

    if (ratio < need) {
      failures.push({
        text: el.textContent!.trim().slice(0, 50),
        tag: el.tagName.toLowerCase(),
        cls: (el.className || '').toString().slice(0, 60),
        px,
        bold,
        ratio,
        need,
        fg: style.color,
        bg,
      });
    }
  }

  return { scanned, skippedOverImage, failures };
}
/* eslint-enable */

for (const path of PAGES) {
  test(`every piece of text on ${path} meets WCAG AA contrast`, async ({ page }) => {
    await page.goto(path);
    // The fonts change nothing about colour, but waiting avoids measuring a
    // frame where a web font has not applied and the weight is still 400.
    await page.evaluate(() => document.fonts.ready);

    const { scanned, skippedOverImage, failures } = await page.evaluate(scanPage);

    // A page where nothing was measurable would pass vacuously.
    expect(scanned, `nothing measurable on ${path}`).toBeGreaterThan(10);

    if (skippedOverImage > 0) {
      console.log(`${path}: ${skippedOverImage} element(s) over a background image, not measured`);
    }

    const report = failures
      .map(
        (f) =>
          `  ${f.ratio}:1 (needs ${f.need}) — "${f.text}"\n` +
          `    <${f.tag} class="${f.cls}"> ${f.px}px${f.bold ? ' bold' : ''}\n` +
          `    ${f.fg} on rgb(${f.bg.join(', ')})`,
      )
      .join('\n');

    expect(failures, `contrast failures on ${path}:\n${report}`).toHaveLength(0);
  });
}
