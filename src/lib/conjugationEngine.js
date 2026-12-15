/*
 * Old Saxon Conjugation Engine
 * ============================
 *
 * conjugate(spec) -> { principalParts, cells, notes, label }
 *
 * spec
 *   { type: 'strong', lemma, cls: 'I'..'VII', sub?: 'a'|'b' (class III),
 *     noGi?: bool, overrides?: { pretSg?: [..], pretPl?: [..], pp?: [..] } }
 *   { type: 'weak', lemma, cls: 1|2|3, weight?: 'short'|'long' (class 1),
 *     noGi?: bool, overrides?: { pret?: [..], pp?: [..] } }
 *   { type: 'pretpres', lemma }          witan, kunnan, skulan, mugan, mōtan …
 *   { type: 'anomalous', lemma }         wesan, dōn, gān, stān, willian
 *
 * cells: keys 'pres.ind.1sg' … 'pret.subj.pl', 'pres.imp.2sg', 'pres.imp.pl',
 *        'inf', 'ger.gen', 'ger.dat', 'part.pres', 'part.pret'
 *        Each value is an array of forms (most common first).
 *        A leading '*' marks a form filled in by analogy (not attested).
 *
 * Rules follow the Old Saxon grammar §§407–452 (strong classes I–VII,
 * weak classes 1–3, preterite-presents, athematic verbs).
 */

// ─────────────────────────────────────────────────────────────────
// Phonology helpers
// ─────────────────────────────────────────────────────────────────

const VOWELS = new Set('aeiouāēīōūâêîôûė');
const isV = (ch) => VOWELS.has(ch);
const VOICELESS = new Set(['p', 't', 'k', 's', 'h', 'f']);

export const PREFIXES = [
  'withar', 'wiđar', 'undar', 'oƀar', 'ovar', 'nithar', 'umbi', 'thurh', 'after',
  'fram', 'furi', 'ful', 'for', 'far', 'and', 'ant', 'ana', 'ūt', 'up', 'te', 'ti', 'tō',
  'bi', 'gi', 'af', 'an', 'in', 'ā', 'a',
];

const ONSETS = new Set([
  'b', 'c', 'd', 'đ', 'f', 'ƀ', 'g', 'h', 'j', 'k', 'l', 'm', 'n', 'p', 'q', 'r', 's', 't', 'v', 'w', 'z', 'th',
  'bl', 'br', 'dr', 'dw', 'fl', 'fr', 'gl', 'gn', 'gr', 'hl', 'hn', 'hr', 'hw', 'kl', 'kn', 'kr', 'kw',
  'pl', 'pr', 'sk', 'sl', 'sm', 'sn', 'sp', 'st', 'sw', 'tr', 'tw', 'wl', 'wr', 'thr', 'thw', 'đr', 'đw',
  'skr', 'skw', 'spr', 'str', 'spl',
]);

function onsetOf(word) {
  let i = 0;
  while (i < word.length && !isV(word[i])) i++;
  return word.slice(0, i);
}

/**
 * Split a known prefix off a verb: 'farlātan' → ['far', 'lātan'].
 * `known` (optional Set) lists bare verbs; a remainder found there is
 * accepted even if its onset looks unusual.
 */
// Short prefixes that are easily confused with root syllables: only split
// them off when the remainder is a known verb.
const RISKY = new Set(['a', 'ā', 'af', 'an', 'in', 'up', 'te', 'ti', 'ful']);

export function splitPrefix(lemma, known) {
  for (const p of PREFIXES) {
    if (!lemma.startsWith(p) || lemma.length - p.length < 4) continue;
    const rest = lemma.slice(p.length);
    if (known && known.has(rest)) return [p, rest];
    if (RISKY.has(p)) continue;
    if (ONSETS.has(onsetOf(rest)) && [...rest].some(isV)) return [p, rest];
  }
  return ['', lemma];
}

/** Root analysis of a stem: head + nucleus + coda (last syllable). */
function splitRoot(stem) {
  let i = stem.length;
  while (i > 0 && !isV(stem[i - 1])) i--;
  let j = i;
  while (j > 0 && isV(stem[j - 1])) j--;
  if (i - j > 2) j = i - 2;
  // 'qu' = /kw/: the u belongs to the onset
  if (stem[j] === 'u' && stem[j - 1] === 'q' && i - j > 1) j++;
  return { head: stem.slice(0, j), nucleus: stem.slice(j, i), coda: stem.slice(i) };
}

const DEGEM = {
  bb: 'ƀ', ff: 'ƀ', gg: 'g', dd: 'd', tt: 't', pp: 'p', kk: 'k', hh: 'h',
  ll: 'l', mm: 'm', nn: 'n', ss: 's', rr: 'r', ck: 'k',
};

function degeminate(stem) {
  const tail = stem.slice(-2);
  return DEGEM[tail] ? stem.slice(0, -2) + DEGEM[tail] : stem;
}

const isGeminate = (stem) => !!DEGEM[stem.slice(-2)];

/** Join stem + ending with final devoicing of ƀ/v (driƀ- → drêf). */
function join(stem, ending = '') {
  if (!ending || !isV(ending[0])) {
    if (stem.endsWith('ƀ') || stem.endsWith('v')) stem = `${stem.slice(0, -1)}f`;
  }
  return stem + ending;
}

const uniq = (arr) => [...new Set(arr.filter(Boolean))];
const cross = (stems, endings) => uniq(stems.flatMap((s) => endings.map((e) => join(s, e))));

// ─────────────────────────────────────────────────────────────────
// Endings (§410 strong, §434 weak)
// ─────────────────────────────────────────────────────────────────

const STRONG_PRES = {
  'ind.1sg': ['u', 'o'], 'ind.2sg': ['is'], 'ind.3sg': ['id'], 'ind.pl': ['ad'],
  'subj.1sg': ['e', 'a'], 'subj.2sg': ['es', 'as'], 'subj.3sg': ['e', 'a'], 'subj.pl': ['en', 'an'],
};
const JA_PRES = { // strong ja-presents and weak class 1 (§410 N.1, §434)
  'ind.1sg': ['iu'], 'ind.2sg': ['is'], 'ind.3sg': ['id'], 'ind.pl': ['iad', 'ead'],
  'subj.1sg': ['ie', 'ia', 'ea'], 'subj.2sg': ['ies', 'ias', 'eas'], 'subj.3sg': ['ie', 'ia', 'ea'], 'subj.pl': ['ien', 'ian', 'ean'],
};
const WEAK_PRET = {
  'ind.1sg': ['a', 'e'], 'ind.2sg': ['es'], 'ind.3sg': ['a', 'e'], 'ind.pl': ['un'],
  'subj.1sg': ['i'], 'subj.2sg': ['is'], 'subj.3sg': ['i'], 'subj.pl': ['in'],
};

const PERSONS = ['1sg', '2sg', '3sg', 'pl'];

// ─────────────────────────────────────────────────────────────────
// Strong verbs
// ─────────────────────────────────────────────────────────────────

// Roots with Germanic *hw: h ~ w instead of h ~ g (līhan: liwun; sehan: sāwun)
const H_TO_W = ['līh', 'lih', 'seh'];
// Roots showing s ~ r (kiosan: kurun, gikoran; wesan: wārun)
const S_TO_R = ['kios', 'lios', 'drios', 'wes'];
// Roots without grammatical alternation despite final h/s
const NO_VERNER = ['flioh', 'les', 'nes'];

// Irregular principal parts (forms without prefix), §§411–431
const STRONG_OVERRIDES = {
  kum: { pretSg: ['quam'], pretPl: ['quām'], pp: ['kuman'], noGi: true, uniform: true },
  find: { pretSg: ['fand'], pretPl: ['fund'], pp: ['fundan'], noGi: true },
  'fīth': { pretSg: ['fand', 'fōth'], pretPl: ['fund'], pp: ['fundan'], noGi: true },
  'fīđ': { pretSg: ['fand', 'fōđ'], pretPl: ['fund'], pp: ['fundan'], noGi: true },
  werth: { pretSg: ['warth', 'ward', 'wart'], pretPl: ['wurd', 'wurth'], pp: ['wordan', 'wurthan'], noGi: true },
  'werđ': { pretSg: ['warđ', 'ward', 'wart'], pretPl: ['wurd', 'wurđ'], pp: ['wordan', 'wurđan'], noGi: true },
  drink: { noGi: true },
  wind: { noGi: true },
  'hêt': { giOptional: true },
  et: { pretSg: ['āt'] },
  fret: { pretSg: ['frāt'] },
  stand: { pretSg: ['stōd'], pretPl: ['stōd'], pp: ['gistandan'] },
  gang: { pretSg: ['geng', 'gieng'], pretPl: ['geng', 'gieng'] },
  hald: { pretSg: ['held', 'hield'], pretPl: ['held', 'hield'] },
  wald: { pretSg: ['weld', 'wield'], pretPl: ['weld', 'wield'] },
  'fāh': { pretSg: ['fēng', 'fieng'], pretPl: ['fēng', 'fieng'], pp: ['gifangan'] },
  'hāh': { pretSg: ['hēng', 'hieng'], pretPl: ['hēng', 'hieng'], pp: ['gihangan'] },
  hauw: { pretSg: ['heu'], pretPl: ['heuw'], pp: ['gihauwan'] },
};

// Tiefenbach writes plain e where Köbler writes ė: compare table keys with ė folded to e
const foldE = (s) => s.replace(/ė/g, 'e');

function findOverride(stem) {
  const keys = Object.keys(STRONG_OVERRIDES).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    if (!foldE(stem).endsWith(foldE(k))) continue;
    const before = stem.slice(0, stem.length - k.length);
    if (!before || PREFIXES.includes(before) || PREFIXES.some((p) => before === p)) return [k, STRONG_OVERRIDES[k]];
  }
  return [null, null];
}

function infinitiveStem(lemma) {
  for (const e of ['an', 'en', 'on']) if (lemma.endsWith(e) && lemma.length > e.length + 1) return lemma.slice(0, -e.length);
  return null;
}

/** Ablaut grades per class: nucleus replacements for each stem. */
function grades(cls, sub, nucleus, coda) {
  const N = nucleus;
  switch (cls) {
    case 'I':
      if (!['ī', 'i', 'î'].includes(N)) return null;
      return { pres: [N], pres1: [N], pres23: [N], imp: [N], sg: ['ê'], pl: ['i'], pp: ['i'] };
    case 'II':
      if (['ū', 'u', 'û'].includes(N)) return { pres: [N], pres1: [N], pres23: [N], imp: [N], sg: ['ô'], pl: ['u'], pp: ['o'] };
      if (['eu', 'iu'].includes(N) && coda === 'w') {
        return { pres: [N], pres1: [N], pres23: [N], imp: [N], sg: ['au'], pl: ['u'], pp: ['o'], dropWSg: true };
      }
      if (!['io', 'eo', 'ie', 'ia', 'iu'].includes(N)) return null;
      return { pres: [N], pres1: ['iu'], pres23: ['iu'], imp: [N, 'iu'], sg: ['ô'], pl: ['u'], pp: ['o'] };
    case 'III':
      if (!['e', 'i', 'ė'].includes(N)) return null;
      if (sub === 'a') return { pres: ['i'], pres1: ['i'], pres23: ['i'], imp: ['i'], sg: ['a'], pl: ['u'], pp: ['u'] };
      return { pres: [N], pres1: ['i'], pres23: ['i'], imp: [N, 'i'], sg: ['a'], pl: ['u'], pp: ['o'] };
    case 'IV':
      if (['u'].includes(N)) return { pres: ['u'], pres1: ['u'], pres23: ['u'], imp: ['u'], sg: ['a'], pl: ['ā'], pp: ['u'] };
      if (['m', 'n'].includes(coda[0]) && ['e', 'i'].includes(N)) {
        return { pres: ['i'], pres1: ['i'], pres23: ['i'], imp: ['i'], sg: ['a'], pl: ['ā'], pp: ['u'] };
      }
      if (!['e', 'i', 'ė'].includes(N)) return null;
      return { pres: [N], pres1: ['i'], pres23: ['i'], imp: [N, 'i'], sg: ['a'], pl: ['ā'], pp: ['o'] };
    case 'V':
      if (!['e', 'i', 'ė'].includes(N)) return null;
      return { pres: [N], pres1: ['i'], pres23: ['i'], imp: [N, 'i'], sg: ['a'], pl: ['ā'], pp: ['e'] };
    case 'VI':
      if (!['a', 'ė', 'e'].includes(N)) return null;
      return { pres: ['a'], pres1: ['a'], pres23: ['ė', 'a'], imp: ['a'], sg: ['ō', 'uo'], pl: ['ō', 'uo'], pp: ['a'] };
    case 'VII':
      if (['ê', 'ā'].includes(N)) return { pres: [N], pres1: [N], pres23: [N], imp: [N], sg: ['ē', 'ie'], pl: ['ē', 'ie'], pp: [N] };
      if (['ô', 'ō', 'uo'].includes(N)) return { pres: [N], pres1: [N], pres23: [N], imp: [N], sg: ['eo', 'io'], pl: ['eo', 'io'], pp: [N] };
      if (N === 'a') return { pres: ['a'], pres1: ['a'], pres23: ['e', 'a'], imp: ['a'], sg: ['e'], pl: ['e'], pp: ['a'] };
      if (N === 'au') return { pres: [N], pres1: [N], pres23: [N], imp: [N], sg: ['eu'], pl: ['eu'], pp: [N] };
      return null;
    default:
      return null;
  }
}

function strongVerb(spec) {
  const lemma = spec.lemma;
  const cls = spec.cls;
  const notes = [];
  const [prefix, bare] = spec.prefix != null ? [spec.prefix, lemma.slice(spec.prefix.length)] : splitPrefix(lemma, spec.known);

  // ja-presents (biddian, sittian, liggian, hėbbian, swėrian, wōpian …)
  let ja = false;
  let presStem;
  let base;
  if (/[ie]an$/.test(bare) && bare.length > 4 && ['V', 'VI', 'VII'].includes(cls)) {
    ja = true;
    presStem = bare.slice(0, -3);
    base = degeminate(presStem);
    const r = splitRoot(base);
    let n = r.nucleus;
    if (cls === 'V' && n === 'i') n = 'e';
    if (cls === 'VI' && ['ė', 'e'].includes(n)) n = 'a';
    base = r.head + n + r.coda;
  } else {
    presStem = infinitiveStem(bare);
    if (!presStem) throw new Error('A strong verb infinitive should end in -an (e.g. bindan).');
    base = presStem;
  }

  const root = splitRoot(base);
  const { nucleus, coda } = root;
  const head = prefix + root.head;
  presStem = prefix + presStem;
  if (!nucleus) throw new Error(`Could not find the root vowel of “${lemma}”.`);
  const sub = spec.sub || (['m', 'n'].includes(coda[0]) ? 'a' : 'b');
  const [ovKey, ov] = findOverride(base);
  let g = grades(cls, sub, nucleus, coda);
  if (!g && ov && ov.pretSg && ov.pretPl && ov.pp) {
    g = { pres: [nucleus], pres1: [nucleus], pres23: [nucleus], imp: [nucleus], sg: [], pl: [], pp: [] };
  }
  if (!g) {
    throw new Error(`The root vowel “${nucleus}” does not fit strong class ${cls}${cls === 'III' ? sub : ''}.`);
  }
  const o = { ...(ov || {}), ...(spec.overrides || {}) };

  const mk = (n, c = coda) => head + n + c;

  // grammatical alternation (Verner's law)
  let plCodas = [coda];
  let sgCodas = [coda];
  const noVerner = NO_VERNER.some((r) => base.endsWith(r)) || spec.verner === false;
  if (!noVerner && coda === 'h' && ['I', 'II', 'V', 'VI'].includes(cls)) {
    const rep = H_TO_W.some((r) => base.endsWith(r)) ? 'w' : 'g';
    plCodas = [rep];
    if (cls === 'VI') sgCodas = [rep];
    notes.push(`Grammatical alternation: h ~ ${rep} in the preterite${cls === 'VI' ? '' : ' plural'} and past participle.`);
  } else if (!noVerner && coda === 's' && S_TO_R.some((r) => base.endsWith(r))) {
    plCodas = ['r'];
    notes.push('Grammatical alternation: s ~ r in the preterite plural and past participle.');
  } else if (!noVerner && /^(r?)(th|đ)$/.test(coda) && ['I', 'II', 'III', 'V'].includes(cls)) {
    plCodas = [coda.replace(/th|đ/, 'd'), coda];
    notes.push('Grammatical alternation: th/đ ~ d in the preterite plural and past participle (often levelled in the manuscripts).');
  }

  // stems
  const presAll = o.uniform ? [presStem] : g.pres.map((n) => mk(n));
  const pres1 = ja ? [presStem] : (o.uniform ? [presStem] : g.pres1.map((n) => mk(n)));
  const pres23 = ja ? [degeminate(presStem)] : (o.uniform ? [presStem] : g.pres23.map((n) => mk(n)));
  const imp = ja ? [degeminate(presStem)] : (o.uniform ? [presStem] : g.imp.map((n) => mk(n)));

  let pretSg;
  if (o.pretSg) pretSg = o.pretSg.map((f) => prefix + f);
  else pretSg = g.sg.flatMap((n) => sgCodas.map((c) => mk(n, g.dropWSg ? c.replace(/w$/, '') : c)));
  // final double consonants: both spellings (fel(l), bigan(n)); fell is the usual one
  pretSg = uniq(pretSg.map((s) => join(s)).flatMap((f) => {
    const m = f.match(/(.)\1$/);
    if (!m || isV(m[1])) return [f];
    return m[1] === 'l' ? [f, f.slice(0, -1)] : [f.slice(0, -1), f];
  }));

  let pretPl;
  if (o.pretPl) pretPl = o.pretPl.map((f) => prefix + f);
  else pretPl = g.pl.flatMap((n) => plCodas.map((c) => mk(n, c)));

  let pp;
  const noGi = spec.noGi != null ? spec.noGi : (!!prefix || !!o.noGi);
  if (o.pp) {
    // override forms are given for the bare verb; a prefix replaces gi-
    pp = o.pp.map((f) => (prefix ? prefix + f.replace(/^gi/, '') : f));
  } else {
    const ppStems = g.pp.flatMap((n) => plCodas.map((c) => mk(n, c)));
    pp = ppStems.map((s) => (noGi ? '' : 'gi') + join(s, 'an'));
  }
  if (o.giOptional && !prefix) pp = uniq([...pp, ...pp.map((f) => (f.startsWith('gi') ? f.slice(2) : `gi${f}`))]);
  if (noGi && !prefix && o.noGi) notes.push('The past participle is formed without gi- (§410 Nota 8).');

  const cells = {};
  const P = (k, v) => { if (v && v.length) cells[k] = uniq(v); };

  if (ja) {
    P('pres.ind.1sg', cross([presStem], JA_PRES['ind.1sg']));
    P('pres.ind.2sg', cross(pres23, JA_PRES['ind.2sg']));
    P('pres.ind.3sg', cross(pres23, JA_PRES['ind.3sg']));
    P('pres.ind.pl', cross([presStem], JA_PRES['ind.pl']));
    for (const p of PERSONS) P(`pres.subj.${p}`, cross([presStem], JA_PRES[`subj.${p}`]));
    P('pres.imp.2sg', cross(imp, ['i']));
    P('pres.imp.pl', cells['pres.ind.pl']);
    P('inf', cross([presStem], ['ian', 'ean', 'ien']));
    P('ger.gen', cross([presStem], ['iannias']));
    P('ger.dat', cross([presStem], ['ianne', 'ienne']));
    P('part.pres', cross([presStem], ['iandi', 'iendi']));
    notes.push('Present formed with the suffix -j-: gemination and i-ending throughout, except 2nd/3rd sg. indicative and the imperative (§424).');
  } else {
    P('pres.ind.1sg', cross(pres1, STRONG_PRES['ind.1sg']));
    P('pres.ind.2sg', cross(pres23, STRONG_PRES['ind.2sg']));
    P('pres.ind.3sg', cross(pres23, STRONG_PRES['ind.3sg']));
    P('pres.ind.pl', cross(presAll, STRONG_PRES['ind.pl']));
    for (const p of PERSONS) P(`pres.subj.${p}`, cross(presAll, STRONG_PRES[`subj.${p}`]));
    P('pres.imp.2sg', imp.map((s) => join(s)));
    P('pres.imp.pl', cells['pres.ind.pl']);
    P('inf', cross(presAll, ['an', 'en']));
    P('ger.gen', cross(presAll, ['annias']));
    P('ger.dat', cross(presAll, ['anne', 'anna']));
    P('part.pres', cross(presAll, ['andi']));
  }

  P('pret.ind.1sg', pretSg);
  P('pret.ind.3sg', pretSg);
  P('pret.ind.2sg', cross(pretPl, ['i']));
  P('pret.ind.pl', cross(pretPl, ['un']));
  P('pret.subj.1sg', cross(pretPl, ['i']));
  P('pret.subj.2sg', cross(pretPl, ['is']));
  P('pret.subj.3sg', cross(pretPl, ['i']));
  P('pret.subj.pl', cross(pretPl, ['in']));
  P('part.pret', pp);

  if (cls === 'VI' && !ja) notes.push('2nd/3rd sg. present often show umlaut (ferid beside farid); preterite ō is often written uo (fuor).');
  if (cls === 'VII' && nucleus === 'a') notes.push('2nd/3rd sg. present may show umlaut (fellid), though unumlauted forms prevail.');
  if (['III', 'IV', 'V'].includes(cls) && g.pres1[0] === 'i' && g.pres[0] !== 'i') {
    notes.push('e → i in the singular of the present indicative (and optionally the imperative).');
  }
  if (ovKey) notes.push('Irregular principal parts as given in the grammar.');

  const inf = cells.inf[0];
  return {
    cells,
    notes,
    principalParts: [inf, cells['pres.ind.1sg'][0], pretSg[0], cells['pret.ind.pl'][0], pp[0]],
    label: `strong verb, class ${cls}${cls === 'III' ? (sub === 'a' ? ' (nasal + consonant)' : ' (liquid + consonant)') : ''}${ja ? ', j-present' : ''}`,
  };
}

// ─────────────────────────────────────────────────────────────────
// Weak verbs
// ─────────────────────────────────────────────────────────────────

// Preterites without middle vowel / without umlaut (§§436 N., 437 N., 438, 439)
const WEAK1_OVERRIDES = {
  bugg: { pret: [], pp: ['giboht'], note: 'Preterite not attested.' },
  'sōk': { pret: ['sōhta'], pp: ['gisōht'] },
  'thėnk': { pret: ['thāhta'], pp: [] },
  thenk: { pret: ['thāhta'], pp: [] },
  thunk: { pret: ['thūhta'], pp: [] },
  wirk: { pret: ['warhta'], pp: ['giwarht'] },
  'brėng': { pret: ['brāhta'], pp: ['brāht'] },
  breng: { pret: ['brāhta'], pp: ['brāht'] },
  'wėkk': { pret: ['wahta', 'wahte'], pp: ['giwėkid'] },
  hugg: { pret: ['hogda', 'hugda'], pp: ['gihugd'] },
  'lėgg': { pret: ['lagda', 'lėgda'], pp: ['gilėgid'] },
  'sėll': { pret: ['salda'], pp: ['gisald'] },
  'tėll': { pret: ['talda'], pp: ['gitald'] },
  'lėtt': { pret: ['latta', 'lėtta'], pp: [] },
  'quėdd': { pret: ['quadda', 'quėdda'], pp: [] },
  'sėtt': { pret: ['satta', 'sėtta'], pp: ['gisėt'] },
  skudd: { pret: ['skudda'], pp: [] },
  full: { pret: ['fulda'], pp: ['gifullid'] },
  kuss: { pret: ['kusta'], pp: ['gikussid'] },
  'dôp': { pret: ['dôpta', 'dôpida'] },
};
const WEAK_NO_GI = ['fūs', 'lôs', 'kėnn', 'nėgl', 'brėng', 'breng'];

function findWeakOverride(stem) {
  const keys = Object.keys(WEAK1_OVERRIDES).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    if (!foldE(stem).endsWith(foldE(k))) continue;
    const before = stem.slice(0, stem.length - k.length);
    if (!before || PREFIXES.includes(before)) return [k, before, WEAK1_OVERRIDES[k]];
  }
  return [null, '', null];
}

function weakPreterite(cells, pretStems, pp) {
  const P = (k, v) => { if (v && v.length) cells[k] = uniq(v); };
  for (const p of PERSONS) {
    P(`pret.ind.${p}`, pretStems.flatMap((s) => WEAK_PRET[`ind.${p}`].map((e) => s + e)));
    P(`pret.subj.${p}`, pretStems.flatMap((s) => WEAK_PRET[`subj.${p}`].map((e) => s + e)));
  }
  P('part.pret', pp);
}

/** Syncopated preterite stem of a long-stemmed weak verb: hôr- → hôrd, grōt- → grōtt, sėnd- → sėnd. */
function syncopatedStem(stem) {
  const { coda } = splitRoot(stem);
  if (!coda || /[^aeiouāēīōūâêîôûė][lrmn]$/.test(coda) || /[lrmn][lrmn]$/.test(coda) || /[wj]$/.test(coda)) return `${stem}id`;
  const last = stem.slice(-1);
  const s = isGeminate(stem) ? stem.slice(0, -1) : stem;
  if (['d', 't'].includes(last) && coda.length > 1 && !isGeminate(stem)) return s; // sėnd-a, lêst-a
  if (last === 't' || (VOICELESS.has(last) && last !== 'h')) return `${s}t`; // grōtta, dôpta, kusta
  if (stem.endsWith('ht')) return s;
  return `${s}d`; // hôrda, fōrda, lêdda, kūđda
}

function weakVerb(spec) {
  const lemma = spec.lemma;
  const notes = [];
  const [prefix, bare] = spec.prefix != null ? [spec.prefix, lemma.slice(spec.prefix.length)] : splitPrefix(lemma, spec.known);
  const cells = {};
  const P = (k, v) => { if (v && v.length) cells[k] = uniq(v); };
  let cls = Number(spec.cls);

  // class 3: hėbbian, sėggian, libbian
  if (cls === 3) {
    const key3 = foldE(bare).replace(/^ha/, 'he').replace(/ien$/, 'ian');
    const t = WEAK3[Object.keys(WEAK3).find((k) => foldE(k) === key3)];
    if (!t) cls = /[oō]n$/.test(bare) ? 2 : 1;
    else {
      for (const [k, v] of Object.entries(t.cells)) P(k, v.map((f) => (f.startsWith('*') ? `*${prefix}${f.slice(1)}` : prefix + f)));
      if (cells['part.pret'] && prefix) cells['part.pret'] = cells['part.pret'].map((f) => f.replace(`${prefix}gi`, prefix));
      notes.push(...t.notes);
      return finishWeak(cells, notes, 'weak verb, class 3 (-ai-)');
    }
  }

  const noGi = spec.noGi != null ? spec.noGi : (!!prefix || WEAK_NO_GI.some((r) => foldE(bare).startsWith(foldE(r))));
  const gi = noGi ? '' : 'gi';

  if (cls === 2) {
    const m = bare.match(/^(.*?)([oō])(ia)?n$/);
    if (!m) throw new Error('A weak class 2 verb should end in -on or -ōn (e.g. salƀon).');
    const S = prefix + m[1] + m[2];
    P('pres.ind.1sg', [`${S}n`]);
    P('pres.ind.2sg', [`${S}s`]);
    P('pres.ind.3sg', [`${S}d`]);
    P('pres.ind.pl', [`${S}d`, `${S}iad`]);
    P('pres.subj.1sg', [S, `${S}ie`]);
    P('pres.subj.2sg', [`${S}s`]);
    P('pres.subj.3sg', [S, `${S}ie`]);
    P('pres.subj.pl', [`${S}n`, `${S}ian`]);
    P('pres.imp.2sg', [S]);
    P('pres.imp.pl', cells['pres.ind.pl']);
    P('inf', [`${S}n`, `${S}ian`]);
    P('ger.dat', [`${S}nne`, `${S}nna`]);
    P('part.pres', [`${S}ndi`, `${S}geandi`]);
    weakPreterite(cells, [`${S}d`], [`${gi}${m[1]}${m[2]}d`].map((f) => prefix + f));
    return finishWeak(cells, notes, 'weak verb, class 2 (-ō-)');
  }

  // class 1
  const m = bare.match(/^(.*?)[ie]an$/) || bare.match(/^(.*?)ien$/);
  if (!m) throw new Error('A weak class 1 verb should end in -ian (e.g. hôrian, frėmmian).');
  const stem = m[1];
  const { nucleus, coda } = splitRoot(stem);
  const shortVowel = nucleus.length === 1 && 'aeiouė'.includes(nucleus);
  let weight = spec.weight;
  if (!weight) {
    if (shortVowel && (isGeminate(stem) || ['r', 'đ', 'th'].includes(coda))) weight = 'short';
    else weight = 'long';
  }
  const S = prefix + stem;
  const D = weight === 'short' ? prefix + degeminate(stem) : S;

  P('pres.ind.1sg', cross([S], JA_PRES['ind.1sg']));
  P('pres.ind.2sg', cross([D], JA_PRES['ind.2sg']));
  P('pres.ind.3sg', cross([D], JA_PRES['ind.3sg']));
  P('pres.ind.pl', cross([S], JA_PRES['ind.pl']));
  for (const p of PERSONS) P(`pres.subj.${p}`, cross([S], JA_PRES[`subj.${p}`]));
  P('pres.imp.2sg', [`${D}i`]);
  P('pres.imp.pl', cells['pres.ind.pl']);
  P('inf', cross([S], ['ian', 'ean', 'ien']));
  P('ger.gen', [`${S}iannias`]);
  P('ger.dat', [`${S}ianne`, `${S}ienne`]);
  P('part.pres', cross([S], ['iandi', 'eandi', 'iendi']));

  const [ovKey, , ov] = findWeakOverride(stem);
  const o = { ...(ov || {}), ...(spec.overrides || {}) };
  let pretStems;
  let pp;
  if (o.pret) {
    pretStems = o.pret.map((f) => prefix + f.slice(0, -1));
    if (ov && ov.note) notes.push(ov.note);
    if (ovKey) notes.push('Preterite without middle vowel and/or umlaut, as given in the grammar (§§ 436–439).');
  } else if (weight === 'short') {
    pretStems = [`${D}id`];
  } else {
    pretStems = [syncopatedStem(S)];
  }
  if (o.pp) {
    pp = o.pp.map((f) => (noGi && f.startsWith('gi') ? prefix + f.slice(2) : prefix + f));
  } else {
    pp = [`${prefix}${gi}${weight === 'short' ? degeminate(stem) : stem}id`];
  }
  weakPreterite(cells, pretStems, pp);
  if (weight === 'short') notes.push('Short root: gemination in the present except 2nd/3rd sg. indicative and the imperative; preterite in -ida (§436).');
  else if (!o.pret) notes.push('Long root: the middle vowel is usually lost in the preterite (§437).');
  return finishWeak(cells, notes, `weak verb, class 1 (-ja-), ${weight} root`);
}

function finishWeak(cells, notes, label) {
  const pretSg = cells['pret.ind.1sg'] || ['—'];
  return {
    cells,
    notes,
    principalParts: [cells.inf[0], cells['pres.ind.1sg'] ? cells['pres.ind.1sg'][0] : '—', pretSg[0],
      cells['pret.ind.pl'] ? cells['pret.ind.pl'][0] : '—', cells['part.pret'] ? cells['part.pret'][0] : '—'],
    label,
  };
}

// class 3 (§441, §442)
const WEAK3 = {
  'hėbbian': {
    cells: {
      'pres.ind.1sg': ['hėbbiu', 'habbiu'], 'pres.ind.2sg': ['haƀes', 'haƀas', 'haƀis'],
      'pres.ind.3sg': ['haƀed', 'haƀad', 'haƀid'], 'pres.ind.pl': ['hėbbiad', 'habbiad'],
      'pres.subj.1sg': ['hėbbie'], 'pres.subj.2sg': ['hėbbies'], 'pres.subj.3sg': ['hėbbie'], 'pres.subj.pl': ['hėbbien'],
      'pres.imp.2sg': ['haƀe', 'haƀa', 'haƀi'], 'pres.imp.pl': ['hėbbiad', 'habbiad'],
      inf: ['hėbbian', 'habbien'],
      'pret.ind.1sg': ['haƀda', 'habda', 'hadda'], 'pret.ind.2sg': ['haƀdes'], 'pret.ind.3sg': ['haƀda', 'habda', 'hadda'], 'pret.ind.pl': ['haƀdun'],
      'pret.subj.1sg': ['haƀdi', 'habdi'], 'pret.subj.2sg': ['*haƀdis'], 'pret.subj.3sg': ['haƀdi', 'habdi'], 'pret.subj.pl': ['habdin'],
      'part.pret': ['gihabd', 'gihad'],
    },
    notes: ['Forms from the paradigm in §442; the present participle is not attested.'],
  },
  'sėggian': {
    cells: {
      'pres.ind.1sg': ['sėggiu'], 'pres.ind.2sg': ['sagis', 'sėgis'], 'pres.ind.3sg': ['sagad', 'sagid'], 'pres.ind.pl': ['sėggiad'],
      'pres.subj.1sg': ['sėggie'], 'pres.subj.2sg': ['sėggies'], 'pres.subj.3sg': ['sėggie'], 'pres.subj.pl': ['sėggian'],
      'pres.imp.2sg': ['saga', 'sagi'], 'pres.imp.pl': ['sėggiad'],
      inf: ['sėggian'], 'part.pres': ['sėggiandi'],
      'pret.ind.1sg': ['sagda', 'sėgda'], 'pret.ind.2sg': ['sagdes'], 'pret.ind.3sg': ['sagda', 'sėgda'], 'pret.ind.pl': ['sagdun'],
      'pret.subj.1sg': ['sagdi'], 'pret.subj.2sg': ['sagdis'], 'pret.subj.3sg': ['sagdi'], 'pret.subj.pl': ['sagdin'],
      'part.pret': ['gisagd'],
    },
    notes: ['Present forms after §441; preterite in sagda (sėgda) without middle vowel.'],
  },
  libbian: {
    cells: {
      'pres.ind.1sg': ['libbiu'], 'pres.ind.2sg': ['*liƀos', '*liƀes'], 'pres.ind.3sg': ['liƀod'], 'pres.ind.pl': ['libbiad'],
      'pres.subj.1sg': ['libbie'], 'pres.subj.2sg': ['libbies'], 'pres.subj.3sg': ['libbie'], 'pres.subj.pl': ['libbien'],
      'pres.imp.2sg': ['*liƀo'], 'pres.imp.pl': ['libbiad'],
      inf: ['libbian'], 'part.pres': ['libbiandi'],
      'pret.ind.1sg': ['*liƀda'], 'pret.ind.2sg': ['*liƀdes'], 'pret.ind.3sg': ['*liƀda'], 'pret.ind.pl': ['*liƀdun'],
      'pret.subj.1sg': ['*liƀdi'], 'pret.subj.2sg': ['*liƀdis'], 'pret.subj.3sg': ['*liƀdi'], 'pret.subj.pl': ['*liƀdin'],
      'part.pret': ['*giliƀd'],
    },
    notes: ['Of libbian the grammar cites only 3rd sg. liƀod; forms marked * are modelled on hėbbian.'],
  },
};

// ─────────────────────────────────────────────────────────────────
// Preterite-presents (§§443–448) and athematic verbs (§§449–452)
// ─────────────────────────────────────────────────────────────────

const PRETPRES = {
  witan: {
    gloss: 'know', pres: { '1sg': ['wêt'], '2sg': ['wêst'], '3sg': ['wêt'], pl: ['witun'] },
    subj: { '1sg': ['witi'], '3sg': ['witi'], pl: ['witin'] }, part: ['witandi'],
    pret: { '1sg': ['wissa'], '3sg': ['wissa'], pl: ['wissun'] }, psubj: { '1sg': ['wissi'], '3sg': ['wissi'], pl: ['wissin'] },
    pp: ['giwitan'], note: 'Negated: nêt (= ni wêt) ‘does not know’.',
  },
  'êgan': {
    gloss: 'own', pres: { pl: ['êgun'] }, subj: { '1sg': ['êgi'], '3sg': ['êgi'], pl: ['êgin'] },
    pret: { '1sg': ['êhta'], '3sg': ['êhta'], pl: ['êhtun'] }, psubj: { '1sg': ['êhti'], '3sg': ['êhti'] },
    pp: ['êgan'], note: 'The past participle êgan survives as an adjective ‘own’.',
  },
  dugan: {
    gloss: 'be useful', pres: { '1sg': ['dôg'], '3sg': ['dôg'], pl: ['dugun'] }, subj: { '1sg': ['dugi'], '3sg': ['dugi'], pl: ['dugin'] },
  },
  kunnan: {
    gloss: 'can, know', pres: { '1sg': ['kan'], '2sg': ['kanst'], '3sg': ['kan'], pl: ['kunnun'] },
    pret: { '1sg': ['konsta'], '3sg': ['konsta'], pl: ['konstun'] }, psubj: { '1sg': ['konsti', 'kunsti'], '3sg': ['konsti', 'kunsti'] },
    pp: ['kūđ'], note: 'The past participle kūđ ‘known’ survives as an adjective.',
  },
  unnan: {
    gloss: 'grant', pret: { '3sg': ['onsta'] }, note: 'Only the preterite 3rd sg. (gi-onsta, af-onsta) is attested.',
  },
  durran: {
    gloss: 'dare', pres: { '1sg': ['dar'], '3sg': ['dar'] }, pret: { '3sg': ['dorste'], pl: ['dorstun'] }, psubj: { '3sg': ['dorsti'] },
    note: 'Attested mostly with gi- (gi-dar, gi-dorsti).',
  },
  'thurƀan': {
    gloss: 'need', pres: { '1sg': ['tharf'], '2sg': ['tharft'], '3sg': ['tharf'], pl: ['thurƀun'] },
    subj: { '1sg': ['thurƀi'], '3sg': ['thurƀi'], pl: ['thurƀin'] },
    pret: { '1sg': ['thorfte', 'dorfte'], '3sg': ['thorfte', 'dorfte'], pl: ['thorftun'] }, psubj: { '1sg': ['thorfti', 'dorfti'], '3sg': ['thorfti', 'dorfti'] },
  },
  munan: {
    gloss: 'think, remember', pres: { '1sg': ['man'], '2sg': ['manst'], '3sg': ['man'] }, subj: { '1sg': ['muni'], '3sg': ['muni'] },
    pret: { '1sg': ['munsta', 'monsta'], '3sg': ['munsta', 'monsta'], pl: ['muonstun'] },
    note: 'Mostly attested in the compound far-munan ‘despise’.',
  },
  skulan: {
    gloss: 'shall', pres: { '1sg': ['skal'], '2sg': ['skalt'], '3sg': ['skal'], pl: ['skulun'] },
    subj: { '1sg': ['skuli'], '3sg': ['skuli'], pl: ['skulin'] },
    pret: { '1sg': ['skolda'], '3sg': ['skolda'], pl: ['skoldun'] }, psubj: { '2sg': ['skoldis'], '3sg': ['skoldi'], pl: ['skoldin'] },
  },
  mugan: {
    gloss: 'can, may', pres: { '1sg': ['mag'], '2sg': ['maht'], '3sg': ['mag'], pl: ['mugun'] },
    subj: { '1sg': ['mugi'], '2sg': ['mugis'], '3sg': ['mugi'], pl: ['mugin'] },
    pret: { '1sg': ['mahta', 'mohte'], '2sg': ['mahtes'], '3sg': ['mahta', 'mohte'], pl: ['mahtun', 'mohtun'] },
    psubj: { '1sg': ['mahti', 'mohti'], '2sg': ['mahtis'], '3sg': ['mahti', 'mohti'], pl: ['mahtin'] },
  },
  'mōtan': {
    gloss: 'may, must', pres: { '1sg': ['mōt'], '2sg': ['mōst'], '3sg': ['mōt'], pl: ['mōtun'] },
    subj: { '1sg': ['mōti'], '2sg': ['mōtis'], '3sg': ['mōti'], pl: ['mōtin'] },
    pret: { '1sg': ['mōsta'], '3sg': ['mōsta'], pl: ['muostun'] }, psubj: { '1sg': ['mōsti'], '3sg': ['mōsti'], pl: ['mōstin'] },
  },
};
export const PRETPRES_LEMMAS = Object.keys(PRETPRES);
const PRETPRES_ALIASES = { thurvan: 'thurƀan', 'thurđan': 'thurƀan', 'kunnan': 'kunnan' };

/** Fill unattested cells of a preterite-present by analogy (marked with *). */
function pretPresCells(t) {
  const cells = {};
  const star = (arr) => arr.map((f) => `*${f}`);
  for (const p of PERSONS) {
    if (t.pres && t.pres[p]) cells[`pres.ind.${p}`] = t.pres[p];
    if (t.subj && t.subj[p]) cells[`pres.subj.${p}`] = t.subj[p];
    if (t.pret && t.pret[p]) cells[`pret.ind.${p}`] = t.pret[p];
    if (t.psubj && t.psubj[p]) cells[`pret.subj.${p}`] = t.psubj[p];
  }
  // 1st and 3rd sg. are always identical in these tenses
  for (const t2 of ['pres.ind', 'pres.subj', 'pret.ind', 'pret.subj']) {
    if (cells[`${t2}.1sg`] && !cells[`${t2}.3sg`]) cells[`${t2}.3sg`] = cells[`${t2}.1sg`];
    if (cells[`${t2}.3sg`] && !cells[`${t2}.1sg`]) cells[`${t2}.1sg`] = cells[`${t2}.3sg`];
  }
  const subjStem = t.subj && (t.subj['1sg'] || t.subj['3sg']);
  if (subjStem) {
    const s = subjStem[0].replace(/i$/, '');
    for (const [p, e] of [['1sg', 'i'], ['2sg', 'is'], ['3sg', 'i'], ['pl', 'in']]) {
      if (!cells[`pres.subj.${p}`]) cells[`pres.subj.${p}`] = star([s + e]);
    }
  }
  const pretSg = t.pret && (t.pret['1sg'] || t.pret['3sg']);
  if (pretSg) {
    const s = pretSg[0].replace(/[ae]$/, '');
    for (const [p, e] of [['1sg', 'a'], ['2sg', 'es'], ['3sg', 'a'], ['pl', 'un']]) {
      if (!cells[`pret.ind.${p}`]) cells[`pret.ind.${p}`] = star([s + e]);
    }
    for (const [p, e] of [['1sg', 'i'], ['2sg', 'is'], ['3sg', 'i'], ['pl', 'in']]) {
      if (!cells[`pret.subj.${p}`]) cells[`pret.subj.${p}`] = star([s + e]);
    }
  }
  if (t.part) cells['part.pres'] = t.part;
  if (t.pp) cells['part.pret'] = t.pp;
  return cells;
}

const ANOMALOUS = {
  wesan: {
    label: 'irregular verb (athematic present + strong class V preterite)',
    cells: {
      'pres.ind.1sg': ['bium', 'biun', 'bion'], 'pres.ind.2sg': ['bist', 'bis'], 'pres.ind.3sg': ['is', 'ist'],
      'pres.ind.pl': ['sind', 'sint', 'sindun', 'sundon'],
      'pres.subj.1sg': ['sī'], 'pres.subj.2sg': ['sīs'], 'pres.subj.3sg': ['sī'], 'pres.subj.pl': ['sīn'],
      'pres.imp.2sg': ['wis'], 'pres.imp.pl': ['wesad'], inf: ['wesan'], 'part.pres': ['wesandi'],
      'pret.ind.1sg': ['was'], 'pret.ind.2sg': ['wāri'], 'pret.ind.3sg': ['was'], 'pret.ind.pl': ['wārun'],
      'pret.subj.1sg': ['wāri'], 'pret.subj.2sg': ['wāris'], 'pret.subj.3sg': ['wāri'], 'pret.subj.pl': ['wārin'],
      'part.pret': ['giwesan'],
    },
    notes: ['Present from the roots *es- and *bheu- (§449); preterite of strong class V with s ~ r (§423). Negated: nis (= ni is).'],
  },
  'dōn': {
    label: 'irregular verb (athematic)',
    cells: {
      'pres.ind.1sg': ['dōm', 'duom', 'dōn', 'duon'], 'pres.ind.2sg': ['dōs', 'duos'], 'pres.ind.3sg': ['dōd', 'duod', 'dōit'],
      'pres.ind.pl': ['dōd', 'duod', 'dūad'],
      'pres.subj.1sg': ['dōe', 'dūo', 'dōa'], 'pres.subj.2sg': ['duoas'], 'pres.subj.3sg': ['dōe', 'dūo', 'dōa'], 'pres.subj.pl': ['dōen', 'duon', 'dūan', 'duoian'],
      'pres.imp.2sg': ['dō', 'duo'], 'pres.imp.pl': ['dōd', 'duod', 'dūad'], inf: ['dōn', 'duon', 'dōan', 'dūan'],
      'pret.ind.1sg': ['deda', 'dede'], 'pret.ind.2sg': ['dedos', 'dādi'], 'pret.ind.3sg': ['deda', 'dede'], 'pret.ind.pl': ['dedun', 'dādun'],
      'pret.subj.1sg': ['dedi', 'dādi'], 'pret.subj.3sg': ['dedi', 'dādi'], 'pret.subj.pl': ['dedin', 'dādin'],
      'part.pret': ['gidōn', 'gidōen', 'gidūan', 'gidān'],
    },
    notes: ['Paradigm after §450. Manuscript M prefers dōm, duom; C prefers duon. The preterite dādi, dādun follows strong class V.'],
  },
  'gān': {
    label: 'irregular verb (athematic; preterite from gangan)',
    cells: {
      'pres.ind.3sg': ['gēd'], inf: ['gān'], 'ger.dat': ['gānge'],
      'pret.ind.1sg': ['geng', 'gieng'], 'pret.ind.2sg': ['gengi'], 'pret.ind.3sg': ['geng', 'gieng'], 'pret.ind.pl': ['gengun', 'giengun'],
      'pret.subj.1sg': ['gengi'], 'pret.subj.2sg': ['gengis'], 'pret.subj.3sg': ['gengi'], 'pret.subj.pl': ['gengin'],
      'part.pret': ['gigangan'],
    },
    notes: ['Rarely attested (§451): 3rd sg. gēd (be-gēd) and the gerund te gānge. The preterite and past participle come from gangan (class VII).'],
  },
  'stān': {
    label: 'irregular verb (athematic; preterite from standan)',
    cells: {
      'pres.ind.2sg': ['stês'], 'pres.ind.3sg': ['stâd', 'stêd', 'stêt'], 'pres.ind.pl': ['stâd'], inf: ['stān'],
      'pret.ind.1sg': ['stōd'], 'pret.ind.2sg': ['stōdi'], 'pret.ind.3sg': ['stōd'], 'pret.ind.pl': ['stōdun'],
      'pret.subj.1sg': ['stōdi'], 'pret.subj.2sg': ['stōdis'], 'pret.subj.3sg': ['stōdi'], 'pret.subj.pl': ['stōdin'],
      'part.pret': ['gistandan'],
    },
    notes: ['Present forms after §451 (stêd, stêt are Franconian, mostly in manuscript C). The preterite and past participle come from standan (class VI).'],
  },
  willian: {
    label: 'irregular verb (old optative present + weak preterite)',
    cells: {
      'pres.ind.1sg': ['williu', 'wėlliu', 'willeo', 'willi'], 'pres.ind.2sg': ['wili', 'wilis', 'wilt'],
      'pres.ind.3sg': ['wili', 'wil', 'will', 'wilit'], 'pres.ind.pl': ['williad', 'wėlliad', 'willead'],
      'pres.subj.1sg': ['willie', 'wėllie'], 'pres.subj.2sg': ['willies', 'wėllies', 'willias'], 'pres.subj.3sg': ['willie', 'wėllie', 'willea'],
      'pres.subj.pl': ['willean', 'wėllean'], 'pres.imp.pl': ['willead', 'willet'], inf: ['willian', 'wėllian'],
      'part.pres': ['willeandi', 'williendi', 'willandi'],
      'pret.ind.1sg': ['welda', 'welde', 'walda', 'wolda'], 'pret.ind.2sg': ['weldes', 'weldas'], 'pret.ind.3sg': ['welda', 'welde', 'walda', 'wolda'],
      'pret.ind.pl': ['weldun', 'woldun'], 'pret.subj.1sg': ['weldi', 'woldi'], 'pret.subj.3sg': ['weldi', 'woldi'], 'pret.subj.pl': ['weldin'],
    },
    notes: ['Paradigm after §452 (manuscript C has wėllian).'],
  },
};
export const ANOMALOUS_LEMMAS = Object.keys(ANOMALOUS);

function fixedVerb(lemma, table, label, notes, prefix) {
  const cells = {};
  for (const [k, v] of Object.entries(table)) {
    cells[k] = v.map((f) => {
      const star = f.startsWith('*');
      let core = star ? f.slice(1) : f;
      if (prefix && k === 'part.pret' && core.startsWith('gi')) core = core.slice(2);
      return (star ? '*' : '') + prefix + core;
    });
  }
  const first = (k) => (cells[k] ? cells[k][0] : '—');
  return {
    cells,
    notes,
    label,
    principalParts: [lemma, first('pres.ind.1sg') !== '—' ? first('pres.ind.1sg') : first('pres.ind.3sg'),
      first('pret.ind.1sg') !== '—' ? first('pret.ind.1sg') : first('pret.ind.3sg'), first('pret.ind.pl'), first('part.pret')],
  };
}

/** Find which preterite-present or athematic verb a lemma belongs to. */
export function irregularBase(lemma, list) {
  const norm = (w) => PRETPRES_ALIASES[w] || w;
  if (list.includes(norm(lemma))) return ['', norm(lemma)];
  for (const p of [...PREFIXES, 'ne']) {
    if (lemma.startsWith(p)) {
      const rest = norm(lemma.slice(p.length));
      if (list.includes(rest)) return [p, rest];
    }
  }
  return [null, null];
}

// Spelling adjustments so fixed tables follow the lemma's orthography
function adaptSpelling(result, lemma) {
  const useTh = !lemma.includes('đ');
  const useV = !lemma.includes('ƀ');   // the dictionary (Tiefenbach) writes v for ƀ
  const fix = (f) => {
    let s = f;
    if (useTh) s = s.replace(/đ/g, 'th');
    if (useV) s = s.replace(/ƀ/g, 'v');
    return s;
  };
  for (const k of Object.keys(result.cells)) result.cells[k] = uniq(result.cells[k].map(fix));
  result.principalParts = result.principalParts.map(fix);
  return result;
}

// ─────────────────────────────────────────────────────────────────
// Public interface
// ─────────────────────────────────────────────────────────────────

export const STRONG_CLASSES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export function conjugate(spec) {
  const lemma = String(spec.lemma || '').toLowerCase().trim().normalize('NFC');
  if (!lemma && spec.type !== 'anomalous' && spec.type !== 'pretpres') throw new Error('Please type a verb.');
  const s = { ...spec, lemma };
  let result;
  if (spec.type === 'strong') result = strongVerb(s);
  else if (spec.type === 'weak') result = weakVerb(s);
  else if (spec.type === 'pretpres') {
    const [prefix, base] = irregularBase(lemma, PRETPRES_LEMMAS);
    if (!base) throw new Error(`Unknown preterite-present verb. Choose one of: ${PRETPRES_LEMMAS.join(', ')}.`);
    const t = PRETPRES[base];
    const notes = ['Preterite-present verb: old strong preterite forms with present meaning, plus a new weak preterite (§§443–448).'];
    if (t.note) notes.push(t.note);
    const cells = pretPresCells(t);
    cells.inf = [base];
    result = fixedVerb(lemma, cells, `preterite-present verb (${t.gloss})`, notes, prefix);
    result.cells.inf = [lemma];
    if (Object.values(result.cells).some((v) => v.some((f) => f.startsWith('*')))) {
      result.notes.push('Forms marked * are not attested and are filled in by analogy.');
    }
  } else if (spec.type === 'anomalous') {
    const [prefix, base] = irregularBase(lemma, ANOMALOUS_LEMMAS);
    if (!base) throw new Error(`Unknown irregular verb. Choose one of: ${ANOMALOUS_LEMMAS.join(', ')}.`);
    const t = ANOMALOUS[base];
    result = fixedVerb(lemma, t.cells, t.label, [...t.notes], prefix);
    result.cells.inf = prefix ? [lemma] : t.cells.inf;
  } else {
    throw new Error(`Unknown verb type '${spec.type}'.`);
  }
  if (s.type !== 'strong' && s.type !== 'weak') adaptSpelling(result, lemma);
  if (s.type === 'weak' && Number(s.cls) === 3) adaptSpelling(result, lemma);
  if (!lemma.includes('ė')) {
    // the dictionary (Tiefenbach) spells the umlaut-e as plain e
    for (const k of Object.keys(result.cells)) result.cells[k] = uniq(result.cells[k].map(foldE));
    result.principalParts = result.principalParts.map(foldE);
  }
  return result;
}

/** All forms of a conjugation as { form: [cellKey, …] } (for parsers). */
export function invertConjugation(result) {
  const inv = {};
  for (const [k, forms] of Object.entries(result.cells)) {
    for (const f of forms) (inv[f.replace(/^\*/, '')] = inv[f.replace(/^\*/, '')] || []).push(k);
  }
  return inv;
}
