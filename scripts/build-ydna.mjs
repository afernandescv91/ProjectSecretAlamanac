#!/usr/bin/env node
// Builds public/data/ydna.json from the Allen Ancient DNA Resource (AADR)
// annotation file, as mirrored by the Poseidon project.
//
// Usage: node scripts/build-ydna.mjs <path/to/AADR_v66_p1_1240K.janno>
//   Get it from https://github.com/poseidon-framework/aadr-archive
//
// Citation requested by the AADR maintainers: the Dataverse release
// (https://doi.org/10.7910/DVN/FFIDCW) and Mallick et al. 2024, Scientific Data 11:182.
//
// Kept: genetically male individuals with a Y haplogroup call, coordinates,
// and an AADR assessment of PASS / PROVISIONAL_PASS / MERGE_PASS; one row per
// individual. Ancient rows need a median date; "modern" rows become present-day.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/build-ydna.mjs <AADR .janno file>');
  process.exit(1);
}

// Main branches shown in the app. A call is assigned to the longest prefix
// in this list (ISOGG names are hierarchical: R1b1a1b… starts with R1b).
const BRANCHES = [
  'A', 'B', 'BT', 'CT', 'C', 'C1', 'C2', 'D', 'DE', 'E', 'E1a', 'E1b', 'E2', 'F', 'G', 'G1', 'G2',
  'H', 'HIJK', 'I', 'IJ', 'IJK', 'I1', 'I2', 'J', 'J1', 'J2', 'K', 'L', 'LT', 'M', 'N', 'N1', 'NO',
  'O', 'O1', 'O2', 'P', 'Q', 'Q1', 'R', 'R1', 'R1a', 'R1b', 'R2', 'S', 'T',
];
const branchOf = (isogg) => {
  const s = isogg.replace(/[~*\s]/g, '');
  if (!/^[A-T]/.test(s)) return null;
  let best = null;
  for (const b of BRANCHES) if (s.startsWith(b) && (!best || b.length > best.length)) best = b;
  return best;
};

const lines = readFileSync(resolve(file), 'utf8').split('\n').filter(Boolean);
const head = lines[0].split('\t');
const col = (name) => {
  const i = head.indexOf(name);
  if (i < 0) throw new Error(`Column ${name} missing`);
  return i;
};
const C = {
  sex: col('Genetic_Sex'), lat: col('Latitude'), lng: col('Longitude'), type: col('Date_Type'),
  date: col('Date_BC_AD_Median'), isogg: col('AADR_Y_Haplogroup_ISOGG'), id: col('AADR_Individual_ID'),
  assess: col('AADR_Assessment'), group: col('Group_Name'), locality: col('AADR_Locality'),
};
const OK = /^(PASS|PROVISIONAL_PASS|MERGE_PASS)/i;

const labels = [];
const labelIdx = new Map();
const sites = [];
const siteIdx = new Map();
const idx = (map, arr, key) => {
  if (!map.has(key)) { map.set(key, arr.length); arr.push(key); }
  return map.get(key);
};

const seen = new Set();
const ancient = [];
const present = [];
const skipped = { sex: 0, call: 0, place: 0, assess: 0, date: 0, dup: 0 };

for (const line of lines.slice(1)) {
  const r = line.split('\t');
  if (r[C.sex] !== 'M') { skipped.sex++; continue; }
  const b = branchOf(r[C.isogg] || '');
  if (!b) { skipped.call++; continue; }
  const lat = Number(r[C.lat]), lng = Number(r[C.lng]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || r[C.lat] === 'n/a') { skipped.place++; continue; }
  if (!OK.test(r[C.assess] || '')) { skipped.assess++; continue; }
  if (seen.has(r[C.id])) { skipped.dup++; continue; }
  seen.add(r[C.id]);
  const l = idx(labelIdx, labels, b);
  // A "site" is a locality; it lets the app say how many places the samples come from.
  const s = idx(siteIdx, sites, r[C.locality] && r[C.locality] !== 'n/a' ? r[C.locality] : r[C.group]);
  const ll = [Math.round(lat * 1000) / 1000, Math.round(lng * 1000) / 1000];
  if (r[C.type] === 'modern') {
    present.push([...ll, l, s]);
  } else {
    const y = Number(r[C.date]);
    if (!Number.isFinite(y) || r[C.date] === 'n/a') { skipped.date++; continue; }
    ancient.push([...ll, y, l, s]);
  }
}
ancient.sort((a, b) => a[2] - b[2]);

writeFileSync(resolve('public/data/ydna.json'), JSON.stringify({
  source: 'Allen Ancient DNA Resource (AADR) v66.p1, 1240K set, via the Poseidon aadr-archive',
  citation: [
    'Mallick, S. & Reich, D. The Allen Ancient DNA Resource (AADR). Harvard Dataverse. https://doi.org/10.7910/DVN/FFIDCW',
    'Mallick, S. et al. (2024). The Allen Ancient DNA Resource (AADR): a curated compendium of ancient human genomes. Scientific Data 11, 182.',
  ],
  fields: { ancient: ['lat', 'lng', 'year (negative = BC)', 'label', 'site'], present: ['lat', 'lng', 'label', 'site'] },
  labels,
  sites,
  ancient,
  present,
}));
console.log(`ancient ${ancient.length}, present-day ${present.length}, labels ${labels.length}, sites ${sites.length}`);
console.log('skipped', skipped);
