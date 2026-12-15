/*
 * Old Saxon lexicon for the Translator.
 *
 * buildLexicon(rows, heliand) joins three sources into one form index:
 *   1. full paradigms of every dictionary word, made by the Declinator and Conjugator engines
 *   2. every form attested in the Heliand (HeliPaD), with corpus counts
 *   3. a hand-made table of function words (negation, conjunctions, adverbs, prepositions)
 * and offers the reverse operations needed for generation (lemma + features → form)
 * and English → Old Saxon lemma lookup.
 *
 * Feature values used throughout the Translator:
 *   case  nom | acc | gen | dat | ins        num  sg | pl | du        gender  m | n | f | null
 *   person 1 | 2 | 3    tense pres | pret    mood ind | subj | imp    vform fin | inf | ptcp | ptcp.pres
 */
import { decline } from '../declensionEngine';
import { conjugate } from '../conjugationEngine';
import { annotateVerbs } from '../oldSaxonVerbs';
import { NAMES } from './structure';

// ───────────────────────────────────────────────────────────────────
// Normalisation (keep identical to norm() in pipeline/build_runtime_data.py)
// ───────────────────────────────────────────────────────────────────

function safeJson(v) {
  try { const x = JSON.parse(v); return Array.isArray(x) ? x : []; } catch (e) { return []; }
}

export function normKey(s) {
  return (s || '')
    .toLowerCase()
    .replace(/ƀ/g, 'b')
    .replace(/đ/g, 'th')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/uu/g, 'w')
    .replace(/^i(?=[aeouy])/, 'j')                       // iungaro = jungaro (manuscript i for j)
    .replace(/qu/g, 'kw')
    .replace(/c/g, 'k')
    .replace(/v/g, 'b');
}

const SPELLING_RULES = [
  [/^iwu/, 'juw'], [/^iw/, 'juw'], [/^iu/, 'ju'], [/wu/g, 'w'], [/uw(?=[aeio])/g, 'w'], [/hu(?=[aeiouy])/g, 'hw'],
  [/ie/g, 'e'], [/io/g, 'eo'], [/eo/g, 'io'], [/uo/g, 'o'], [/([bdgklmnprstfw])\1/g, '$1'], [/ei/g, 'e'],
  [/d/g, 'th'], [/th/g, 'd'], [/f(?=[aeiou])/g, 'b'], [/b(?=[aeiou])/g, 'f'], [/^gi/, ''], [/a$/, 'o'], [/o$/, 'a'], [/e$/, 'i'], [/i$/, 'e'], [/^bi(?=[^aeiou]\w{3})/, 'be'], [/^be(?=[^aeiou]\w{3})/, 'bi'],
];
/** Spelling variants of a normalised key, one or two rules deep (most specific first). */
export function spellingVariants(key) {
  const out = [];
  const seen = new Set([key]);
  const step = (k) => {
    const r = [];
    for (const [re, to] of SPELLING_RULES) {
      const v = k.replace(re, to);
      if (!seen.has(v)) { seen.add(v); r.push(v); }
    }
    return r;
  };
  const one = step(key);
  out.push(...one);
  if (key.length >= 6) for (const k of one) out.push(...step(k));
  return out;
}

const CASES = { N: 'nom', A: 'acc', G: 'gen', D: 'dat', I: 'ins', V: 'voc' };
const CASE_LETTER = { nom: 'N', acc: 'A', gen: 'G', dat: 'D', ins: 'I', voc: 'V' };
const NUMS = { s: 'sg', p: 'pl', d: 'du' };
const NUM_LETTER = { sg: 's', pl: 'p', du: 'd' };

function decodeTag(tag) {
  return {
    case: CASES[tag[0]],
    gender: tag[1] === '-' ? null : tag[1],
    num: NUMS[tag[2]],
  };
}

// ───────────────────────────────────────────────────────────────────
// Function words
// ───────────────────────────────────────────────────────────────────

export const PREP_ENGLISH = {
  an: { dat: 'in', acc: 'into', def: 'in' },
  te: { def: 'to' },
  to: { def: 'to' },
  mid: { def: 'with' },
  fan: { def: 'from' },
  undar: { def: 'among', acc: 'under' },
  thurh: { def: 'through' },
  aftar: { def: 'after' },
  obar: { acc: 'over', dat: 'over', def: 'over' },
  for: { def: 'before' },
  fora: { def: 'before' },
  bi: { def: 'by' },
  with: { def: 'against' },
  umbi: { def: 'around' },
  at: { def: 'at' },
  uppan: { def: 'upon' },
  binnan: { def: 'within' },
  utan: { def: 'outside' },
  under: { def: 'under' },
  ant: { def: 'until' },
  tegegnes: { def: 'towards' },
  bit: { def: 'until' },
  oth: { def: 'until' },
  inna: { def: 'inside' },
  in: { def: 'into' },
};
// default case for prepositions missing from the corpus statistics
const PREP_DEFAULT_CASE = { thurh: 'acc', umbi: 'acc', with: 'acc', obar: 'acc' };

const FW = {};
function fw(forms, a) {
  for (const f of forms.split(' ')) (FW[normKey(f)] = FW[normKey(f)] || []).push({ ...a, lemma: a.lemma || f });
}
fw('ni ne', { pos: 'NEG', en: 'not', lemma: 'ni' });
fw('nio neo nie', { pos: 'ADV', en: 'never', lemma: 'nio', neg: true });
fw('endi ende enti inti', { pos: 'CONJ', en: 'and', lemma: 'endi' });
fw('ak ac', { pos: 'CONJ', en: 'but', lemma: 'ak' });
fw('eftho eftha efthe', { pos: 'CONJ', en: 'or', lemma: 'eftho' });
fw('ok ōk', { pos: 'ADV', en: 'also', lemma: 'ōk' });
fw('that', { pos: 'C', en: 'that', lemma: 'that' });
fw('ef of', { pos: 'C', en: 'if', lemma: 'ef' });
fw('thō tho', { pos: 'ADV', en: 'then', lemma: 'thō' });
fw('thō tho', { pos: 'C', en: 'when', lemma: 'thō' });
fw('thar', { pos: 'ADV', en: 'there', lemma: 'thar' });
fw('thar', { pos: 'C', en: 'where', lemma: 'thar' });
fw('sō so', { pos: 'ADV', en: 'so', lemma: 'sō' });
fw('sō so', { pos: 'C', en: 'as', lemma: 'sō' });
fw('than thanne', { pos: 'ADV', en: 'then', lemma: 'than' });
fw('hwand hwanda huand wand', { pos: 'C', en: 'because', lemma: 'hwand' });
fw('ēr er', { pos: 'ADV', en: 'before', lemma: 'ēr' });
fw('unthat', { pos: 'C', en: 'until', lemma: 'unthat' });
fw('thoh', { pos: 'ADV', en: 'yet', lemma: 'thoh' });
fw('hēr her', { pos: 'ADV', en: 'here', lemma: 'hēr' });
fw('nū nu', { pos: 'ADV', en: 'now', lemma: 'nū' });
fw('eft', { pos: 'ADV', en: 'again', lemma: 'eft' });
fw('simla simlon', { pos: 'ADV', en: 'always', lemma: 'simla' });
fw('io eo', { pos: 'ADV', en: 'ever', lemma: 'io' });
fw('ūt ut', { pos: 'ADV', en: 'out', lemma: 'ūt' });
fw('up', { pos: 'ADV', en: 'up', lemma: 'up' });
fw('forth', { pos: 'ADV', en: 'forth', lemma: 'forth' });
fw('wel', { pos: 'ADV', en: 'well', lemma: 'wel' });
fw('swīđo swīthe swido swiđo', { pos: 'ADV', en: 'very', lemma: 'swīđo' });
fw('thanan thanen', { pos: 'ADV', en: 'thence', lemma: 'thanan' });
fw('hwar huar', { pos: 'ADV', en: 'where', lemma: 'hwār', wh: true });
fw('hwō hwo huo', { pos: 'ADV', en: 'how', lemma: 'hwō', wh: true });
fw('hwī hwi', { pos: 'ADV', en: 'why', lemma: 'hwī', wh: true });
fw('al', { pos: 'ADV', en: 'all', lemma: 'al' });
fw('oft ofto', { pos: 'ADV', en: 'often', lemma: 'oft' });
fw('sān', { pos: 'ADV', en: 'soon', lemma: 'sān' });
fw('noh', { pos: 'ADV', en: 'still', lemma: 'noh' });
fw('samad', { pos: 'ADV', en: 'together', lemma: 'samad' });
for (const [p] of Object.entries(PREP_ENGLISH)) fw(p, { pos: 'P', lemma: p });
fw('obar oƀar ovar', { pos: 'P', lemma: 'obar' });
fw('fora furi', { pos: 'P', lemma: 'fora' });
fw('tō', { pos: 'P', lemma: 'to' });

// negated verb forms: ni + is → nis, ni + was → nas, ni + wili → nili …
const NEG_FUSIONS = {
  nis: ['wesan', 'pres', 'ind', 3, 'sg'],
  nist: ['wesan', 'pres', 'ind', 3, 'sg'],
  nas: ['wesan', 'pret', 'ind', 3, 'sg'],
  nwas: ['wesan', 'pret', 'ind', 3, 'sg'],
  narun: ['wesan', 'pret', 'ind', 3, 'pl'],
  nili: ['willian', 'pres', 'ind', 3, 'sg'],
  nillik: ['willian', 'pres', 'ind', 1, 'sg'],
  welda: null,
  nelda: ['willian', 'pret', 'ind', 3, 'sg'],
  neldun: ['willian', 'pret', 'ind', 3, 'pl'],
  niwet: ['witan', 'pres', 'ind', 3, 'sg'],
  nēt: ['witan', 'pres', 'ind', 3, 'sg'],
};

// HeliPaD verb tags → verb lemma class
const VERB_TAG = /^(VB|MD|BE|HV|RD|AX|V)(PI|PS|DI|DS|I|N|NI|G|GI|AN)?$/;   // VN/VNI = past participle, VG = present participle

function vformFrom(tag, feats) {
  const m = tag.match(VERB_TAG);
  if (!m) return null;
  const suf = m[2] || '';
  if (m[1] === 'V' && !suf) return null;
  if (suf === 'N' || suf === 'NI' || suf === 'AN') return { vform: 'ptcp' };
  if (suf === 'G' || suf === 'GI') return { vform: 'ptcp.pres' };
  if (suf === 'I') return { vform: 'fin', tense: 'pres', mood: 'imp' };
  if (!suf) return { vform: 'inf' };
  return {
    vform: 'fin',
    tense: suf[0] === 'P' ? 'pres' : 'pret',
    mood: suf[1] === 'I' ? 'ind' : 'subj',
    person: feats.person ? Number(feats.person) : undefined,
    num: feats.num,
  };
}

function parseFeats(s) {
  const out = {};
  if (!s) return out;
  for (const kv of s.split(/\.(?=\w+=)/)) {
    const [k, v] = kv.split('=');
    out[k] = v;
  }
  return out;
}

// ───────────────────────────────────────────────────────────────────
// Senses: dictionary English → list of clean senses
// ───────────────────────────────────────────────────────────────────

export function sensesOf(row) {
  if (!row) return [];
  if (row._senses) return row._senses;
  // Tiefenbach glosses: "to see, look (at), behold, + g to pay attention to; …" — senses before the first ';'
  // and before any valence note, without "sb"/"sth" placeholders
  const main = (row.english || '').split(';')[0].split(/,?\s\+\s/)[0];
  // split on commas outside parentheses: 'to drink (sth, of, from sth)' is one sense
  const raw = main.replace(/\([^)]*\)/g, (m) => m.replace(/,/g, '¦')).split(',').map((x) => x.replace(/¦/g, ',')).map((s) => s.trim().replace(/\s+(sb|sth|sb's|oneself)$/g, '').replace(/\s+(sb|sth)\s+/g, ' ')).filter(Boolean);
  const isVerb = row.verb && row.verb.ok;
  const out = [];
  for (let s of raw) {
    s = s.replace(/[?!]/g, '').replace(/\s+/g, ' ').trim().replace(/^[A-Z] (?=[a-z])/, '')
      .replace(/^(?:(?:subst|adv|adj|pron|p|neg|praep|pcpt|pcps|impers|refl|sup|comp|n|d|g|a)\.? )+/, '');   // grammatical labels
    s = s.replace(/\s*\([^)]*\)/g, '').replace(/\/\S*/g, '').trim();   // "one (and the same)" → "one"; "for/out" → "for"
    if (!s || s.includes('(') || s.length > 30) continue;
    if (isVerb) s = s.replace(/^to /, '');
    else s = s.replace(/^(a|an|the) /, '');
    if (!out.includes(s)) out.push(s);
  }
  row._senses = out;
  return out;
}

const NOUN_POS = /^(st|sw)\. [MNF]\.$/;
// pronouns that inflect like strong adjectives (hwilīk 'which', gihwilīk 'each', sulīk 'such', ênig 'any', sum, self …)
const ADJ_PRONOUN = /^(gi|en|io|iogi)?(hwilik|hwelik)$|^(sulik|enig|nenig|sum|self|othar|hwethar|gihwethar|iohwethar|nihwethar)$/;

/** Broad part of speech of a dictionary row. */
export function rowPos(row) {
  if (row._pos !== undefined) return row._pos;
  const a = row.analysis;
  let pos = null;
  if (row.verb && row.verb.ok) pos = 'V';
  else if (a && a.ok) {
    pos = { noun: 'N', adjective: 'ADJ', pronoun: 'PRO', determiner: 'D', numeral: 'NUM' }[a.category] || null;
  } else if (NOUN_POS.test(row.pos_code || '') || row.pos_code === 'Sb.') pos = 'N';
  else if (row.pos_code === 'Pron.' && ADJ_PRONOUN.test(normKey(String(row.word).split(/[, ]/)[0]))) pos = 'ADJ';
  else if (row.pos_code === 'Adv.') pos = 'ADV';
  else if (row.pos_code === 'Präp.') pos = 'P';
  else if (row.pos_code === 'Konj.') pos = 'CONJ';
  else if (row.pos_code === 'Interj.') pos = 'INTJ';
  row._pos = pos;
  return pos;
}

function nounGender(row) {
  const a = row.analysis;
  if (a && a.ok && a.category === 'noun') return (a.tables[0].entry[3] || row.gender || 'M').toLowerCase();
  return (row.gender || 'M').toLowerCase();
}

// Preferred Old Saxon words for frequent English words (the dictionary often lists rarer
// synonyms with the same gloss). Edit freely.
export const PREFERRED = {
  good: 'gōd', city: 'burg', sea: 'sêu', boat: 'skip', ship: 'skip', king: 'kuning', lord: 'drohtin', child: 'barn',
  word: 'word', man: 'mann', woman: 'wīf', wife: 'wīf', go: 'gangan', give: 'gevan', say: 'seggian', see: 'sehan',
  come: 'kuman', speak: 'sprekan', son: 'sunu', mother: 'mōdar', father: 'fadar', people: 'liud', world: 'werold',
  heaven: 'himil', earth: 'ertha', light: 'lioht', day: 'dag', night: 'naht', house: 'hūs', god: 'god', holy: 'hêlag',
  great: 'mikil', big: 'mikil', bad: 'uvil', evil: 'uvil', know: 'witan', have: 'hebbian', become: 'werthan',
  hear: 'hôrian', take: 'niman', love: 'minnion', water: 'watar', bread: 'brôd', friend: 'friund', heart: 'herta',
};

// ───────────────────────────────────────────────────────────────────
// The lexicon
// ───────────────────────────────────────────────────────────────────

const ACCENTED = /[āēīōūâêîôûǣ]/g;
function accents(w) {
  return new Set((String(w).toLowerCase().normalize('NFC').match(ACCENTED) || []).map((c) => c.normalize('NFD')[0]));
}

export function buildLexicon(rows, heliand = { forms: {}, lemmas: {}, frames: {}, preps: {} }) {
  if (!rows.some((r) => r.verb !== undefined)) annotateVerbs(rows);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const index = new Map(); // normKey(form) → analyses
  const add = (form, a) => {
    if (!form) return;
    const k = normKey(form);
    let arr = index.get(k);
    if (!arr) index.set(k, (arr = []));
    arr.push(a);
  };

  // corpus counts per dictionary row (via HeliPaD lemma links)
  const corpusCount = new Map();
  const helipadOf = new Map(); // db id → HeliPaD lemma
  for (const [lemma, [id, n]] of Object.entries(heliand.lemmas || {})) {
    if (id == null) continue;
    corpusCount.set(id, (corpusCount.get(id) || 0) + n);
    if (!helipadOf.has(id)) helipadOf.set(id, lemma);
  }
  const prior = (row) => Math.log1p(corpusCount.get(row.id) || 0) * 0.4
    + Math.log1p(row.frequency || 0) * 0.1 - (row.is_pure_crossref ? 0.5 : 0);

  // paradigms
  const paradigmCache = new Map();
  function paradigm(row) {
    if (paradigmCache.has(row.id)) return paradigmCache.get(row.id);
    let p = null;
    try {
      if (row.verb && row.verb.ok) p = { verb: conjugate(row.verb.spec).cells };
      else if (rowPos(row) === 'ADJ' && row.pos_code === 'Pron.') {
        const stem = String(row.word).split(/[, ]/)[0];
        p = { tables: [{ weak: false, cells: decline([stem, 'spd', 'str-ao', null, 'adjective']) }, { weak: true, cells: decline([stem, 'spd', 'wk-n', null, 'adjective']) }] };
      } else if (row.analysis && row.analysis.ok) {
        p = { tables: row.analysis.tables.map((t) => ({ weak: /wk-n/.test(t.entry[2]), cells: decline(t.entry) })) };
      }
    } catch (e) {
      p = null;
    }
    paradigmCache.set(row.id, p);
    return p;
  }

  // function words (negation, conjunctions, complementisers) get no content-word readings
  const FUNCTION_ONLY = new Set(Object.entries(FW).filter(([, l]) => l.some((a) => ['NEG', 'CONJ', 'C'].includes(a.pos)))
    .map(([k]) => k));
  const contentOk = (row) => !FUNCTION_ONLY.has(normKey(row.word)) || rowPos(row) === 'V';

  // 1. engine paradigms for content words
  for (const row of rows) {
    if (!contentOk(row)) continue;
    const pos = rowPos(row);
    if (!pos || !['N', 'ADJ', 'V', 'NUM'].includes(pos)) continue;
    const p = paradigm(row);
    if (!p) continue;
    const base = { lemma: row.word, row, pos, src: 'engine', weight: 0.5 + prior(row) };
    if (p.verb) {
      for (const [key, forms] of Object.entries(p.verb)) {
        const feats = verbCellFeats(key);
        if (!feats) continue;
        for (const f of forms) add(f, { ...base, ...feats });
      }
    } else {
      for (const t of p.tables) {
        for (const [tag, forms] of Object.entries(t.cells)) {
          const d = decodeTag(tag);
          if (pos === 'N') d.gender = nounGender(row);
          for (const f of forms) add(f, { ...base, ...d, weak: t.weak });
        }
      }
    }
  }

  // 1b. uninflected words (adverbs, prepositions, conjunctions, interjections) by headword and variants,
  //     unless the function-word table already covers the form
  const uninflected = [];
  for (const row of rows) {
    const pos = rowPos(row);
    if (!['ADV', 'P', 'CONJ', 'INTJ'].includes(pos)) continue;
    const heads = String(row.lemma || row.word).split(/,\s*/).concat(row.variant_spellings ? safeJson(row.variant_spellings) : []);
    for (const h of heads) uninflected.push([h, pos, row]);
  }

  // 2. closed-class paradigms
  const pronounCells = {};
  for (const [person, p] of [['1st', 1], ['2nd', 2], ['3rd', 3]]) {
    pronounCells[p] = decline(['-', 'spd', person, null, 'pronoun']);
    for (const [tag, forms] of Object.entries(pronounCells[p])) {
      const d = decodeTag(tag);
      for (const f of forms) {
        add(f, { pos: 'PRO', lemma: p === 3 ? 'hē' : p === 1 ? 'ik' : 'thū', person: p, ...d, src: 'engine', weight: 4 });
        if (d.case === 'gen' && p !== 3) {
          // genitive of 1st/2nd person doubles as possessive base form (mīn, thīn, ūser, iuwar)
        }
      }
    }
  }
  const intCells = decline(['-', 'sp', 'int', null, 'pronoun']);
  for (const [tag, forms] of Object.entries(intCells)) {
    const d = decodeTag(tag);
    for (const f of forms) {
      add(f, { pos: 'PRO', lemma: d.gender === 'n' ? 'hwat' : 'hwē', person: 3, wh: true, ...d, num: 'sg', src: 'engine', weight: 1.5 });
    }
  }
  const articleCells = decline(['-', 'sp', 'dem-thē', null, 'determiner']);
  for (const [tag, forms] of Object.entries(articleCells)) {
    for (const f of forms) add(f, { pos: 'D', lemma: 'thē', det: 'def', ...decodeTag(tag), src: 'engine', weight: 2 });
  }
  const theseCells = decline(['-', 'sp', 'dem-these', null, 'determiner']);
  for (const [tag, forms] of Object.entries(theseCells)) {
    for (const f of forms) add(f, { pos: 'D', lemma: 'these', det: 'dem', ...decodeTag(tag), src: 'engine', weight: 2 });
  }
  const POSS = { 'mīn': [1, 'sg'], 'thīn': [2, 'sg'], 'sīn': [3, 'sg'], 'ūser': [1, 'pl'], iuwar: [2, 'pl'] };
  const possCells = {};
  for (const [lemma, [person, pnum]] of Object.entries(POSS)) {
    possCells[lemma] = decline([lemma, 'sp', 'poss', null, 'determiner']);
    for (const [tag, forms] of Object.entries(possCells[lemma])) {
      for (const f of forms) {
        add(f, { pos: 'D', lemma, det: 'poss', possPerson: person, possNum: pnum, ...decodeTag(tag), src: 'engine', weight: 2 });
      }
    }
  }
  // ūsa / iuwa (short forms) are frequent in the Heliand
  for (const [lemma, [person, pnum]] of Object.entries({ 'ūsa': [1, 'pl'], iuwa: [2, 'pl'] })) {
    const cells = decline([lemma.replace(/a$/, ''), 'sp', 'poss', null, 'determiner']);
    for (const [tag, forms] of Object.entries(cells)) {
      for (const f of forms) {
        add(f, { pos: 'D', lemma, det: 'poss', possPerson: person, possNum: pnum, ...decodeTag(tag), src: 'engine', weight: 1.5 });
      }
    }
  }

  // 3. function words
  for (const [k, list] of Object.entries(FW)) {
    for (const a of list) {
      const extra = {};
      if (a.pos === 'P') {
        const stats = (heliand.preps || {})[k] || (heliand.preps || {})[a.lemma] || {};
        const total = Object.values(stats).reduce((x, y) => x + y, 0);
        extra.cases = total
          ? Object.entries(stats).sort((x, y) => y[1] - x[1]).filter(([, n]) => n / total >= 0.05).map(([c]) => c)
          : [PREP_DEFAULT_CASE[k] || 'dat'];
        if (!extra.cases.length) extra.cases = ['dat'];
      }
      const arr = index.get(k) || [];
      arr.push({ ...a, ...extra, src: 'fw', weight: 3 });
      index.set(k, arr);
    }
  }
  for (const [h, pos, row] of uninflected) {
    const k = normKey(h);
    if (!k || !/^[a-z]+$/.test(k)) continue;
    const arr = index.get(k) || [];
    if (arr.some((x) => x.src === 'fw' || x.pos === pos)) continue;
    const en = sensesOf(row)[0] || row.word;
    if (pos === 'P') arr.push({ pos: 'P', lemma: row.word, row, cases: ['dat', 'acc'], en, src: 'dict', weight: 0.8 });
    else if (pos === 'CONJ') arr.push({ pos: 'CONJ', lemma: row.word, row, en, src: 'dict', weight: 0.8 });
    else arr.push({ pos: 'ADV', lemma: row.word, row, src: 'dict', weight: 0.8 + prior(row) });
    index.set(k, arr);
  }
  // biblical names: indeclinable proper nouns
  for (const [en, os] of Object.entries(NAMES)) {
    const row = { id: `name:${os}`, word: os, english: en, gender: 'M', frequency: 0, proper: true, pos_code: 'NPR' };
    row._pos = 'N';
    row._senses = [en];
    for (const cas of ['nom', 'acc', 'dat']) add(os, { pos: 'N', lemma: os, row, case: cas, num: 'sg', gender: 'm', proper: true, src: 'fw', weight: 3 });
  }
  // Heliand proper names (all attested forms, with their case) — heliand.names from pipeline/kone/build_names.py
  const nameRows = new Map();
  const nameRow = (lemma, en) => {
    if (!nameRows.has(lemma)) {
      const row = { id: `name:${lemma}`, word: lemma, english: en, gender: 'M', frequency: 0, proper: true, pos_code: 'NPR' };
      row._pos = 'N';
      row._senses = [en];
      nameRows.set(lemma, row);
    }
    return nameRows.get(lemma);
  };
  for (const [k, list] of Object.entries((heliand.names && heliand.names.forms) || {})) {
    for (const [lemma, en, cas, num, count] of list) {
      const row = nameRow(lemma, en);
      const arr = index.get(k) || [];
      arr.push({ pos: 'N', lemma, row, case: cas || 'nom', num: num || 'sg', gender: 'm', proper: true, src: 'name', weight: 3 + Math.log1p(count) });
      index.set(k, arr);
    }
  }
  for (const [lemma, en] of Object.entries((heliand.names && heliand.names.english) || {})) {
    const k = normKey(lemma);
    const arr = index.get(k) || [];
    for (const cas of ['nom', 'acc', 'dat']) {
      if (!arr.some((x) => x.src === 'name' && x.case === cas)) arr.push({ pos: 'N', lemma, row: nameRow(lemma, en), case: cas, num: 'sg', gender: 'm', proper: true, src: 'name', weight: 2.5 });
    }
    index.set(k, arr);
  }
  for (const [form, v] of Object.entries(NEG_FUSIONS)) {
    if (!v) continue;
    const [lemma, tense, mood, person, num] = v;
    const row = rows.find((r) => r.word === lemma && r.verb && r.verb.ok);
    add(form, { pos: 'V', lemma, row, vform: 'fin', tense, mood, person, num, neg: true, src: 'fw', weight: 3 });
  }

  // 4. attested Heliand forms
  const nprNum = new Map(); // row id → numbers seen with the proper-noun tag
  // Heliand words missing from the dictionary, with English learned from the aligned translation (senses.json → extra)
  const extraRows = new Map();
  const extraRow = (hlemma) => {
    const e = heliand.extra && heliand.extra[hlemma];
    if (!e) return null;
    if (!extraRows.has(hlemma)) {
      const [en, tag] = e;
      const pos = /^N/.test(tag) ? 'N' : /^ADJ/.test(tag) ? 'ADJ' : /^ADV/.test(tag) ? 'ADV' : 'V';
      const row = { id: `hp:${hlemma}`, word: hlemma, english: en, gender: 'M', frequency: 0, pos_code: pos === 'N' ? 'st. M.' : pos === 'ADJ' ? 'Adj.' : pos === 'ADV' ? 'Adv.' : 'V.', helipadOnly: true };
      row._pos = pos;
      row._senses = [en];
      if (pos === 'V') row.verb = { ok: true, extra: true };
      extraRows.set(hlemma, row);
    }
    return extraRows.get(hlemma);
  };
  for (const [k, list] of Object.entries(heliand.forms || {})) {
    for (const [hlemma, id, tag, featStr, count] of list) {
      let row = id != null ? byId.get(id) : extraRow(hlemma);
      const f = parseFeats(featStr);
      const w = 1 + Math.log1p(count);
      if (/^(PRO|PRO\$|D|WPRO)$/.test(tag)) {
        // closed-class words: strengthen the matching engine readings
        // (for PRO$ — possessive use — HeliPaD records the case of the possessed noun, so boost the genitive)
        const poss = tag === 'PRO$';
        for (const x of index.get(k) || []) {
          if ((x.pos === 'PRO' || x.pos === 'D')
            && (poss ? x.case === 'gen' || x.det === 'poss' : (!f.case || x.case === f.case) && (!f.num || x.num === f.num))) {
            x.weight += 0.5 * Math.log1p(count);
          }
        }
        continue;
      }
      // spelling variants of function words (thuo = thō, endi/ende …): copy the function-word readings
      const fwBase = FW[normKey(hlemma)];
      if (fwBase && /^(ADV|C|CONJ|P|NEG|WADV|ALSO)$/.test(tag) && !(index.get(k) || []).some((x) => x.src === 'fw')) {
        const arr = index.get(k) || [];
        for (const fa of fwBase) {
          const extra = fa.pos === 'P' ? { cases: (index.get(normKey(hlemma)) || []).find((x) => x.pos === 'P')?.cases || ['dat'] } : {};
          arr.push({ ...fa, ...extra, src: 'fw', weight: 3 });
        }
        index.set(k, arr);
        continue;
      }
      if (row && !contentOk(row)) row = null;
      let a = null;
      const v = vformFrom(tag, f);
      if (v && row) a = { pos: 'V', ...v };
      else if (/^(N|NPR)$/.test(tag) && row) a = { pos: 'N', case: f.case, num: f.num, gender: nounGender(row), proper: tag === 'NPR' };
      else if (/^(ADJ|ADJR|ADJS|Q|QR|QS)$/.test(tag) && row) {
        a = { pos: 'ADJ', case: f.case, num: f.num, gender: null, degree: tag.endsWith('R') ? 'cmp' : tag.endsWith('S') ? 'sup' : null };
      } else if (tag === 'NUM' && row) a = { pos: 'NUM', case: f.case, num: f.num };
      else if (tag === 'ADV' && row && !index.get(k)?.some((x) => x.src === 'fw')) a = { pos: 'ADV' };
      if (!a) continue;
      if (a.proper) nprNum.set(row.id, (nprNum.get(row.id) || '') + (f.num === 'pl' ? 'p' : 's'));
      if (a.case === undefined) delete a.case;
      const arr = index.get(k) || [];
      // merge with an equivalent engine analysis if there is one
      const same = arr.find((x) => x.row === row && x.pos === a.pos && x.case === a.case && x.num === a.num
        && x.tense === a.tense && x.person === a.person && x.vform === a.vform);
      if (same) {
        same.weight += w;
        same.attested = (same.attested || 0) + count;
      } else {
        arr.push({ ...a, lemma: row.word, row, helipad: hlemma, src: 'attested', attested: count, weight: w + prior(row) });
        index.set(k, arr);
      }
    }
  }
  for (const arr of index.values()) arr.sort((a, b) => b.weight - a.weight);

  // ── English → Old Saxon ───────────────────────────────────────────
  const enIndex = new Map(); // english lemma/phrase → [{ row, pos, rank }]
  for (const row of rows) {
    const pos = rowPos(row);
    if (!pos) continue;
    sensesOf(row).forEach((s, i) => {
      const k = s.toLowerCase();
      if (!enIndex.has(k)) enIndex.set(k, []);
      enIndex.get(k).push({ row, pos, rank: i });
    });
  }
  function lookupEnglish(lemma, pos) {
    const k = lemma.toLowerCase();
    const pref = PREFERRED[k] && normKey(PREFERRED[k]);
    let list = (enIndex.get(k) || []).filter((x) => !pos || x.pos === pos);
    if (!list.length && pref) {
      list = rows.filter((r) => normKey(r.word) === pref && (!pos || rowPos(r) === pos)).map((row) => ({ row, pos: rowPos(row), rank: 0 }));
    }
    return list
      .map((x) => ({
        ...x,
        score: prior(x.row) - x.rank * 0.8 + (paradigm(x.row) ? 1 : -3) - (x.row.is_reconstructed ? 0.5 : 0)
          + (pref && normKey(x.row.word) === pref ? 5 : 0),
      }))
      .sort((a, b) => b.score - a.score);
  }

  // ── generation helpers ────────────────────────────────────────────
  const first = (arr) => (arr && arr.length ? arr[0] : null);
  function nounForm(row, cas, num) {
    const p = paradigm(row);
    if (!p || !p.tables) return null;
    const g = nounGender(row);
    const cells = p.tables[0].cells;
    return first(cells[`${CASE_LETTER[cas]}${g}${NUM_LETTER[num]}`])
      || first(cells[`${CASE_LETTER[cas]}-${NUM_LETTER[num]}`]);
  }
  function adjForm(row, cas, num, gender, weak) {
    const p = paradigm(row);
    if (!p || !p.tables) return null;
    const t = p.tables.find((x) => x.weak === !!weak) || p.tables[0];
    return first(t.cells[`${CASE_LETTER[cas]}${gender || 'm'}${NUM_LETTER[num]}`]);
  }
  function verbForm(row, { tense = 'pres', mood = 'ind', person = 3, num = 'sg', vform = 'fin' }) {
    const p = paradigm(row);
    if (!p || !p.verb) return null;
    if (vform === 'inf') return first(p.verb.inf);
    if (vform === 'ptcp') return first(p.verb['part.pret']);
    if (vform === 'ptcp.pres') return first(p.verb['part.pres']);
    const pn = num === 'sg' ? `${person}sg` : 'pl';
    if (mood === 'imp') return first(p.verb[`pres.imp.${num === 'sg' ? '2sg' : 'pl'}`]);
    return first(p.verb[`${tense}.${mood}.${pn}`]);
  }
  function pronounForm(person, num, gender, cas) {
    const cells = pronounCells[person];
    const g = person === 3 ? gender || 'm' : '-';
    return first(cells[`${CASE_LETTER[cas]}${g}${NUM_LETTER[num]}`]);
  }
  function determinerForm(det, cas, num, gender, possLemma) {
    const cells = det === 'def' ? articleCells : det === 'dem' ? theseCells : possCells[possLemma];
    if (!cells) return null;
    const g = gender || 'm';
    return first(cells[`${CASE_LETTER[cas]}${g}${NUM_LETTER[num === 'du' ? 'pl' : num]}`])
      || first(cells[`${CASE_LETTER[cas] === 'I' ? 'D' : CASE_LETTER[cas]}${g}${NUM_LETTER[num === 'du' ? 'pl' : num]}`]);
  }
  function isProper(row) {
    if (row.proper) return true;
    const s = sensesOf(row)[0] || '';
    const seen = nprNum.get(row.id) || '';
    return rowPos(row) === 'N' && /^[A-Z]/.test(s) && seen.includes('s') && !seen.includes('p');
  }
  function whForm(cas, gender) {
    return first(intCells[`${CASE_LETTER[cas]}${gender || 'm'}s`]) || (gender === 'n' ? 'hwat' : 'hwē');
  }
  function framesOf(row) {
    const h = helipadOf.get(row.id);
    return (h && heliand.frames && heliand.frames[h]) || null;
  }
  function prepCases(lemma) {
    const a = (index.get(normKey(lemma)) || []).find((x) => x.pos === 'P');
    return a ? a.cases : ['dat'];
  }

  return {
    rows,
    byId,
    analyze: (token) => {
      const key = normKey(token);
      let list = index.get(key);
      if (!list) {
        // spelling variants of the normalised editions: epenthetic vowels (jungarun = jungrun),
        // -un/-on endings (jungrun = jungron)
        const k1 = key.replace(/([bdgkptfvhwszn])[aeiou]([rln])(?=[aeiou])/g, '$1$2');
        const swap = (k) => (k.endsWith('un') ? k.slice(0, -2) + 'on' : k.endsWith('on') ? k.slice(0, -2) + 'un' : k);
        for (const k of [k1, swap(key), swap(k1)]) {
          if (k !== key && index.get(k)) { list = index.get(k); break; }
        }
        // manuscript spellings: iuua/iwua = iuwa, gihuilik = gihwilīk, hier = hēr, thiod = thiad, hwann = hwan …
        if (!list) {
          for (const k of spellingVariants(key)) if (index.get(k)) { list = index.get(k); break; }
        }
      }
      list = list || [];
      // a word typed with length marks (gōdo, ên) prefers lemmas spelt with the same marks (gōd 'good', not god 'God')
      const acc = accents(token);
      if (!acc.size || list.length < 2) return list;
      const fit = (a) => {
        const la = accents(a.lemma || '');
        return [...acc].every((c) => la.has(c)) ? 1.6 : 0.5;
      };
      return list.map((a) => ({ ...a, weight: a.weight * fit(a) })).sort((x, y) => y.weight - x.weight);
    },
    lookupEnglish,
    senses: sensesOf,
    nounGender,
    nounForm,
    adjForm,
    verbForm,
    pronounForm,
    determinerForm,
    whForm,
    isProper,
    framesOf,
    prepCases,
    corpusCount: (row) => corpusCount.get(row.id) || 0,
    paradigm,
    size: index.size,
  };
}

function verbCellFeats(key) {
  if (key === 'inf') return { vform: 'inf' };
  if (key === 'part.pret') return { vform: 'ptcp' };
  if (key === 'part.pres') return { vform: 'ptcp.pres' };
  const m = key.match(/^(pres|pret)\.(ind|subj|imp)\.(1sg|2sg|3sg|pl)$/);
  if (!m) return null;
  const [, tense, mood, pn] = m;
  if (mood === 'imp') return { vform: 'fin', tense, mood, person: 2, num: pn === 'pl' ? 'pl' : 'sg' };
  if (pn === 'pl') return { vform: 'fin', tense, mood, person: null, num: 'pl' };
  return { vform: 'fin', tense, mood, person: Number(pn[0]), num: 'sg' };
}
