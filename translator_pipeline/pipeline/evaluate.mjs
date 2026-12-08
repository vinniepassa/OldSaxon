/*
 * Evaluate the rule-based translator (translation memory switched off) on held-out pairs.
 *
 *   node build/evaluate.mjs data/test_pairs.jsonl
 *
 * Old Saxon → English: exact sentence match and word-level F1 against the reference English.
 * English → Old Saxon: exact match of the multiset of normalised words (Old Saxon word order is
 * free, and the generator used corpus word-order skeletons) and word-level F1. Because one English
 * word often has several Old Saxon equivalents, the round trip English → Old Saxon → English is
 * reported too: it checks that the Old Saxon output means what the English input said.
 */
import fs from 'fs';
import { loadEnv } from './env.mjs';
import { createTranslator } from '../../src/lib/translator/index';
import { normKey } from '../../src/lib/translator/osLexicon';

const file = process.argv[2] || 'data/test_pairs.jsonl';
const pairs = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
const { rows, heliand } = loadEnv();
const synonyms = fs.existsSync('../public/translator/synonyms.json') ? JSON.parse(fs.readFileSync('../public/translator/synonyms.json', 'utf8')) : null;
const t = createTranslator({ rows, heliand, memory: [], synonyms });

const words = (s, os) => (os ? normKey(s) : s.toLowerCase()).replace(/[^\p{L}' ]/gu, ' ').split(/\s+/).filter(Boolean);
function f1(a, b) {
  const ca = new Map();
  for (const w of a) ca.set(w, (ca.get(w) || 0) + 1);
  let hit = 0;
  for (const w of b) if (ca.get(w) > 0) { hit++; ca.set(w, ca.get(w) - 1); }
  if (!hit) return 0;
  const p = hit / b.length;
  const r = hit / a.length;
  return (2 * p * r) / (p + r);
}
const bag = (ws) => [...ws].sort().join(' ');

let osEnExact = 0;
let osEnF1 = 0;
let enOsExact = 0;
let enOsF1 = 0;
let enOsFail = 0;
let roundTrip = 0;
const errors = { os: [], en: [] };
const t0 = Date.now();
for (const p of pairs) {
  const en = t.osToEn(p.os).output;
  if (en.toLowerCase() === p.en.toLowerCase()) osEnExact++;
  else if (errors.os.length < 15) errors.os.push([p.os, p.en, en]);
  osEnF1 += f1(words(p.en), words(en));

  const os = t.enToOs(p.en).output;
  if (!os) enOsFail++;
  const g = words(p.os, true);
  const o = words(os, true);
  if (bag(g) === bag(o)) enOsExact++;
  else if (errors.en.length < 15) errors.en.push([p.en, p.os, os]);
  enOsF1 += f1(g, o);
  if (os && t.osToEn(os).output.toLowerCase() === p.en.toLowerCase()) roundTrip++;
}
const n = pairs.length;
const pct = (x) => `${((100 * x) / n).toFixed(1)}%`;
console.log(`Test pairs: ${n} (held out from the translation memory), ${((Date.now() - t0) / n).toFixed(1)} ms per pair (both directions)`);
console.log(`Old Saxon → English   exact ${pct(osEnExact)}   word F1 ${(osEnF1 / n).toFixed(3)}`);
console.log(`English → Old Saxon   exact (word multiset) ${pct(enOsExact)}   word F1 ${(enOsF1 / n).toFixed(3)}   no output ${pct(enOsFail)}`);
console.log(`English → Old Saxon → English round trip   exact ${pct(roundTrip)}`);
console.log('\nSample Old Saxon → English differences (input | reference | output):');
for (const [a, b, c] of errors.os) console.log(`  ${a}\n    ref: ${b}\n    out: ${c}`);
console.log('\nSample English → Old Saxon differences (input | reference | output):');
for (const [a, b, c] of errors.en) console.log(`  ${a}\n    ref: ${b}\n    out: ${c}`);
