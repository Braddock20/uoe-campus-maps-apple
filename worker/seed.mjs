#!/usr/bin/env node
/**
 * Bulk-load the UoE Campus Maps dataset into the API.
 *
 * Reads public/data/pois.json and public/data/campus-units.json, POSTs them to
 * /api/seed (idempotent: the endpoint uses INSERT OR REPLACE), then verifies the
 * resulting row counts through GET /api/health.
 *
 * Usage:
 *   node seed.mjs                       # seeds the deployed worker
 *   node seed.mjs --url http://127.0.0.1:8787
 *   node seed.mjs --skip-verify
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SEED_KEY = 'uoe-seed-2026';
const DEPLOYED_URL = 'https://uoe-campus-api.talesapi.workers.dev';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(REPO_ROOT, 'public', 'data');

function parseArgs(argv) {
  const opts = { url: DEPLOYED_URL, verify: true, key: SEED_KEY };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--url') opts.url = argv[++i];
    else if (arg.startsWith('--url=')) opts.url = arg.slice('--url='.length);
    else if (arg === '--skip-verify') opts.verify = false;
    else if (arg === '--key') opts.key = argv[++i];
    else if (arg.startsWith('--key=')) opts.key = arg.slice('--key='.length);
  }
  opts.url = opts.url.replace(/\/+$/, '');
  return opts;
}

async function readJson(file) {
  const raw = await readFile(path.join(DATA_DIR, file), 'utf8');
  return JSON.parse(raw);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  const poisDoc = await readJson('pois.json');
  const unitsDoc = await readJson('campus-units.json');
  const pois = Array.isArray(poisDoc.pois) ? poisDoc.pois : [];
  const units = Array.isArray(unitsDoc.units) ? unitsDoc.units : [];

  console.log('source files:');
  console.log('  public/data/pois.json           -> ' + pois.length + ' pois');
  console.log('  public/data/campus-units.json    -> ' + units.length + ' units');
  console.log('target: ' + opts.url);

  const res = await fetch(opts.url + '/api/seed', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Seed-Key': opts.key,
    },
    body: JSON.stringify({ pois, units }),
  });

  const bodyText = await res.text();
  if (!res.ok) {
    console.error('seed failed: HTTP ' + res.status + ' ' + bodyText);
    process.exit(1);
  }
  const seeded = JSON.parse(bodyText);
  console.log('seed response: ' + bodyText);

  if (seeded.inserted?.poi !== pois.length || seeded.inserted?.unit !== units.length) {
    console.error('unexpected inserted counts, expected poi=' + pois.length + ' unit=' + units.length);
    process.exit(1);
  }

  if (!opts.verify) {
    console.log('verification skipped');
    return;
  }

  const healthRes = await fetch(opts.url + '/api/health');
  const health = await healthRes.json();
  console.log('health: ' + JSON.stringify(health));

  const counts = health.counts ?? {};
  const ok = counts.poi === pois.length && counts.unit === units.length;
  if (!ok) {
    console.error('row count mismatch: expected poi=' + pois.length + ' unit=' + units.length);
    process.exit(1);
  }
  console.log('verified: ' + counts.poi + ' pois and ' + counts.unit + ' units in D1');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
