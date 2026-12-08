/*
 * Stage 2 of the pipeline: sample Old Saxon clauses from the HeliPaD grammar,
 * realise them in Old Saxon (engines) and English (the Translator's own realiser).
 *
 *   node build/generate.mjs N SEED > data/candidates.jsonl      (bundled by run_pipeline.sh)
 *
 * Each candidate is a JSON line:
 *   { id, os, en, frame, order, roles: { verb, sbj, ob1, ob2, prd, … }, pairs: { amod, poss, pp } }
 * where `roles` and `pairs` carry the English head lemmas that the scorer needs.
 */
import fs from 'fs';
import { loadEnv } from './env.mjs';
import { osSentence } from '../../src/lib/translator/osRealizer';
import { realizeSentence, englishOf } from '../../src/lib/translator/englishRealizer';
import { emptyClause } from '../../src/lib/translator/structure';
import { rowPos, normKey } from '../../src/lib/translator/osLexicon';

const N = Number(process.argv[2] || 1000);
let seed = Number(process.argv[3] || 1);
// mulberry32: small deterministic PRNG
const rand = () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (items, weights) => {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
};
const chance = (p) => rand() < p;

const { lex, heliand } = loadEnv();
const SEL = fs.existsSync('data/selpref.json') ? JSON.parse(fs.readFileSync('data/selpref.json', 'utf8'))
  : { verbs: {}, adjs: {}, preps: {}, nouns: {} };
const headOf = (s) => (s || '').split(' of ')[0].split(' ').pop().toLowerCase();
const verbHead = (s) => (s || '').split(' ')[0].toLowerCase();
const PREP_EN = { an: 'in', te: 'to', mid: 'with', fan: 'from', thurh: 'through', undar: 'among', aftar: 'after',
  obar: 'over', bi: 'by', umbi: 'around', for: 'before', with: 'against' };
/** Draw k candidates from a vocabulary and pick one in proportion to P(supersense) from `pref`. */
function drawPreferred(vocabulary, pref, k, ssOf) {
  if (!pref) return vocabulary.draw();
  const cands = Array.from({ length: k }, () => vocabulary.draw());
  return pick(cands, cands.map((r) => (pref[ssOf(r)] || 0.003) ** 1.5));
}
const nounSS = (row) => SEL.nouns[row.id];
const templates = JSON.parse(fs.readFileSync('data/clause_templates.json', 'utf8'))['IP-MAT'].skeletons;

// ── vocabularies (weighted by Heliand frequency, with a small floor for dictionary-only words) ──
const ADJ_STOP = new Set(['not', 'all', 'any', 'some', 'many', 'much', 'one', 'only', 'other', 'own', 'such', 'same',
  'self', 'no', 'every', 'each', 'few', 'little', 'more', 'most', 'first', 'second', 'third', 'both', 'whole', 'that', 'this']);
function vocab(pos, minCount = 0, floorWeight = 0) {
  const items = [];
  const weights = [];
  for (const row of lex.rows) {
    if (rowPos(row) !== pos || !lex.paradigm(row) || row.is_pure_crossref) continue;
    if (!lex.senses(row).length) continue;
    if (pos === 'ADJ' && ADJ_STOP.has(lex.senses(row)[0])) continue;
    const n = lex.corpusCount(row);
    if (n < minCount) continue;
    const w = n > 0 ? Math.sqrt(n) : floorWeight;
    if (w <= 0) continue;
    items.push(row);
    weights.push(w);
  }
  return { items, weights, draw() { return pick(items, weights); } };
}
const NOUNS = vocab('N', 0, 0.15);
const ADJS = vocab('ADJ', 1);
const PREPS = ['an', 'te', 'mid', 'fan', 'thurh', 'undar', 'aftar', 'obar', 'bi', 'umbi', 'for', 'with'];
const ADVS = [['thō', 'then'], ['thar', 'there'], ['nū', 'now'], ['eft', 'again'], ['hēr', 'here'], ['simla', 'always'], ['ōk', 'also']];
const SKIP_VERBS = new Set(['skulan', 'mugan', 'willian', 'motan', 'hebbian', 'kunnan', 'thurvan', 'beginnan', 'is']);
const FRAME_SLOTS = { SBJ: 'NP-SBJ', 'OB1:acc': 'NP-OB1', 'OB1:gen': 'NP-OB1', 'OB2:dat': 'NP-OB2', PRD: 'NP-PRD' };

// verbs × frames
const VERB_FRAMES = [];
for (const [h, frames] of Object.entries(heliand.frames)) {
  if (SKIP_VERBS.has(h)) continue;
  const id = (heliand.lemmas[h] || [])[0];
  const row = id != null ? lex.byId.get(id) : null;
  if (!row || !row.verb || !row.verb.ok || !lex.paradigm(row) || !lex.senses(row).length) continue;
  for (const [frame, n] of Object.entries(frames)) {
    const parts = frame.split(' ');
    if (n < 2 || !parts.every((p) => FRAME_SLOTS[p])) continue;
    if (parts.includes('PRD') !== ['wesan', 'werthan'].includes(h)) continue;  // copulas only with a predicate
    // clauses without an overt subject are mostly coordinated clauses in the Heliand: sample them less
    VERB_FRAMES.push({ row, h, parts, n: parts.includes('SBJ') ? n : n * 0.3 });
  }
}

function sampleNP(cas, { allowPron = true, person = null, num = null, depth = 0, pref = null } = {}) {
  num = num || pick(['sg', 'pl'], [3, 1]);
  if (allowPron && (person || chance(0.3))) {
    const p = person || pick([1, 2, 3], [1, 1, 4]);
    return { kind: 'pron', person: p, num, gender: p === 3 ? pick(['m', 'n', 'f'], [4, 1, 1.5]) : null, case: cas };
  }
  const row = drawPreferred(NOUNS, pref, 30, nounSS);
  const np = { kind: 'noun', row, lemma: row.word, case: cas, num, gender: lex.nounGender(row), adjs: [], det: null, gen: null };
  if (lex.isProper(row)) { np.proper = true; np.num = 'sg'; return np; }
  const d = rand();
  if (d < 0.5) np.det = { kind: 'def' };
  else if (d < 0.58) np.det = { kind: 'dem' };
  else if (d < 0.75) {
    const pp = pick([1, 2, 3], [1, 1, 2]);
    np.det = { kind: 'poss', possPerson: pp, possNum: pick(['sg', 'pl'], [3, 1]), possGender: pp === 3 ? pick(['m', 'f'], [3, 1]) : null };
  }
  if (chance(0.25)) {
    const ss = nounSS(row);
    const cands = Array.from({ length: 15 }, () => ADJS.draw());
    const w = cands.map((a) => ((SEL.adjs[headOf(englishOf(a))] || {})[ss] || 0.003) ** 1.5);
    np.adjs.push({ row: pick(cands, w) });
  }
  if (depth === 0 && !np.det && chance(0.2)) {
    np.gen = sampleNP('gen', { allowPron: false, depth: 1 });
    np.gen.adjs = [];
  }
  return np;
}

function sampleClause() {
  const vf = pick(VERB_FRAMES, VERB_FRAMES.map((x) => Math.sqrt(x.n)));
  const c = emptyClause();
  c.verb = {
    row: vf.row, lemma: vf.row.word, tense: pick(['pres', 'pret'], [1, 2]), mood: 'ind', neg: chance(0.08),
  };
  const parts = vf.parts;
  const vp = SEL.verbs[verbHead(englishOf(vf.row, vf.row.word))] || {};
  if (parts.includes('SBJ')) c.sbj = sampleNP('nom', { pref: vp.subj });
  else { c.verb.person = 3; c.verb.num = pick(['sg', 'pl'], [3, 1]); }
  if (parts.includes('OB1:acc')) c.ob1 = sampleNP('acc', { pref: vp.obj });
  if (parts.includes('OB1:gen')) { c.ob1 = sampleNP('gen', { pref: vp.obj }); c.ob1Case = 'gen'; }
  if (parts.includes('OB2:dat')) c.ob2 = sampleNP('dat', { pref: vp.iobj || vp.obj });
  if (parts.includes('PRD')) {
    if (chance(0.6)) { const row = ADJS.draw(); c.prd = { kind: 'adj', row, lemma: row.word }; }
    else c.prd = sampleNP('nom', { allowPron: false, num: c.sbj ? c.sbj.num : 'sg' });
  }
  if (chance(0.3)) {
    const prep = pick(PREPS, [6, 5, 4, 3, 2, 2, 2, 2, 1, 1, 1, 1]);
    const cases = lex.prepCases(prep);
    c.adjuncts.push({
      kind: 'pp', prep, case: pick(cases, cases.map(() => 1)),
      np: sampleNP('dat', { allowPron: chance(0.3), pref: SEL.preps[PREP_EN[prep]] }),
    });
  }
  if (chance(0.2)) {
    const [lemma, en] = pick(ADVS, [5, 3, 2, 2, 1, 1, 1]);
    c.adjuncts.unshift({ kind: 'adv', lemma, en });
  }
  // word order: a fronted adjunct gives verb-second inversion, otherwise a HeliPaD skeleton
  const wanted = ['VFIN', ...parts.map((p) => FRAME_SLOTS[p])].sort().join(' ');
  const skel = templates.filter((t) => [...t.pattern].sort().join(' ') === wanted);
  if (c.adjuncts.length && chance(0.4)) c.fronted = 0;
  else if (skel.length) c.order = pick(skel, skel.map((t) => t.prob)).pattern;
  return { c, frame: parts.join(' '), h: vf.h };
}

// ── English heads for the scorer ──
const enNoun = (np) => (np ? (np.kind === 'pron' ? `PRON:${np.person}${np.num}${np.person === 3 && np.num === 'sg' ? np.gender : ''}` : englishOf(np.row, np.lemma)) : null);
function pairs(c) {
  const out = { amod: [], poss: [], pp: [] };
  const visit = (np) => {
    if (!np || np.kind !== 'noun') return;
    for (const a of np.adjs) out.amod.push([englishOf(a.row), englishOf(np.row)]);
    if (np.gen) { out.poss.push([englishOf(np.row), enNoun(np.gen)]); visit(np.gen); }
  };
  [c.sbj, c.ob1, c.ob2, c.prd && c.prd.kind !== 'adj' ? c.prd : null].forEach(visit);
  for (const a of c.adjuncts) {
    if (a.kind === 'pp') { out.pp.push([a.prep, enNoun(a.np)]); visit(a.np); }
  }
  return out;
}

const seen = new Set();
let made = 0;
let tries = 0;
while (made < N && tries < N * 20) {
  tries++;
  const { c, frame, h } = sampleClause();
  const s = { clauses: [{ conj: null, clause: c }], punct: '.' };
  const os = osSentence(s, lex);
  if (!os || seen.has(normKey(os))) continue;
  seen.add(normKey(os));
  const en = realizeSentence(s, {});
  const rec = {
    id: made,
    os,
    en,
    frame,
    order: c.order ? c.order.join(' ') : c.fronted >= 0 ? 'FRONT VFIN …' : 'default',
    roles: {
      verb: englishOf(c.verb.row, c.verb.lemma), verb_os: h, tense: c.verb.tense, neg: c.verb.neg,
      sbj: enNoun(c.sbj), ob1: enNoun(c.ob1), ob1Case: c.ob1 ? c.ob1Case : null, ob2: enNoun(c.ob2),
      prd: c.prd ? (c.prd.kind === 'adj' ? `ADJ:${englishOf(c.prd.row)}` : enNoun(c.prd)) : null,
    },
    pairs: pairs(c),
    struct: serialize(c),
  };
  process.stdout.write(`${JSON.stringify(rec)}\n`);
  made++;
}
process.stderr.write(`${made} candidates from ${tries} samples\n`);

/** Compact, id-based copy of the clause (rows → dictionary ids) for the translation memory. */
function serialize(c) {
  return JSON.parse(JSON.stringify(c, (k, v) => (k === 'row' && v ? v.id : v)));
}
