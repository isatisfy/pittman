/**
 * ─────────────────────────────────────────────────────────────────────────────
 * VERCEL.JSON SANITY CHECK
 * ─────────────────────────────────────────────────────────────────────────────
 * Runs automatically before every build — see the "prebuild" script.
 *
 * WHY
 * A deployment failed with:
 *
 *   The `vercel.json` schema validation failed with the following message:
 *   should NOT have additional property `_comment_redirects`
 *
 * JSON has no comments, so an explanation of the redirects had been parked in
 * a "_comment_redirects" key. Vercel's schema sets additionalProperties:false
 * and rejects the whole file, and it does that BEFORE running the build — so
 * nothing local caught it, the build never started, and the site silently
 * stayed on the previous deployment.
 *
 * Nothing about that is obvious from the file, which is why this exists: it is
 * cheap, it runs on every build, and it fails with the key name in the message.
 *
 * KEEPING THE LIST CURRENT
 * TOP_LEVEL is a copy of the property names in Vercel's published schema:
 *
 *   curl -s https://openapi.vercel.sh/vercel.json | node -e "..."
 *
 * It is vendored rather than fetched so the build does not need the network.
 * If Vercel adds a key and you want to use it, add it here too — the error
 * message says so, so nobody has to find this comment first.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FILE = resolve(HERE, '../vercel.json');
const SCHEMA_URL = 'https://openapi.vercel.sh/vercel.json';

/** Top-level properties Vercel's schema allows, as of 2026-12-04. */
const TOP_LEVEL = new Set([
  '$schema', 'alias', 'build', 'buildCommand', 'builds', 'bulkRedirectsPath',
  'bunVersion', 'ci', 'cleanUrls', 'crons', 'daemons', 'devCommand', 'env',
  'experimentalAtproto', 'experimentalBYOC', 'experimentalEnvironmentVariables',
  'experimentalServiceGroups', 'experimentalServices', 'experimentalServicesV2',
  'fluid', 'framework', 'functionFailoverRegions', 'functions', 'git', 'github',
  'headers', 'ignoreCommand', 'images', 'installCommand', 'manualProvisioning',
  'name', 'outputDirectory', 'passiveRegions', 'proxy', 'redirects', 'regions',
  'relatedProjects', 'rewrites', 'routes', 'schedules', 'scope', 'services',
  'skipMiddlewareRequestBody', 'trailingSlash', 'version', 'wildcard',
]);

let config;
try {
  config = JSON.parse(readFileSync(FILE, 'utf8'));
} catch (err) {
  console.error(`\nvercel.json is not valid JSON — Vercel will reject it.\n  ${err.message}\n`);
  process.exit(1);
}

const unknown = Object.keys(config).filter((key) => !TOP_LEVEL.has(key));

if (unknown.length) {
  const commentish = unknown.filter((key) => key.startsWith('_'));
  console.error(
    `\nvercel.json has ${unknown.length} key(s) Vercel's schema does not allow:\n` +
      unknown.map((k) => `  ${k}`).join('\n') +
      `\n\nIts schema sets additionalProperties:false, so the deployment fails ` +
      `before\nthe build starts and the site stays on the previous one.\n` +
      (commentish.length
        ? `\n"${commentish[0]}" looks like a comment. JSON has no comments — put the\n` +
          `explanation in astro.config.mjs or README.md and link to it from there.\n`
        : `\nIf Vercel has added this key since 2026-12-04, confirm it at\n` +
          `${SCHEMA_URL} and add it to TOP_LEVEL in ${'scripts/check-vercel-json.mjs'}.\n`),
  );
  process.exit(1);
}

// Redirects are the reason this file exists at all, so a malformed one is
// worth catching here rather than as a 404 someone reports months later.
for (const [i, r] of (config.redirects ?? []).entries()) {
  if (!r.source?.startsWith('/') || !r.destination) {
    throw new Error(
      `redirects[${i}] needs a source starting with "/" and a destination: ${JSON.stringify(r)}`,
    );
  }
}

console.log(
  `vercel.json ok — ${Object.keys(config).length} keys, ` +
    `${(config.redirects ?? []).length} redirects`,
);
