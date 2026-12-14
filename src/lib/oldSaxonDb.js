/*
 * Dictionary access for the Declinator.
 *
 *  - Loads sql.js (SQLite compiled to WebAssembly) from a CDN, then
 *    downloads public/old_saxon_tiefenbach.db (Tiefenbach, Altsächsisches Handwörterbuch, 2010)
 *    once and keeps the `entries` table
 *    in memory for instant search.
 *  - Converts a dictionary row into engine entries:
 *        [lemma, num, decl, gender, cat]  (see declensionEngine.js)
 */

// sql.js is loaded as a plain <script> because its npm build references
// Node modules that Create React App (webpack 5) cannot bundle.
// To self-host instead, copy sql-wasm.js and sql-wasm.wasm from
// https://cdn.jsdelivr.net/npm/sql.js@1.13.0/dist/ into /public and set
// SQL_JS_BASE to `${process.env.PUBLIC_URL}/`.
const SQL_JS_BASE = 'https://cdn.jsdelivr.net/npm/sql.js@1.13.0/dist/';
const DB_URL = `${process.env.PUBLIC_URL || ''}/old_saxon_tiefenbach.db`;

let loadPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.initSqlJs) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

/** Load the dictionary once; resolves to an array of entry rows. */
export function loadDictionary() {
  if (!loadPromise) {
    loadPromise = (async () => {
      await loadScript(`${SQL_JS_BASE}sql-wasm.js`);
      const SQL = await window.initSqlJs({ locateFile: (f) => `${SQL_JS_BASE}${f}` });
      const res = await fetch(DB_URL);
      if (!res.ok) throw new Error(`Could not download the dictionary (${res.status}). Is old_saxon_tiefenbach.db in /public?`);
      const db = new SQL.Database(new Uint8Array(await res.arrayBuffer()));
      const result = db.exec(`
        SELECT id, lemma, homograph, lemma_clean, variant_spellings, frequency,
               pos_code, pos_full, gender, stem_class, modern_german, modern_english,
               is_reconstructed, is_uncertain, is_pure_crossref, variant_of, loanword_source
        FROM entries`);
      db.close();
      const { columns, values } = result[0];
      const rows = values.map((v) => Object.fromEntries(columns.map((c, i) => [c, v[i]])));
      return prepareRows(rows);
    })().catch((err) => {
      loadPromise = null; // allow a retry
      throw err;
    });
  }
  return loadPromise;
}

// ───────────────────────────────────────────────────────────────────
// Text helpers
// ───────────────────────────────────────────────────────────────────

/** Accent-insensitive key: "Hêlag" → "helag", "āƀand" → "aband". */
export function fold(s) {
  return (s || '')
    .toLowerCase()
    .replace(/ƀ/g, 'b')
    .replace(/đ/g, 'd')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

/** "thū 486 und häufiger" → "thū", "twêne* (M.)" → "twêne", "*hwat?" → "hwat" */
export function headword(lemmaClean) {
  const m = (lemmaClean || '').match(/[\p{L}̆]+/u);
  return m ? m[0].normalize('NFC').toLowerCase() : '';
}

/** Drop grammatical labels from glosses ("mother (F.) superior" → "mother superior"; Köbler-style data). */
export function cleanGloss(s) {
  if (!s) return '';
  const cleaned = s
    .replace(/\s*\((?=[^)]*\.)[A-ZÄÖÜ][^)]*\)/g, '')
    .replace(/\s{2,}/g, ' ');
  const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
  return [...new Set(parts)].join(', ');
}

function parseVariants(s) {
  try {
    const arr = JSON.parse(s || '[]');
    return Array.isArray(arr) ? arr.map((v) => headword(String(v))).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function prepareRows(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const r of rows) {
    r.word = headword(r.lemma_clean || r.lemma);
    r.key = fold(r.word);
    r.variants = parseVariants(r.variant_spellings);
    r.variantKeys = r.variants.map(fold);
    const target = r.variant_of ? byId.get(r.variant_of) : null;
    r.target = target || null;
    r.english = cleanGloss(r.modern_english) || cleanGloss(target && target.modern_english);
    r.german = r.modern_german || (target && target.modern_german) || '';
    r.englishKey = fold(r.english);
    r.analysis = classifyEntry(r);
  }
  return rows;
}

// ───────────────────────────────────────────────────────────────────
// Search
// ───────────────────────────────────────────────────────────────────

export function searchDictionary(rows, query, limit = 12, isOk = (r) => r.analysis.ok) {
  const q = fold(query);
  if (!q) return [];
  const scored = [];
  const wordRe = new RegExp(`(^|[^a-z])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`);
  for (const r of rows) {
    if (!r.word) continue;
    let score = 0;
    if (r.key === q) score = 100;
    else if (r.variantKeys.includes(q)) score = 80;
    else if (r.key.startsWith(q)) score = 60 - Math.min(r.key.length - q.length, 20);
    else if (q.length >= 3 && wordRe.test(r.englishKey)) score = 30;
    if (!score) continue;
    if (isOk(r)) score += 5;
    if (!r.is_pure_crossref) score += 3;
    score += Math.min((r.frequency || 0) / 200, 4);
    scored.push([score, r]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1].word.localeCompare(b[1].word));
  return scored.slice(0, limit).map(([, r]) => r);
}

// ───────────────────────────────────────────────────────────────────
// Dictionary row → engine entries
// ───────────────────────────────────────────────────────────────────

const GENDER_NAMES = { M: 'masculine', N: 'neuter', F: 'feminine' };

export const NOUN_CLASS_LABELS = {
  a: 'a-stem', ja: 'ja-stem', wa: 'wa-stem', 'ō': 'ō-stem', 'jō': 'jō-stem', 'wō': 'wō-stem',
  i: 'short i-stem', 'ī': 'long ī-stem', u: 'u-stem', 'athem.': 'athematic (root) noun',
  er: 'r-stem (kinship term)', nd: 'nd-stem (participle noun)', n: 'n-stem',
};

/** Genders each noun class can be declined in. */
export const NOUN_CLASS_GENDERS = {
  a: ['M', 'N'], ja: ['M', 'N'], wa: ['M', 'N'], 'ō': ['F'], 'jō': ['F'], 'wō': ['F'],
  i: ['M', 'N', 'F'], 'ī': ['M', 'F'], u: ['M', 'N', 'F'], 'athem.': ['M', 'F'],
  er: ['M', 'F'], nd: ['M'], n: ['M', 'N', 'F'],
};

export const STRONG_NOUN_CLASSES = ['a', 'ja', 'wa', 'ō', 'jō', 'wō', 'i', 'ī', 'u', 'athem.', 'er', 'nd'];

const NUM = 'spd';

/** Pick the strong adjective class from the shape of the lemma. */
export function adjectiveStrongClass(lemma) {
  if (lemma === 'filu' || lemma === 'filo') return 'str-u';
  if (lemma.endsWith('i')) return 'str-jao';
  if (lemma.endsWith('u') || lemma.endsWith('o')) return 'str-wao';
  return 'str-ao';
}

/** Weak-adjective stem: blind → blind-, māri → mār-, garu → garw- */
export function adjectiveWeakStem(lemma, strongClass) {
  if (strongClass === 'str-jao') return lemma.slice(0, -1);
  if (strongClass === 'str-wao') return `${lemma.slice(0, -1)}w`;
  return lemma;
}

const ADJ_CLASS_LABELS = {
  'str-ao': 'a-/ō-stem', 'str-jao': 'ja-/jō-stem', 'str-wao': 'wa-/wō-stem', 'str-u': 'u-stem',
};

/** Build the tables descriptor for an adjective lemma. */
export function adjectiveAnalysis(lemma, strongClass = adjectiveStrongClass(lemma)) {
  const tables = [{
    label: `Strong declension (${ADJ_CLASS_LABELS[strongClass]})`,
    entry: [lemma, NUM, strongClass, null, 'adjective'],
  }];
  if (strongClass !== 'str-u') {
    tables.push({
      label: 'Weak declension (n-stem)',
      entry: [adjectiveWeakStem(lemma, strongClass), NUM, 'wk-n', null, 'adjective'],
    });
  }
  const notes = [];
  if (strongClass === 'str-u') notes.push('Only the neuter nominative/accusative singular is attested.');
  if (strongClass === 'str-ao' && /[aeāâēêīîōôūû]$/.test(lemma)) {
    notes.push('This adjective ends in a vowel; the regular a-/ō-stem endings may not fit it.');
  }
  return { ok: true, category: 'adjective', description: 'adjective', tables, notes };
}

export function nounAnalysis(lemma, cls, gender, { weak = cls === 'n' } = {}) {
  const genderName = GENDER_NAMES[gender] || '';
  return {
    ok: true,
    category: 'noun',
    description: `${weak ? 'weak' : 'strong'} ${genderName} noun, ${NOUN_CLASS_LABELS[cls]}`,
    tables: [{ label: null, entry: [lemma, NUM, cls, gender, 'noun'] }],
    notes: [],
  };
}

const PRONOUN_LABELS = {
  '1st': 'personal pronoun, 1st person',
  '2nd': 'personal pronoun, 2nd person',
  '3rd': 'personal pronoun, 3rd person',
  int: 'interrogative pronoun',
};

export function pronounAnalysis(person) {
  return {
    ok: true, category: 'pronoun', description: PRONOUN_LABELS[person],
    tables: [{ label: null, entry: ['-', NUM, person, null, 'pronoun'] }], notes: [],
  };
}

export function determinerAnalysis(decl, lemma = '-') {
  const desc = {
    poss: 'possessive pronoun', 'dem-thē': 'demonstrative (definite article)', 'dem-these': 'demonstrative “this”',
  }[decl];
  return {
    ok: true, category: 'determiner', description: desc,
    tables: [{ label: null, entry: [lemma, NUM, decl, null, 'determiner'] }], notes: [],
  };
}

export function numeralAnalysis(lemma) {
  return {
    ok: true, category: 'numeral', description: 'cardinal numeral',
    tables: [{ label: null, entry: [lemma, NUM, 'card', null, 'numeral'] }], notes: [],
  };
}

// Closed-class words whose dictionary rows lack usable POS information.
// key: headword → [allowed pos_codes, analysis factory, fallback English]
const SPECIAL = {
  ik: [['', 'Pron.'], () => pronounAnalysis('1st'), 'I'],
  'thū': [['', 'Pron.'], () => pronounAnalysis('2nd'), 'you (sg.)'],
  'hē': [['', 'Pron.'], () => pronounAnalysis('3rd'), 'he, she, it'],
  it: [[''], () => pronounAnalysis('3rd'), 'it'],
  siu: [[''], () => pronounAnalysis('3rd'), 'she, they'],
  'hwē': [['', 'Pron.'], () => pronounAnalysis('int'), 'who'],
  hwat: [['Pron.'], () => pronounAnalysis('int'), 'what'],
  'mīn': [['', 'Pron.'], () => determinerAnalysis('poss', 'mīn'), 'my'],
  'thīn': [['', 'Pron.'], () => determinerAnalysis('poss', 'thīn'), 'your (sg.)'],
  'sīn': [['', 'Pron.'], () => determinerAnalysis('poss', 'sīn'), 'his, its'],
  'ūsa': [['', 'Pron.'], () => determinerAnalysis('poss', 'ūser'), 'our'],
  'ūser': [['', 'Pron.'], () => determinerAnalysis('poss', 'ūser'), 'our'],
  iuwa: [['', 'Pron.'], () => determinerAnalysis('poss', 'iuwar'), 'your (pl.)'],
  iuwar: [['', 'Pron.'], () => determinerAnalysis('poss', 'iuwar'), 'your (pl.)'],
  the: [['Pron.'], () => determinerAnalysis('dem-thē'), 'the, that'],          // Tiefenbach: THE, THAT, THIU (art)
  that: [['Konj.'], () => determinerAnalysis('dem-thē'), 'the, that'],
  these: [[''], () => determinerAnalysis('dem-these'), 'this'],
  thesa: [['Pron.'], () => determinerAnalysis('dem-these'), 'this'],           // Tiefenbach: [THESA], THIT, THIUS
  thit: [['', 'Pron.'], () => determinerAnalysis('dem-these'), 'this'],
  thius: [['', 'Pron.'], () => determinerAnalysis('dem-these'), 'this'],
  'ên': [['Adj.'], () => numeralAnalysis('ên'), 'one'],
  'twêne': [['Num.'], () => numeralAnalysis('twêne'), 'two'],
  'twā': [['Num.'], () => numeralAnalysis('twêne'), 'two'],
  'thrī': [['Num.'], () => numeralAnalysis('thrīa'), 'three'],
  thria: [['Num.'], () => numeralAnalysis('thrīa'), 'three'],
  'thrīe': [['Num.'], () => numeralAnalysis('thrīa'), 'three'],
  thriu: [['Num.'], () => numeralAnalysis('thrīa'), 'three'],
  // nd-stem nouns listed without part of speech (Köbler database)
  friund: [[''], () => nounAnalysis('friund', 'nd', 'M'), 'friend'],
  'fīund': [[''], () => nounAnalysis('fīund', 'nd', 'M'), 'enemy'],
};

/** Shape requirements of some classes; returns an error message or null. */
export function nounShapeError(word, cls) {
  if (cls === 'wa' && !/[uūûo]$/.test(word)) return 'wa-stem nouns must end in -u or -o (e.g. sêo, knio).';
  if (cls === 'nd' && !/(und|and)$/.test(word)) return 'nd-stem nouns must end in -und or -and (e.g. friund, wīgand).';
  return null;
}

const NOUN_POS = {
  'st. M.': [false, 'M'], 'st. N.': [false, 'N'], 'st. F.': [false, 'F'],
  'sw. M.': [true, 'M'], 'sw. N.': [true, 'N'], 'sw. F.': [true, 'F'],
};

/**
 * Turn a dictionary row into an analysis:
 *   { ok: true, category, description, tables: [{label, entry}], notes }
 *   { ok: false, reason, prefill }   (prefill seeds the custom form)
 */
export function classifyEntry(r) {
  const word = r.word;
  const pos = r.pos_code || '';
  const prefill = { word, category: 'noun' };

  const special = SPECIAL[word];
  if (special && special[0].includes(pos)) {
    const a = special[1]();
    if (!r.english) r.english = special[2];
    return a;
  }

  if (pos === 'Adj.') return adjectiveAnalysis(word);

  if (NOUN_POS[pos]) {
    const [weak, posGender] = NOUN_POS[pos];
    const gender = r.gender || posGender;
    const rawClass = (r.stem_class || '').trim();
    const notes = [];
    let cls = rawClass.replace(/[?.]/g, '');
    if (rawClass.startsWith('athem')) cls = 'athem.';
    if (rawClass.includes('?')) notes.push('The dictionary marks this stem class as uncertain.');
    if (!cls) {
      cls = weak ? 'n' : gender === 'F' ? 'ō' : 'a';
      notes.push(`No stem class is given in the dictionary; ${NOUN_CLASS_LABELS[cls]} assumed.`);
    }
    if (!NOUN_CLASS_GENDERS[cls] || !NOUN_CLASS_GENDERS[cls].includes(gender)) {
      return {
        ok: false,
        reason: `The engine has no ${GENDER_NAMES[gender]} paradigm for the ${NOUN_CLASS_LABELS[cls] || cls} class.`,
        prefill: { word, category: 'noun', gender, cls: NOUN_CLASS_GENDERS[cls] ? cls : 'a' },
      };
    }
    const shapeError = nounShapeError(word, cls);
    if (shapeError) {
      return { ok: false, reason: `Unsupported form: ${shapeError}`, prefill: { word, category: 'noun', gender, cls } };
    }
    const a = nounAnalysis(word, cls, gender, { weak });
    a.notes = notes;
    return a;
  }

  if (pos === 'Sb.') {
    return { ok: false, reason: 'The dictionary lists this noun without gender or stem class.', prefill };
  }
  if (pos === 'Num.') {
    return { ok: false, reason: 'Only the numerals ên, twêne and thrīa have declension tables.', prefill: { word, category: 'numeral' } };
  }
  if (pos === '') {
    return { ok: false, reason: 'The dictionary gives no part of speech for this word.', prefill };
  }
  return { ok: false, reason: `${r.pos_full || pos} — not a declinable word.`, prefill: null };
}
