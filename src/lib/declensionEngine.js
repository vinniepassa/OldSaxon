/*
 * Old Saxon Morphological Declension Engine — JavaScript port
 * ============================================================
 *
 * Line-by-line port of declension_engine.py (incl. the cardinal numerals
 * ên / twêne / thrīa).  Same entry format, same tags, same output:
 *
 *   decline([lemma, num, decl, gender?, cat?]) -> { tag: [form, ...] }
 *
 *   tag = <Case><Gender><Number>, e.g. 'Nms', 'A-d', 'Gfp'
 *
 * One adaptation compared with the Python version: u-stem FEMININE nouns
 * (hand, lust, -hêd nouns …) are routed to the long-u feminine paradigm
 * (_declineULongF), which existed in the Python engine but was not wired
 * into the dispatcher.
 */

// ═══════════════════════════════════════════════════════════════════
// §0  PHONOLOGICAL HELPERS
// ═══════════════════════════════════════════════════════════════════

const VOWELS_SHORT = new Set('aeiou');
const VOWELS_LONG = new Set('āâēêīîōôūû');
const VOWELS_ALL = new Set([...VOWELS_SHORT, ...VOWELS_LONG]);
const LONG_VOWELS = new Set('âāêēîīôōûū');
const DOUBLED_VOWELS = ['aa', 'ee', 'ii', 'oo', 'uu', 'ūū', 'ûû', 'ėė'];

const isVowel = (ch) => VOWELS_ALL.has(ch);
const isLongVowel = (ch) => VOWELS_LONG.has(ch);
const isAlpha = (ch) => /^\p{L}$/u.test(ch);
const isConsonant = (ch) => isAlpha(ch) && !VOWELS_ALL.has(ch);
const chars = (w) => Array.from(w);
const isPolysyllabic = (w) => chars(w).filter(isVowel).length >= 2;

function rootVowelIsLong(w) {
  for (const c of chars(w)) {
    if (isVowel(c)) return isLongVowel(c);
  }
  return false;
}

function stemSyllableIsHeavy(word) {
  const w = chars(word);
  let i = 0;
  while (i < w.length && !isVowel(w[i])) i++;
  if (i === w.length) return false;
  const nucleus = w[i];
  i++;
  while (i < w.length && isVowel(w[i])) i++;
  if (isLongVowel(nucleus)) return true;
  let coda = 0;
  let j = i;
  while (j < w.length && isConsonant(w[j])) { coda++; j++; }
  return coda >= 2;
}

function wantsUPlural(nom) {
  if (isPolysyllabic(nom)) return rootVowelIsLong(nom);
  return !stemSyllableIsHeavy(nom);
}

const isHeavyStem = (nom) => stemSyllableIsHeavy(nom) || rootVowelIsLong(nom);

// string helpers mirroring Python slicing on (BMP) strings
const last = (s) => s.slice(-1);
const dropLast = (s, n = 1) => s.slice(0, s.length - n);

// ═══════════════════════════════════════════════════════════════════
// §1  FORM-BUILDING PRIMITIVES
// ═══════════════════════════════════════════════════════════════════

const suppress = (s) => DOUBLED_VOWELS.some((dv) => s.includes(dv));

function voiceFinalF(stem, suffix) {
  if (stem.endsWith('f') && suffix && isVowel(suffix[0])) {
    return dropLast(stem) + 'ƀ';
  }
  return stem;
}

const vf = (stem, suffix) => voiceFinalF(stem, suffix) + suffix;

function build(nom, raw, resolver, ...args) {
  const parts = [];
  const seen = new Set();
  for (const [sk, ending] of raw) {
    let base = resolver(nom, sk, ...args);
    base = voiceFinalF(base, ending);
    const inner = base + ending;
    if (suppress(inner) || seen.has(inner)) continue;
    seen.add(inner);
    parts.push(inner);
  }
  return parts;
}

// ═══════════════════════════════════════════════════════════════════
// §2  TAG HELPERS
// ═══════════════════════════════════════════════════════════════════

const CASE_CODES = { Nom: 'N', Acc: 'A', Gen: 'G', Dat: 'D', Instr: 'I', Voc: 'V' };
const NUM_CODES = { S: 's', P: 'p', D: 'd' };
const GENDER_CODES = { M: 'm', N: 'n', F: 'f', '-': '-' };

const tag = (c, g, n) => CASE_CODES[c] + GENDER_CODES[g] + NUM_CODES[n];

function add(out, t, forms, numFilter) {
  const nb = t[2];
  if (numFilter.includes(nb) && forms && forms.length) {
    if (!out[t]) out[t] = [];
    const lst = out[t];
    for (const f of forms) if (!lst.includes(f)) lst.push(f);
  }
}

// ═══════════════════════════════════════════════════════════════════
// §3  A-STEM  (M and N)
// ═══════════════════════════════════════════════════════════════════

function aResolveStem(nom, st) {
  if (st === 'final-CC-stem') return nom.slice(0, -2) + last(nom);
  if (st === 'final-fC-stem') return nom.slice(0, -3) + 'f' + last(nom);
  return nom; // stem, stem-u-plural, final-f-stem(*), final-v-stem, final-CVC-stem, final-vVC-stem
}

function aBuild(nom, raw) {
  return build(nom, raw, aResolveStem);
}

function aPickColumn(nom, gender) {
  const n = nom.length;
  if (gender === 'M') {
    if (nom.endsWith('f')) return 'final-f-stem';
    if (n >= 3 && isConsonant(nom[n - 1]) && isVowel(nom[n - 2]) && nom[n - 3] === 'v') return 'final-vVC-stem';
    if (n > 3 && 'lnr'.includes(nom[n - 1]) && nom[n - 2] === 'a' && isConsonant(nom[n - 3])) return 'final-CVC-stem';
    return 'stem';
  }
  if (n > 3 && 'lnr'.includes(nom[n - 1]) && nom[n - 2] === 'a' && isConsonant(nom[n - 3])) return 'final-CVC-stem';
  if (nom.endsWith('f')) return wantsUPlural(nom) ? 'final-f-stem-u-pl' : 'final-f-stem';
  return wantsUPlural(nom) ? 'stem-u-plural' : 'stem';
}

function mkATables() {
  const col = (sgSk, plSkNom, plSkObl) => ({
    S: {
      Nom: [[sgSk, '']],
      Acc: [[sgSk, '']],
      Gen: [[plSkObl, 'es'], [plSkObl, 'as']],
      Dat: [[plSkObl, 'e'], [plSkObl, 'a']],
      Instr: [[plSkObl, 'u'], [plSkObl, 'o']],
    },
    P: {
      Nom: [[plSkObl, 'os'], [plSkObl, 'as'], [plSkObl, 'a'], [plSkObl, 'e']],
      Acc: [[plSkObl, 'os'], [plSkObl, 'as'], [plSkObl, 'a'], [plSkObl, 'e']],
      Gen: [[plSkObl, 'o']],
      Dat: [[plSkObl, 'um'], [plSkObl, 'un'], [plSkObl, 'on']],
    },
  });
  const masc = {
    stem: col('stem', 'stem', 'stem'),
    'final-f-stem': col('final-f-stem', 'final-v-stem', 'final-v-stem'),
    'final-CVC-stem': col('final-CVC-stem', 'final-CC-stem', 'final-CC-stem'),
    'final-vVC-stem': col('final-vVC-stem', 'final-fC-stem', 'final-fC-stem'),
  };
  const neutCol = (sgSk, plNomRaw, plOblSk) => ({
    S: {
      Nom: [[sgSk, '']],
      Acc: [[sgSk, '']],
      Gen: [[plOblSk, 'es'], [plOblSk, 'as']],
      Dat: [[plOblSk, 'e'], [plOblSk, 'a']],
      Instr: [[plOblSk, 'u'], [plOblSk, 'o']],
    },
    P: {
      Nom: plNomRaw,
      Acc: plNomRaw,
      Gen: [[plOblSk, 'o']],
      Dat: [[plOblSk, 'um'], [plOblSk, 'un'], [plOblSk, 'on']],
    },
  });
  const neut = {
    stem: neutCol('stem', [['stem', '']], 'stem'),
    'stem-u-plural': neutCol('stem', [['stem', 'u']], 'stem'),
    'final-f-stem': neutCol('final-f-stem', [['final-f-stem', '']], 'final-v-stem'),
    'final-f-stem-u-pl': neutCol('final-f-stem', [['final-v-stem', 'u']], 'final-v-stem'),
    'final-CVC-stem': neutCol('final-CVC-stem', [['final-CVC-stem', '']], 'final-CC-stem'),
  };
  return [masc, neut];
}

const [A_MASC, A_NEUT] = mkATables();

function declineA(nom, gender, num) {
  const out = {};
  const col = aPickColumn(nom, gender);
  const table = gender === 'M' ? A_MASC : A_NEUT;
  const data = table[col];
  for (const number of ['S', 'P']) {
    if (!data[number]) continue;
    for (const c of ['Nom', 'Acc', 'Gen', 'Dat', 'Instr']) {
      const raw = data[number][c];
      if (!raw) continue;
      add(out, tag(c, gender, number), aBuild(nom, raw), num);
    }
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §4  GENERIC RESOLVER
// ═══════════════════════════════════════════════════════════════════

function genericResolver(nom, sk) {
  if (sk === 'stem') return nom;
  if (LONG_VOWELS.has(last(nom))) return nom;
  const map = { 'final-e': 'e', 'final-u': 'u', 'final-o': 'o', 'final-a': 'a', 'final-i': 'i' };
  if (sk in map) return dropLast(nom) + map[sk];
  throw new Error(`Unknown stem key: ${sk}`);
}

const gb = (nom, raw) => build(nom, raw, genericResolver);

// ═══════════════════════════════════════════════════════════════════
// §5  Ō-STEM / WŌ-STEM  (F)
// ═══════════════════════════════════════════════════════════════════

function declineO(nom, num) {
  const out = {};
  const g = 'F';
  const inaIne = nom.endsWith('ina') || nom.endsWith('ine');
  const SG_NA = [['stem', ''], ['final-e', '']];
  const SG_G = [['stem', ''], ['final-e', ''], ['final-u', ''], ['final-o', '']];
  const SG_D = [['final-u', ''], ['final-o', ''], ['stem', '']];
  const PL_NA = [['stem', ''], ['final-e', '']];
  const PL_G = inaIne ? [['final-o', ''], ['stem', '']] : [['final-o', 'no'], ['final-o', ''], ['stem', '']];
  const PL_D = [['final-o', 'n'], ['final-u', 'm'], ['final-u', 'n']];
  add(out, tag('Nom', g, 'S'), gb(nom, SG_NA), num);
  add(out, tag('Acc', g, 'S'), gb(nom, SG_NA), num);
  add(out, tag('Gen', g, 'S'), gb(nom, SG_G), num);
  add(out, tag('Dat', g, 'S'), gb(nom, SG_D), num);
  add(out, tag('Nom', g, 'P'), gb(nom, PL_NA), num);
  add(out, tag('Acc', g, 'P'), gb(nom, PL_NA), num);
  add(out, tag('Gen', g, 'P'), gb(nom, PL_G), num);
  add(out, tag('Dat', g, 'P'), gb(nom, PL_D), num);
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §6  JŌ-STEM  (F)
// ═══════════════════════════════════════════════════════════════════

function declineJo(nom, num) {
  const out = {};
  const g = 'F';
  const iStem = nom.endsWith('i') && !nom.endsWith('ina');
  const inaIne = nom.endsWith('ina') || nom.endsWith('ine');
  const SG_NA = [['stem', ''], ['final-e', '']];
  const SG_G = [['stem', ''], ['final-e', ''], ['final-u', ''], ['final-o', '']];
  const SG_D = [['final-u', ''], ['final-o', ''], ['stem', '']];
  const PL_NA = [['stem', ''], ['final-e', '']];
  let PL_G;
  let PL_D;
  if (iStem) {
    PL_G = [['stem', 'ono'], ['stem', 'o'], ['stem', 'a']];
    PL_D = [['stem', 'on'], ['stem', 'um'], ['stem', 'un']];
  } else if (inaIne) {
    PL_G = [['final-o', ''], ['stem', '']];
    PL_D = [['final-o', 'n'], ['final-u', 'm'], ['final-u', 'n']];
  } else {
    PL_G = [['final-o', 'no'], ['final-o', ''], ['stem', '']];
    PL_D = [['final-o', 'n'], ['final-u', 'm'], ['final-u', 'n']];
  }
  add(out, tag('Nom', g, 'S'), gb(nom, SG_NA), num);
  add(out, tag('Acc', g, 'S'), gb(nom, SG_NA), num);
  add(out, tag('Gen', g, 'S'), gb(nom, SG_G), num);
  add(out, tag('Dat', g, 'S'), gb(nom, SG_D), num);
  add(out, tag('Nom', g, 'P'), gb(nom, PL_NA), num);
  add(out, tag('Acc', g, 'P'), gb(nom, PL_NA), num);
  add(out, tag('Gen', g, 'P'), gb(nom, PL_G), num);
  add(out, tag('Dat', g, 'P'), gb(nom, PL_D), num);
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §7  SHORT I-STEM  (M, N, F)
// ═══════════════════════════════════════════════════════════════════

function declineIShort(nom, g, num) {
  const out = {};
  if (g === 'M' || g === 'N') {
    add(out, tag('Nom', g, 'S'), gb(nom, [['stem', '']]), num);
    add(out, tag('Acc', g, 'S'), gb(nom, [['stem', '']]), num);
    add(out, tag('Gen', g, 'S'), gb(nom, [['stem', 'es'], ['stem', 'as'], ['final-e', 'as']]), num);
    add(out, tag('Dat', g, 'S'), gb(nom, [['stem', ''], ['stem', 'e'], ['stem', 'a'], ['final-e', 'a'], ['final-e', '']]), num);
    add(out, tag('Instr', g, 'S'), gb(nom, [['stem', ''], ['stem', 'u']]), num);
    add(out, tag('Nom', g, 'P'), gb(nom, [['stem', ''], ['stem', 'os']]), num);
    add(out, tag('Acc', g, 'P'), gb(nom, [['stem', ''], ['stem', 'os']]), num);
    add(out, tag('Gen', g, 'P'), gb(nom, [['stem', 'o'], ['final-e', 'o']]), num);
    add(out, tag('Dat', g, 'P'), gb(nom, [['stem', 'um'], ['stem', 'on'], ['final-e', 'on']]), num);
  } else {
    add(out, tag('Nom', g, 'S'), gb(nom, [['stem', '']]), num);
    add(out, tag('Acc', g, 'S'), gb(nom, [['stem', '']]), num);
    add(out, tag('Gen', g, 'S'), gb(nom, [['stem', '']]), num);
    add(out, tag('Dat', g, 'S'), gb(nom, [['stem', '']]), num);
    add(out, tag('Nom', g, 'P'), gb(nom, [['stem', '']]), num);
    add(out, tag('Acc', g, 'P'), gb(nom, [['stem', '']]), num);
    add(out, tag('Dat', g, 'P'), gb(nom, [['stem', 'on']]), num);
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §8  LONG I-STEM  (M, F)
// ═══════════════════════════════════════════════════════════════════

const eUmlaut = (nom, blocked = false) => (blocked ? nom : nom.replace('a', 'ė'));

function iLongResolver(nom, sk) {
  if (sk === 'stem') return nom;
  if (sk === 'e-uml') return eUmlaut(nom);
  throw new Error(sk);
}

const ilb = (nom, raw) => build(nom, raw, iLongResolver);

function declineILong(nom, g, num) {
  const out = {};
  if (g === 'M') {
    add(out, tag('Nom', g, 'S'), ilb(nom, [['stem', '']]), num);
    add(out, tag('Acc', g, 'S'), ilb(nom, [['stem', '']]), num);
    add(out, tag('Gen', g, 'S'), ilb(nom, [['stem', 'es'], ['stem', 'as']]), num);
    add(out, tag('Dat', g, 'S'), ilb(nom, [['stem', 'e'], ['stem', 'a']]), num);
    add(out, tag('Nom', g, 'P'), ilb(nom, [['e-uml', 'i'], ['e-uml', 'e']]), num);
    add(out, tag('Acc', g, 'P'), ilb(nom, [['e-uml', 'i'], ['e-uml', 'e']]), num);
    add(out, tag('Gen', g, 'P'), ilb(nom, [['e-uml', 'io'], ['e-uml', 'eo']]), num);
    add(out, tag('Dat', g, 'P'), ilb(nom, [['e-uml', 'ium'], ['e-uml', 'iun'], ['e-uml', 'ion'],
      ['e-uml', 'eon'], ['e-uml', 'on'], ['e-uml', 'un']]), num);
  } else {
    add(out, tag('Nom', g, 'S'), ilb(nom, [['stem', '']]), num);
    add(out, tag('Acc', g, 'S'), ilb(nom, [['stem', '']]), num);
    add(out, tag('Gen', g, 'S'), ilb(nom, [['stem', 'i'], ['stem', 'e'], ['stem', 'es']]), num);
    add(out, tag('Dat', g, 'S'), ilb(nom, [['stem', 'i'], ['stem', 'e'], ['stem', 'iu'], ['stem', '']]), num);
    add(out, tag('Nom', g, 'P'), ilb(nom, [['stem', 'i'], ['stem', 'e']]), num);
    add(out, tag('Acc', g, 'P'), ilb(nom, [['stem', 'i'], ['stem', 'e']]), num);
    add(out, tag('Gen', g, 'P'), ilb(nom, [['stem', 'io'], ['stem', 'eo']]), num);
    add(out, tag('Dat', g, 'P'), ilb(nom, [['stem', 'ium'], ['stem', 'iun'], ['stem', 'ion'],
      ['stem', 'eon'], ['stem', 'on'], ['stem', 'un']]), num);
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §9  U-STEM  (M, N)
// ═══════════════════════════════════════════════════════════════════

function declineU(nom, g, num) {
  const out = {};
  const heavy = isHeavyStem(nom);
  if (g === 'M') {
    if (heavy) {
      add(out, tag('Nom', g, 'S'), [nom], num);
      add(out, tag('Acc', g, 'S'), [nom], num);
      add(out, tag('Gen', g, 'S'), [nom + 'es'], num);
      add(out, tag('Dat', g, 'S'), [nom + 'e'], num);
      add(out, tag('Nom', g, 'P'), [nom], num);
      add(out, tag('Acc', g, 'P'), [nom], num);
      add(out, tag('Gen', g, 'P'), [nom + 'o'], num);
      add(out, tag('Dat', g, 'P'), [nom + 'un', nom + 'on'], num);
    } else {
      add(out, tag('Nom', g, 'S'), gb(nom, [['stem', ''], ['final-o', '']]), num);
      add(out, tag('Acc', g, 'S'), gb(nom, [['stem', ''], ['final-o', '']]), num);
      add(out, tag('Gen', g, 'S'), gb(nom, [['final-i', 'es'], ['final-e', 'as']]), num);
      add(out, tag('Dat', g, 'S'), gb(nom, [['final-o', ''], ['stem', ''], ['final-i', 'e'],
        ['final-i', ''], ['final-e', '']]), num);
      add(out, tag('Nom', g, 'P'), gb(nom, [['final-i', '']]), num);
      add(out, tag('Acc', g, 'P'), gb(nom, [['final-i', '']]), num);
      add(out, tag('Gen', g, 'P'), gb(nom, [['final-i', 'o']]), num);
      add(out, tag('Dat', g, 'P'), gb(nom, [['stem', 'un'], ['final-i', 'un'], ['final-o', 'n'],
        ['final-i', 'on']]), num);
    }
  } else {
    add(out, tag('Nom', g, 'S'), gb(nom, [['stem', ''], ['final-o', '']]), num);
    add(out, tag('Acc', g, 'S'), gb(nom, [['stem', ''], ['final-o', '']]), num);
    add(out, tag('Gen', g, 'S'), gb(nom, [['final-e', 's'], ['final-a', 's']]), num);
    add(out, tag('Dat', g, 'S'), gb(nom, [['final-o', ''], ['final-e', '']]), num);
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §10  LONG U-STEM FEMININE
// ═══════════════════════════════════════════════════════════════════

function uLongResolver(nom, sk, blocked) {
  if (sk === 'stem') return nom;
  if (sk === 'e-uml') return eUmlaut(nom, blocked);
  throw new Error(sk);
}

const ulb = (nom, raw, blocked) => build(nom, raw, uLongResolver, blocked);

function declineULongF(nom, num) {
  const out = {};
  const g = 'F';
  const blocked = nom.endsWith('hêd');
  add(out, tag('Nom', g, 'S'), ulb(nom, [['stem', '']], blocked), num);
  add(out, tag('Acc', g, 'S'), ulb(nom, [['stem', '']], blocked), num);
  add(out, tag('Dat', g, 'S'), ulb(nom, [['e-uml', 'i'], ['stem', '']], blocked), num);
  add(out, tag('Nom', g, 'P'), ulb(nom, [['e-uml', 'i'], ['stem', 'i']], blocked), num);
  add(out, tag('Acc', g, 'P'), ulb(nom, [['e-uml', 'i'], ['stem', 'i']], blocked), num);
  add(out, tag('Gen', g, 'P'), ulb(nom, [['stem', 'o']], blocked), num);
  add(out, tag('Dat', g, 'P'), ulb(nom, [['stem', 'um'], ['stem', 'un'], ['stem', 'on']], blocked), num);
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §11  N-STEM  (M, N, F)
// ═══════════════════════════════════════════════════════════════════

function declineN(nom, g, num) {
  const out = {};
  if (g === 'M') {
    add(out, tag('Nom', g, 'S'), gb(nom, [['stem', ''], ['final-a', '']]), num);
    add(out, tag('Acc', g, 'S'), gb(nom, [['stem', 'n'], ['final-a', 'n']]), num);
    add(out, tag('Gen', g, 'S'), gb(nom, [['final-e', 'n'], ['final-a', 'n'], ['stem', 'n']]), num);
    add(out, tag('Dat', g, 'S'), gb(nom, [['final-e', 'n'], ['final-a', 'n'], ['stem', 'n']]), num);
    add(out, tag('Nom', g, 'P'), gb(nom, [['stem', 'n'], ['final-u', 'n'], ['final-a', 'n']]), num);
    add(out, tag('Acc', g, 'P'), gb(nom, [['stem', 'n'], ['final-u', 'n'], ['final-a', 'n']]), num);
    add(out, tag('Gen', g, 'P'), gb(nom, [['stem', 'no'], ['final-u', 'no'], ['stem', '']]), num);
    add(out, tag('Dat', g, 'P'), gb(nom, [['stem', 'n'], ['final-u', 'n']]), num);
  } else if (g === 'N') {
    add(out, tag('Nom', g, 'S'), gb(nom, [['stem', ''], ['final-e', '']]), num);
    add(out, tag('Acc', g, 'S'), gb(nom, [['stem', ''], ['final-e', '']]), num);
    add(out, tag('Gen', g, 'S'), gb(nom, [['final-e', 'n'], ['stem', 'n'], ['final-o', 'n']]), num);
    add(out, tag('Dat', g, 'S'), gb(nom, [['final-e', 'n'], ['stem', 'n'], ['final-o', 'n']]), num);
    add(out, tag('Nom', g, 'P'), gb(nom, [['final-u', 'n'], ['final-o', 'n']]), num);
    add(out, tag('Acc', g, 'P'), gb(nom, [['final-u', 'n'], ['final-o', 'n']]), num);
    add(out, tag('Gen', g, 'P'), gb(nom, [['final-o', 'no'], ['final-u', 'no']]), num);
    add(out, tag('Dat', g, 'P'), gb(nom, [['final-u', 'm'], ['final-u', 'n'], ['final-o', 'n']]), num);
  } else {
    add(out, tag('Nom', g, 'S'), gb(nom, [['stem', ''], ['final-e', '']]), num);
    add(out, tag('Acc', g, 'S'), gb(nom, [['final-u', 'n'], ['final-o', 'n']]), num);
    add(out, tag('Gen', g, 'S'), gb(nom, [['final-u', 'n'], ['final-o', 'n'], ['stem', 'n']]), num);
    add(out, tag('Dat', g, 'S'), gb(nom, [['final-u', 'n'], ['final-o', 'n'], ['stem', 'n']]), num);
    add(out, tag('Nom', g, 'P'), gb(nom, [['final-u', 'n'], ['final-o', 'n'], ['stem', 'n']]), num);
    add(out, tag('Acc', g, 'P'), gb(nom, [['final-u', 'n'], ['final-o', 'n'], ['stem', 'n']]), num);
    add(out, tag('Gen', g, 'P'), gb(nom, [['final-o', 'no'], ['final-u', 'no'], ['stem', 'no']]), num);
    add(out, tag('Dat', g, 'P'), gb(nom, [['final-o', 'n'], ['final-u', 'n']]), num);
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §12  ND-STEM  (M)
// ═══════════════════════════════════════════════════════════════════

function declineNd(nom, num) {
  const out = {};
  const g = 'M';
  if (!(nom.endsWith('und') || nom.endsWith('and'))) {
    throw new Error(`nd-stem: nominative must end in '-und' or '-and', got '${nom}'`);
  }
  const m1 = nom.endsWith('und');
  add(out, tag('Nom', g, 'S'), [nom], num);
  add(out, tag('Acc', g, 'S'), [nom], num);
  add(out, tag('Gen', g, 'S'), [vf(nom, 'es'), ...(m1 ? [vf(nom, 'as')] : [])], num);
  add(out, tag('Dat', g, 'S'), [vf(nom, 'e'), ...(m1 ? [vf(nom, 'a')] : [])], num);
  add(out, tag('Nom', g, 'P'), [nom], num);
  add(out, tag('Acc', g, 'P'), [nom], num);
  add(out, tag('Gen', g, 'P'), [m1 ? vf(nom, 'o') : vf(nom, 'ero')], num);
  add(out, tag('Dat', g, 'P'), [vf(nom, 'un'), vf(nom, 'on')], num);
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §13  ATHEMATIC  (M, F)
// ═══════════════════════════════════════════════════════════════════

function declineAthem(nom, g, num) {
  const out = {};
  if (g === 'M') {
    add(out, tag('Nom', g, 'S'), [nom], num);
    add(out, tag('Acc', g, 'S'), [nom], num);
    add(out, tag('Gen', g, 'S'), [vf(nom, 'es'), vf(nom, 'as')], num);
    add(out, tag('Dat', g, 'S'), [nom, vf(nom, 'e'), vf(nom, 'a')], num);
    add(out, tag('Nom', g, 'P'), [nom], num);
    add(out, tag('Acc', g, 'P'), [nom], num);
    add(out, tag('Gen', g, 'P'), [vf(nom, 'o'), vf(nom, 'a')], num);
    add(out, tag('Dat', g, 'P'), [vf(nom, 'um'), vf(nom, 'om'), vf(nom, 'un'), vf(nom, 'on')], num);
  } else {
    add(out, tag('Nom', g, 'S'), [nom], num);
    add(out, tag('Acc', g, 'S'), [nom], num);
    add(out, tag('Gen', g, 'S'), [vf(nom, 'es')], num);
    add(out, tag('Dat', g, 'S'), [nom], num);
    add(out, tag('Nom', g, 'P'), [nom], num);
    add(out, tag('Acc', g, 'P'), [nom], num);
    add(out, tag('Gen', g, 'P'), [vf(nom, 'o')], num);
    add(out, tag('Dat', g, 'P'), [vf(nom, 'un'), vf(nom, 'on')], num);
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §14  ER-STEM  (M or F)
// ═══════════════════════════════════════════════════════════════════

function declineEr(nom, g, num) {
  const out = {};
  for (const [c, n] of [['Nom', 'S'], ['Acc', 'S'], ['Gen', 'S'], ['Dat', 'S'], ['Nom', 'P'], ['Acc', 'P']]) {
    add(out, tag(c, g, n), [nom], num);
  }
  add(out, tag('Dat', g, 'P'), [vf(nom, 'un'), vf(nom, 'on')], num);
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §15  JA-STEM  (M, N)
// ═══════════════════════════════════════════════════════════════════

function collapseTriple(s) {
  const r = [];
  for (const ch of chars(s)) {
    if (r.length >= 2 && r[r.length - 1] === ch && r[r.length - 2] === ch) continue;
    r.push(ch);
  }
  return r.join('');
}

const gemI = (nom) => collapseTriple(nom + last(nom) + 'i');
const gemE = (nom) => collapseTriple(nom + last(nom) + 'e');

function jaSubtype(nom) {
  if (nom.endsWith('i')) return 'i';
  if (nom.endsWith('e')) return 'e';
  return 'C';
}

function jaBuild(nom, raw) {
  const parts = [];
  const seen = new Set();
  for (const [sk, ending] of raw) {
    let base = sk === 'stem' ? nom : sk === 'gem-i' ? gemI(nom) : gemE(nom);
    base = voiceFinalF(base, ending);
    const inner = base + ending;
    if (inner.includes('ee') || seen.has(inner)) continue;
    seen.add(inner);
    parts.push(inner);
  }
  return parts;
}

function declineJa(nom, g, num) {
  const out = {};
  const st = jaSubtype(nom);
  const vowelType = st === 'i' || st === 'e';
  let sgNa;
  let sgG;
  let sgD;
  let sgI;
  if (vowelType) {
    sgNa = [['stem', '']]; sgG = [['stem', 'es'], ['stem', 'as']];
    sgD = [['stem', 'e'], ['stem', 'a']]; sgI = [['stem', 'u']];
  } else {
    sgNa = [['stem', '']]; sgG = [['gem-i', 'es'], ['gem-i', 'as'], ['gem-e', 'as']];
    sgD = [['gem-i', 'e'], ['gem-i', 'a'], ['gem-e', 'a']]; sgI = [['gem-i', 'u']];
  }
  add(out, tag('Nom', g, 'S'), jaBuild(nom, sgNa), num);
  add(out, tag('Acc', g, 'S'), jaBuild(nom, sgNa), num);
  add(out, tag('Gen', g, 'S'), jaBuild(nom, sgG), num);
  add(out, tag('Dat', g, 'S'), jaBuild(nom, sgD), num);
  add(out, tag('Instr', g, 'S'), jaBuild(nom, sgI), num);

  let plNa;
  let plG;
  let plD;
  if (g === 'M') {
    if (vowelType) {
      plNa = [['stem', 'os']]; plG = [['stem', 'o']]; plD = [['stem', 'um'], ['stem', 'on']];
    } else {
      plNa = [['gem-i', 'os'], ['gem-e', 'os']];
      plG = [['gem-i', 'o'], ['gem-e', 'o']];
      plD = [['gem-i', 'um'], ['gem-i', 'on'], ['gem-e', 'on']];
    }
  } else if (vowelType) {
    plNa = [['stem', '']]; plG = [['stem', 'o']]; plD = [['stem', 'um'], ['stem', 'on']];
  } else {
    plNa = [['stem', '']];
    plG = [['gem-i', 'o'], ['gem-e', 'o']];
    plD = [['gem-i', 'um'], ['gem-i', 'on'], ['gem-e', 'on']];
  }
  add(out, tag('Nom', g, 'P'), jaBuild(nom, plNa), num);
  add(out, tag('Acc', g, 'P'), jaBuild(nom, plNa), num);
  add(out, tag('Gen', g, 'P'), jaBuild(nom, plG), num);
  add(out, tag('Dat', g, 'P'), jaBuild(nom, plD), num);
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §16  WA-STEM  (M, N)
// ═══════════════════════════════════════════════════════════════════

const LONG_U_CHARS = new Set('ūû');

function waSubtype(nom) {
  const ch = last(nom);
  if (ch === 'u' || LONG_U_CHARS.has(ch)) return 'u';
  if (ch === 'o') return 'o';
  throw new Error(`wa-stem nom must end in -u/ū/û/o; got '${nom}'`);
}

function waResolve(nom, sk) {
  const longU = LONG_U_CHARS.has(last(nom));
  if (sk === 'stem') return nom;
  if (sk === 'final-w') return longU ? nom + 'w' : dropLast(nom) + 'w';
  if (sk === 'final-uw') return longU ? nom + 'w' : dropLast(nom) + 'uw';
  if (sk === 'final-ow') return dropLast(nom) + 'ow';
  if (sk === 'final-o') return dropLast(nom) + 'o';
  throw new Error(sk);
}

function wab(nom, raw) {
  const parts = [];
  const seen = new Set();
  for (const [sk, ending] of raw) {
    let base = waResolve(nom, sk);
    base = voiceFinalF(base, ending);
    const inner = base + ending;
    if (inner.includes('ee') || inner.includes('oo') || seen.has(inner)) continue;
    seen.add(inner);
    parts.push(inner);
  }
  return parts;
}

function declineWa(nom, g, num) {
  const out = {};
  const st = waSubtype(nom);
  const longU = LONG_U_CHARS.has(last(nom));
  const ob = st === 'u' ? 'final-uw' : 'final-ow';
  const mw = 'final-w';
  add(out, tag('Nom', g, 'S'), wab(nom, [['stem', '']]), num);
  add(out, tag('Acc', g, 'S'), wab(nom, [['stem', '']]), num);
  if (g === 'M') {
    add(out, tag('Gen', g, 'S'), wab(nom, [[mw, 'es']]), num);
    add(out, tag('Dat', g, 'S'), wab(nom, [[mw, 'e'], [mw, 'a']]), num);
  } else {
    add(out, tag('Gen', g, 'S'), wab(nom, [[ob, 'es']]), num);
    add(out, tag('Dat', g, 'S'), wab(nom, [[ob, 'e']]), num);
    if (!longU) {
      add(out, tag('Nom', g, 'P'), wab(nom, [['stem', '']]), num);
      add(out, tag('Acc', g, 'P'), wab(nom, [['stem', '']]), num);
      add(out, tag('Gen', g, 'P'), wab(nom, [[ob, 'o']]), num);
      add(out, tag('Dat', g, 'P'), wab(nom, [['final-o', 'hon']]), num);
    }
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §17  PRONOUNS
// ═══════════════════════════════════════════════════════════════════

const padd = (out, c, g, n, forms, nf) => { if (forms && forms.length) add(out, tag(c, g, n), forms, nf); };

// Apply a {gender: {number: {case: [forms]}}} table.
function applyTable(table, nf) {
  const out = {};
  for (const [g, byNum] of Object.entries(table)) {
    for (const [n, byCase] of Object.entries(byNum)) {
      for (const [c, forms] of Object.entries(byCase)) padd(out, c, g, n, forms, nf);
    }
  }
  return out;
}

const PRON_1ST = {
  '-': {
    S: { Nom: ['ik'], Gen: ['mīn'], Dat: ['mī', 'me'], Acc: ['mik', 'mī', 'me'] },
    D: { Nom: ['wit'], Gen: ['unkero', 'unkaro'], Dat: ['unk'], Acc: ['unk'] },
    P: { Nom: ['wī', 'we'], Gen: ['ūser'], Dat: ['ūs'], Acc: ['ūs'] },
  },
};

const PRON_2ND = {
  '-': {
    S: { Nom: ['thū', 'tu'], Gen: ['thīn'], Dat: ['thī'], Acc: ['thik', 'thī'] },
    D: { Nom: ['git'], Dat: ['ink'], Acc: ['ink'] },
    P: {
      Nom: ['gī', 'ge'],
      Gen: ['euwar', 'iuwar', 'iuwer', 'iuworo', 'iuwero', 'iuwera'],
      Dat: ['eu', 'iu', 'giū'],
      Acc: ['eu', 'iu', 'giū'],
    },
  },
};

const PRON_3RD = {
  M: {
    S: { Nom: ['hē', 'hie', 'hī'], Acc: ['ina', 'ine'], Gen: ['is', 'es'], Dat: ['imu', 'imo', 'im'] },
    P: { Nom: ['sia', 'sie', 'sea', 'se'], Acc: ['sia', 'sie', 'sea', 'se'], Gen: ['iro', 'ira', 'era'], Dat: ['im'] },
  },
  N: {
    S: { Nom: ['it', 'et'], Acc: ['it', 'et'], Gen: ['is', 'es'], Dat: ['imu', 'imo', 'im'] },
    P: { Nom: ['siu', 'sie', 'sia', 'sea'], Acc: ['siu', 'sie', 'sia', 'sea'], Gen: ['iro', 'ira', 'era'], Dat: ['im'] },
  },
  F: {
    S: { Nom: ['siu', 'sia', 'sie', 'sea'], Acc: ['sia', 'sie', 'sea'], Gen: ['ira', 'ire', 'iru', 'iro'], Dat: ['iru', 'iro', 'ira'] },
    P: { Nom: ['sia', 'sie', 'sea', 'se'], Acc: ['sia', 'sie', 'sea', 'se'], Gen: ['iro', 'ira', 'era'], Dat: ['im'] },
  },
};

const PRON_INT = {
  M: { S: { Nom: ['hwē'], Acc: ['hwena', 'hwene'], Gen: ['hwes'], Dat: ['hwem', 'hwemu'] } },
  N: { S: { Nom: ['hwat'], Acc: ['hwat'], Gen: ['hwes'], Dat: ['hwem', 'hwemu'], Instr: ['hwī', 'hwiu', 'hwêo', 'hwō', 'hū'] } },
  F: { S: { Nom: ['hwē'], Acc: ['hwena', 'hwene'], Gen: ['hwes'], Dat: ['hwem', 'hwemu'] } },
};

function declinePronoun(person, nf) {
  const tables = { '1st': PRON_1ST, '2nd': PRON_2ND, '3rd': PRON_3RD, int: PRON_INT };
  if (!tables[person]) throw new Error(`Unknown pronoun decl: '${person}'. Must be '1st', '2nd', '3rd', or 'int'.`);
  return applyTable(tables[person], nf);
}

// ═══════════════════════════════════════════════════════════════════
// §18  DETERMINERS
// ═══════════════════════════════════════════════════════════════════

// Build forms = stem + suffix (with f→ƀ voicing), de-duplicated.
function suffixer(st) {
  return (...suffixes) => {
    const seen = new Set();
    const res = [];
    for (const s of suffixes) {
      const f = voiceFinalF(st, s) + s;
      if (!seen.has(f)) { seen.add(f); res.push(f); }
    }
    return res;
  };
}

function declinePoss(lemma, nf) {
  const out = {};
  const f = suffixer(lemma);
  add(out, tag('Nom', 'M', 'S'), f(''), nf);
  add(out, tag('Acc', 'M', 'S'), f('an', 'on', 'en'), nf);
  add(out, tag('Gen', 'M', 'S'), f('es', 'as'), nf);
  add(out, tag('Dat', 'M', 'S'), f('umu', 'emu', 'un', 'on', 'en'), nf);
  add(out, tag('Instr', 'M', 'S'), f('u'), nf);
  add(out, tag('Voc', 'M', 'S'), f('e', 'a'), nf);

  add(out, tag('Nom', 'N', 'S'), f(''), nf);
  add(out, tag('Acc', 'N', 'S'), f(''), nf);
  add(out, tag('Gen', 'N', 'S'), f('es', 'as'), nf);
  add(out, tag('Dat', 'N', 'S'), f('umu', 'emu', 'un', 'on', 'en'), nf);
  add(out, tag('Instr', 'N', 'S'), f('u'), nf);

  add(out, tag('Nom', 'F', 'S'), f(''), nf);
  add(out, tag('Acc', 'F', 'S'), f('a', 'e'), nf);
  add(out, tag('Gen', 'F', 'S'), f('ara', 'aro', 'era'), nf);
  add(out, tag('Dat', 'F', 'S'), f('aro', 'era', 'ero'), nf);

  add(out, tag('Nom', 'M', 'P'), f('e', 'a'), nf);
  add(out, tag('Acc', 'M', 'P'), f('e', 'a'), nf);
  add(out, tag('Gen', 'M', 'P'), f('aro', 'ero'), nf);
  add(out, tag('Dat', 'M', 'P'), f('un', 'on'), nf);

  add(out, tag('Nom', 'N', 'P'), f('', 'u', 'a'), nf);
  add(out, tag('Acc', 'N', 'P'), f('a', ''), nf);
  add(out, tag('Gen', 'N', 'P'), f('aro', 'ero'), nf);
  add(out, tag('Dat', 'N', 'P'), f('un', 'on'), nf);

  add(out, tag('Nom', 'F', 'P'), f('a'), nf);
  add(out, tag('Acc', 'F', 'P'), f('a'), nf);
  add(out, tag('Gen', 'F', 'P'), f('aro', 'ero'), nf);
  add(out, tag('Dat', 'F', 'P'), f('un', 'on'), nf);
  return out;
}

const DEM_THE_PL_DAT = ['thēm', 'thēn', 'thiem', 'thien'];
const DEM_THE = {
  M: {
    S: { Nom: ['thē'], Acc: ['thena', 'thene', 'thana', 'thane'], Gen: ['thes'], Dat: ['themu', 'themo', 'them'] },
    P: { Nom: ['thea', 'thia', 'thie', 'thē'], Acc: ['thea', 'thia', 'thie', 'thē'], Gen: ['thero', 'thera'], Dat: DEM_THE_PL_DAT },
  },
  N: {
    S: { Nom: ['that'], Acc: ['that'], Gen: ['thes', 'thas'], Dat: ['themu', 'themo', 'them'], Instr: ['thiu'] },
    P: { Nom: ['thiu', 'thea', 'thia', 'thie', 'thē'], Acc: ['thiu', 'thea', 'thia', 'thie', 'thē'], Gen: ['thero', 'thera'], Dat: DEM_THE_PL_DAT },
  },
  F: {
    S: { Nom: ['thiu', 'thia'], Acc: ['thiu', 'thie', 'thea'], Gen: ['thera', 'theru', 'thero'], Dat: ['themu', 'themo', 'them'] },
    P: { Nom: ['thea', 'thia', 'thie', 'thē'], Acc: ['thea', 'thia', 'thie', 'thē'], Gen: ['thero', 'thera'], Dat: DEM_THE_PL_DAT },
  },
};

const THESE_SG_DAT = ['thesumu', 'thesomo', 'thesum', 'thesun', 'theson'];
const THESE_PL_GEN = ['thesaro', 'thesoro'];
const THESE_PL_DAT = ['thesum', 'thesun', 'theson'];
const DEM_THESE = {
  M: {
    S: { Nom: ['these', 'thesa'], Acc: ['thesan', 'thesen', 'theson'], Gen: ['theses', 'thesas', 'thieses'], Dat: THESE_SG_DAT },
    P: { Nom: ['these', 'thesa'], Acc: ['these', 'thesa'], Gen: THESE_PL_GEN, Dat: THESE_PL_DAT },
  },
  N: {
    S: { Nom: ['thit'], Acc: ['thit'], Gen: ['theses', 'thesas', 'thieses'], Dat: THESE_SG_DAT, Instr: ['thius'] },
    P: { Nom: ['thius', 'these', 'thesa'], Acc: ['thius', 'these', 'thesa'], Gen: THESE_PL_GEN, Dat: THESE_PL_DAT },
  },
  F: {
    S: { Nom: ['thius'], Acc: ['thesa', 'these'], Gen: ['thesara', 'thesaro', 'thesoro'], Dat: ['thesaru', 'thesaro', 'thesoro'] },
    P: { Nom: ['thesa', 'these'], Acc: ['thesa', 'these'], Gen: THESE_PL_GEN, Dat: THESE_PL_DAT },
  },
};

function declineDeterminer(lemma, decl, nf) {
  if (decl === 'poss') return declinePoss(lemma, nf);
  if (decl === 'dem-thē') return applyTable(DEM_THE, nf);
  if (decl === 'dem-these') return applyTable(DEM_THESE, nf);
  throw new Error(`Unknown determiner declension: '${decl}'. Must be 'poss', 'dem-thē', or 'dem-these'.`);
}

// ═══════════════════════════════════════════════════════════════════
// §19  ADJECTIVES
// ═══════════════════════════════════════════════════════════════════

const DIPH_FIRST = 'ieouaâêîôûāēīōū';
const DIPH_SECOND = 'aeiouāâēêīîōôūû';

function deriveSyllableIsLight(lemma) {
  const w = chars(lemma);
  const skip = new Set();
  for (let i = 0; i < w.length - 1; i++) {
    // emulate re.finditer non-overlapping matches of one char + lookahead
    if (DIPH_FIRST.includes(w[i]) && DIPH_SECOND.includes(w[i + 1])) skip.add(i + 1);
  }
  let nuclei = 0;
  let idx = -1;
  for (let i = 0; i < w.length; i++) {
    if (skip.has(i)) continue;
    if (isVowel(w[i])) {
      nuclei++;
      if (nuclei === 2) { idx = i; break; }
    }
  }
  if (nuclei < 2) return false;
  if (isLongVowel(w[idx])) return false;
  const coda = w.slice(idx + 1).filter(isConsonant).length;
  return coda <= 1;
}

const needsGnaAcc = (lemma) => isHeavyStem(lemma) && deriveSyllableIsLight(lemma);

// Shared oblique endings of the strong adjective (all three classes)
function strongOblique(out, f, nf) {
  for (const g of ['M', 'N']) {
    add(out, tag('Gen', g, 'S'), f('es'), nf);
    add(out, tag('Dat', g, 'S'), f('um', 'umu', 'un', 'on', 'an'), nf);
    add(out, tag('Instr', g, 'S'), f('u', 'o'), nf);
  }
  add(out, tag('Acc', 'F', 'S'), f('a', 'e'), nf);
  add(out, tag('Gen', 'F', 'S'), f('era', 'ara', 'eru', 'aru', 'aro', 'oro', 'ero'), nf);
  add(out, tag('Dat', 'F', 'S'), f('eru', 'aru'), nf);
  for (const g of ['M', 'F']) {
    add(out, tag('Nom', g, 'P'), f('e', 'a'), nf);
    add(out, tag('Acc', g, 'P'), f('e', 'a'), nf);
  }
  for (const g of ['M', 'N', 'F']) {
    add(out, tag('Gen', g, 'P'), f('aro', 'oro', 'ero', 'era'), nf);
    add(out, tag('Dat', g, 'P'), f('um', 'un', 'om', 'on', 'an'), nf);
  }
}

// Insert keys in the same order as the Python engine (cosmetic only).
function ordered(out) {
  const order = ['Nms', 'Ams', 'Gms', 'Dms', 'Ims', 'Nns', 'Ans', 'Gns', 'Dns', 'Ins', 'Nfs', 'Afs', 'Gfs', 'Dfs',
    'Nmp', 'Amp', 'Gmp', 'Dmp', 'Nnp', 'Anp', 'Gnp', 'Dnp', 'Nfp', 'Afp', 'Gfp', 'Dfp'];
  const res = {};
  for (const k of order) if (out[k]) res[k] = out[k];
  for (const k of Object.keys(out)) if (!res[k]) res[k] = out[k];
  return res;
}

function declineAdjStrongAo(lemma, nf) {
  const out = {};
  const f = suffixer(lemma);
  add(out, tag('Nom', 'M', 'S'), f(''), nf);
  add(out, tag('Acc', 'M', 'S'), needsGnaAcc(lemma) ? f('na', 'ne') : f('an', 'ana', 'on', 'en'), nf);
  add(out, tag('Nom', 'N', 'S'), f(''), nf);
  add(out, tag('Acc', 'N', 'S'), f(''), nf);
  add(out, tag('Nom', 'F', 'S'), f(''), nf);
  add(out, tag('Nom', 'N', 'P'), f('', 'e', 'a'), nf);
  add(out, tag('Acc', 'N', 'P'), f('', 'e', 'a'), nf);
  strongOblique(out, f, nf);
  return ordered(out);
}

function declineAdjStrongJao(lemma, nf) {
  const out = {};
  const f = suffixer(dropLast(lemma));
  const fi = [lemma];
  add(out, tag('Nom', 'M', 'S'), fi, nf);
  add(out, tag('Acc', 'M', 'S'), f('an', 'ana', 'on', 'en'), nf);
  add(out, tag('Nom', 'N', 'S'), fi, nf);
  add(out, tag('Acc', 'N', 'S'), fi, nf);
  add(out, tag('Nom', 'F', 'S'), fi, nf);
  add(out, tag('Nom', 'N', 'P'), fi, nf);
  add(out, tag('Acc', 'N', 'P'), fi, nf);
  strongOblique(out, f, nf);
  return ordered(out);
}

function declineAdjStrongWao(lemma, nf) {
  const out = {};
  const bare = dropLast(lemma);
  const fnom = [...new Set([bare + 'u', bare + 'o'])];
  const fw = (...suffixes) => {
    const seen = new Set();
    const res = [];
    for (const s of suffixes) {
      for (const stem of [lemma, bare + 'w']) {
        if (last(stem) === 'o' && (s[0] === 'o' || s[0] === 'u')) continue;
        const form = voiceFinalF(stem, s) + s;
        if (!seen.has(form)) { seen.add(form); res.push(form); }
      }
    }
    return res;
  };
  add(out, tag('Nom', 'M', 'S'), fnom, nf);
  add(out, tag('Acc', 'M', 'S'), fw('an', 'ana', 'on', 'en'), nf);
  add(out, tag('Nom', 'N', 'S'), fnom, nf);
  add(out, tag('Acc', 'N', 'S'), fnom, nf);
  add(out, tag('Nom', 'F', 'S'), fnom, nf);
  add(out, tag('Nom', 'N', 'P'), fnom, nf);
  add(out, tag('Acc', 'N', 'P'), fnom, nf);
  strongOblique(out, fw, nf);
  return ordered(out);
}

function declineAdjStrongU(lemma, nf) {
  const out = {};
  const bare = lemma && 'uo'.includes(last(lemma)) ? dropLast(lemma) : lemma;
  const forms = [bare + 'u', bare + 'o'];
  add(out, tag('Nom', 'N', 'S'), forms, nf);
  add(out, tag('Acc', 'N', 'S'), forms, nf);
  return out;
}

function declineAdjWeakN(lemma, nf) {
  const out = {};
  const f = suffixer(lemma);
  add(out, tag('Nom', 'M', 'S'), f('o', 'a'), nf);
  add(out, tag('Acc', 'M', 'S'), f('on', 'an'), nf);
  add(out, tag('Gen', 'M', 'S'), f('on', 'en', 'an'), nf);
  add(out, tag('Dat', 'M', 'S'), f('on', 'en', 'an'), nf);
  add(out, tag('Nom', 'N', 'S'), f('a', 'e'), nf);
  add(out, tag('Acc', 'N', 'S'), f('a', 'e'), nf);
  add(out, tag('Gen', 'N', 'S'), f('on', 'en', 'an'), nf);
  add(out, tag('Dat', 'N', 'S'), f('on', 'en', 'an'), nf);
  add(out, tag('Nom', 'F', 'S'), f('a', 'e'), nf);
  add(out, tag('Acc', 'F', 'S'), f('un', 'on', 'an'), nf);
  add(out, tag('Gen', 'F', 'S'), f('on', 'en', 'an'), nf);
  add(out, tag('Dat', 'F', 'S'), f('on', 'en', 'an'), nf);
  for (const g of ['M', 'N', 'F']) {
    add(out, tag('Nom', g, 'P'), f('un', 'on', 'an'), nf);
    add(out, tag('Acc', g, 'P'), f('un', 'on', 'an'), nf);
    add(out, tag('Gen', g, 'P'), f('ono'), nf);
    add(out, tag('Dat', g, 'P'), f('un', 'on'), nf);
  }
  return out;
}

function declineAdjective(lemma, decl, nf) {
  const fns = {
    'str-ao': declineAdjStrongAo,
    'str-jao': declineAdjStrongJao,
    'str-wao': declineAdjStrongWao,
    'str-u': declineAdjStrongU,
    'wk-n': declineAdjWeakN,
  };
  if (!fns[decl]) throw new Error(`Unknown adjective declension: '${decl}'.`);
  return fns[decl](lemma, nf);
}

// ═══════════════════════════════════════════════════════════════════
// §19g  NUMERALS (cardinals ên, twêne, thrīa)
// ═══════════════════════════════════════════════════════════════════

const EN_DAT = ['ênum', 'ênumu', 'ênun', 'ênon', 'ênan'];
const CARDINALS = {
  'ên': ['S', {
    M: { Nom: ['ên'], Acc: ['ênna'], Gen: ['ênes'], Dat: EN_DAT },
    N: { Nom: ['ên'], Acc: ['ên'], Gen: ['ênes'], Dat: EN_DAT },
    F: { Nom: ['ên'], Acc: ['êna', 'êne'], Gen: ['ênera', 'ênara', 'êneru', 'ênaru', 'ênaro', 'ênoro', 'ênero'], Dat: ['êneru', 'ênaru'] },
  }],
  'twêne': ['P', {
    M: { Nom: ['twêne', 'twêna'], Acc: ['twêne', 'twêna'], Gen: ['twėio'], Dat: ['twêm'] },
    N: { Nom: ['twê'], Acc: ['twê'], Gen: ['twėio'], Dat: ['twêm'] },
    F: { Nom: ['twā', 'twō'], Acc: ['twā', 'twō'], Gen: ['twėio'], Dat: ['twêm'] },
  }],
  'thrīa': ['P', {
    M: { Nom: ['thrīa', 'thrīe', 'threa'], Acc: ['thrīa', 'thrīe', 'threa'], Gen: ['thrīo'], Dat: ['thrim'] },
    N: { Nom: ['thriu', 'thrū'], Acc: ['thriu', 'thrū'], Gen: ['thrīo'], Dat: ['thrim'] },
    F: { Nom: ['thrīa', 'thrīe', 'threa'], Acc: ['thrīa', 'thrīe', 'threa'], Gen: ['thrīo'], Dat: ['thrim'] },
  }],
};
export const CARDINAL_LEMMAS = Object.keys(CARDINALS);

function declineCard(lemma, nf) {
  if (!CARDINALS[lemma]) throw new Error(`Unknown cardinal numeral: '${lemma}'. Must be one of ${CARDINAL_LEMMAS.join(', ')}.`);
  const [number, table] = CARDINALS[lemma];
  const out = {};
  for (const g of ['M', 'N', 'F']) {
    for (const c of ['Nom', 'Acc', 'Gen', 'Dat']) padd(out, c, g, number, table[g][c] || [], nf);
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════
// §20  PUBLIC INTERFACE
// ═══════════════════════════════════════════════════════════════════

const FIXED_GENDER = { 'jō': 'F', 'ō': 'F', 'wō': 'F', nd: 'M' };
export const NOUN_DECLS = ['a', 'ō', 'wō', 'jō', 'i', 'ī', 'u', 'n', 'nd', 'athem.', 'er', 'ja', 'wa'];
export const PRONOUN_DECLS = ['1st', '2nd', '3rd', 'int'];
export const DETERMINER_DECLS = ['poss', 'dem-thē', 'dem-these'];
export const ADJECTIVE_DECLS = ['str-ao', 'str-jao', 'str-wao', 'str-u', 'wk-n'];
export const NUMERAL_DECLS = ['card'];
const CATEGORIES = ['noun', 'pronoun', 'determiner', 'adjective', 'numeral'];

/**
 * Spelling of the output follows the lemma: the Tiefenbach dictionary (the app's dictionary) writes
 * the umlaut-e as plain e, so ė appears in the forms only when the lemma itself is spelt with ė.
 */
export function decline(entry) {
  const res = declineRaw(entry);
  const lemma = Array.isArray(entry) ? String(entry[0]) : '';
  if (lemma.includes('ė') || !res || typeof res !== 'object') return res;
  const out = {};
  for (const [k, v] of Object.entries(res)) out[k] = Array.isArray(v) ? [...new Set(v.map((f) => (typeof f === 'string' ? f.replace(/ė/g, 'e') : f)))] : v;
  return out;
}

function declineRaw(entry) {
  if (!Array.isArray(entry) || entry.length < 3) throw new Error('entry needs at least [lemma, num, decl]');
  const lemma = String(entry[0]).toLowerCase().trim();
  const num = String(entry[1]).toLowerCase().trim();
  const decl = String(entry[2]).trim();
  let gender = null;
  let cat = 'noun';
  if (entry.length >= 4 && entry[3] != null) {
    const val = String(entry[3]).trim();
    if (CATEGORIES.includes(val)) cat = val;
    else gender = val.toUpperCase();
  }
  if (entry.length >= 5 && entry[4] != null) cat = String(entry[4]).trim().toLowerCase();

  if (!['s', 'p', 'd', 'sp', 'sd', 'pd', 'spd'].includes(num)) throw new Error(`num must be s/p/d/sp/sd/pd/spd; got '${num}'`);

  if (cat === 'pronoun') {
    if (!PRONOUN_DECLS.includes(decl)) throw new Error(`Pronoun decl must be one of ${PRONOUN_DECLS}; got '${decl}'`);
    return declinePronoun(decl, num);
  }
  if (cat === 'determiner') {
    if (!DETERMINER_DECLS.includes(decl)) throw new Error(`Determiner decl must be one of ${DETERMINER_DECLS}; got '${decl}'`);
    return declineDeterminer(lemma, decl, num);
  }
  if (cat === 'adjective') {
    if (!ADJECTIVE_DECLS.includes(decl)) throw new Error(`Adjective decl must be one of ${ADJECTIVE_DECLS}; got '${decl}'`);
    return declineAdjective(lemma, decl, num);
  }
  if (cat === 'numeral') {
    if (!NUMERAL_DECLS.includes(decl)) throw new Error(`Numeral decl must be one of ${NUMERAL_DECLS}; got '${decl}'`);
    return declineCard(lemma, num);
  }
  if (cat !== 'noun') throw new Error(`Unknown category: '${cat}'`);
  if (!NOUN_DECLS.includes(decl)) throw new Error(`Unknown noun declension: '${decl}'`);

  if (FIXED_GENDER[decl]) gender = FIXED_GENDER[decl];
  else if (!gender) throw new Error(`Declension '${decl}' requires gender as entry[3]`);

  switch (decl) {
    case 'a': return declineA(lemma, gender, num);
    case 'ō':
    case 'wō': return declineO(lemma, num);
    case 'jō': return declineJo(lemma, num);
    case 'i': return declineIShort(lemma, gender, num);
    case 'ī': return declineILong(lemma, gender, num);
    case 'u': return gender === 'F' ? declineULongF(lemma, num) : declineU(lemma, gender, num);
    case 'n': return declineN(lemma, gender, num);
    case 'nd': return declineNd(lemma, num);
    case 'athem.': return declineAthem(lemma, gender, num);
    case 'er': return declineEr(lemma, gender, num);
    case 'ja': return declineJa(lemma, gender, num);
    case 'wa': return declineWa(lemma, gender, num);
    default: throw new Error(`Unknown noun declension: '${decl}'`);
  }
}

export function invert(paradigm) {
  const inv = {};
  for (const [t, forms] of Object.entries(paradigm)) {
    for (const f of forms) (inv[f] = inv[f] || []).push(t);
  }
  return inv;
}
