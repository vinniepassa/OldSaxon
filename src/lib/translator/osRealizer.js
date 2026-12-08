/*
 * Clause structure → Old Saxon sentence (inflected with the Declinator and Conjugator engines).
 */
import { capitalize } from './english';

const POSS_LEMMA = { '1sg': 'mīn', '2sg': 'thīn', '1pl': 'ūser', '2pl': 'iuwar', '1du': 'ūser', '2du': 'iuwar' };
const GEN3 = { m: 'is', n: 'is', f: 'ira', pl: 'iro' };
const NEGATOR = 'ni';

let LENIENT = false;
// a missing form: null in strict mode (the generator skips the sentence), ‹lemma› in lenient mode
const miss = (lemma) => (LENIENT ? `‹${lemma}›` : null);

/** Realise an NP in Old Saxon; returns an array of words, or null if a form is missing. */
export function osNP(np, lex) {
  if (!np) return [];
  if (np.coord) {
    const a = osNP({ ...np, coord: null }, lex);
    const b = osNP({ ...np.coord.np, case: np.case }, lex);
    if (!a || !b) return null;
    return [...a, np.coord.conj === 'or' ? 'eftho' : 'ėndi', ...b];
  }
  const { case: cas, num } = np;
  if (np.kind === 'pron') {
    if (np.wh) return [lex.whForm ? lex.whForm(cas, np.gender === 'n' ? 'n' : 'm') : (np.gender === 'n' ? 'hwat' : 'hwē')];
    const f = lex.pronounForm(np.person, num, np.gender, cas) || miss('pronoun');
    return f ? [f] : null;
  }
  if (np.kind === 'dem') {
    const f = lex.determinerForm(np.det && np.det.kind === 'dem' ? 'dem' : 'def', cas, num, np.gender || 'n') || miss('that');
    return f ? [f] : null;
  }
  const gender = np.kind === 'noun' ? lex.nounGender(np.row) : (np.gender || 'm');
  if (np.kind === 'raw') {
    // unknown English noun: inflect its article and adjectives as masculine, keep the noun in brackets
    const w = [];
    const weak = !!np.det;
    if (np.det && np.det.kind !== 'poss') w.push(lex.determinerForm(np.det.kind, cas, num, 'm') || '');
    for (const a of np.adjs || []) w.push(lex.adjForm(a.row, cas, num, 'm', weak) || `‹${a.row.word}›`);
    return [...w.filter(Boolean), np.name ? np.lemma : `[${np.lemma}]`];
  }
  const words = [];
  let weak = false;
  const det = np.det;
  let possessor = null;
  if (np.gen) {
    if (np.gen.kind === 'pron' && !np.gen.wh) {
      const key = `${np.gen.person}${np.gen.num}`;
      if (np.gen.person === 3) possessor = [GEN3[np.gen.num === 'sg' ? np.gen.gender || 'm' : 'pl']];
      else {
        const f = lex.determinerForm('poss', cas, num, gender, POSS_LEMMA[key]) || miss(POSS_LEMMA[key]);
        if (!f) return null;
        possessor = [f];
        weak = true;
      }
    } else {
      possessor = osNP({ ...np.gen, case: 'gen' }, lex);
      if (!possessor) return null;
    }
  }
  if (possessor) words.push(...possessor);
  else if (det) {
    let f = null;
    if (det.kind === 'poss') {
      if (det.possPerson === 3) f = GEN3[det.possNum === 'sg' ? det.possGender || 'm' : 'pl'];
      else f = lex.determinerForm('poss', cas, num, gender, POSS_LEMMA[`${det.possPerson}${det.possNum}`]);
    } else f = lex.determinerForm(det.kind, cas, num, gender);
    f = f || miss(det.kind === 'def' ? 'thē' : det.kind === 'dem' ? 'these' : 'mīn');
    if (!f) return null;
    words.push(f);
    weak = det.kind !== 'poss' || det.possPerson !== 3;
  }
  for (const a of np.adjs || []) {
    const f = lex.adjForm(a.row, cas, num, gender, weak) || miss(a.row.word);
    if (!f) return null;
    words.push(f);
  }
  if (np.kind === 'adj') {
    const f = lex.adjForm(np.row, cas, num, gender, weak) || miss(np.row.word);
    if (!f) return null;
    words.push(f);
  } else {
    const f = lex.nounForm(np.row, cas, num) || miss(np.row.word);
    if (!f) return null;
    words.push(f);
  }
  return words;
}

function osAdjunct(a, lex) {
  if (a.kind === 'pp') {
    const np = osNP({ ...a.np, case: a.case }, lex);
    return np ? [a.prep, ...np] : null;
  }
  if (a.kind === 'adv') return [a.lemma];
  if (a.kind === 'np') return osNP(a.np, lex);
  return [];
}

/**
 * Realise a clause.  Word order:
 *   - c.order (a HeliPaD skeleton such as ['VFIN','NP-SBJ','NP-OB1']) when given;
 *   - otherwise verb-second for main clauses (fronted adjunct or subject first),
 *     verb-late for subordinate clauses, verb-first for imperatives.
 * Returns an array of words, or null when a form cannot be built.
 */
export function osClause(c, lex) {
  const v = c.verb;
  const parts = {};
  const sbj = c.sbj ? osNP({ ...c.sbj, case: 'nom' }, lex) : [];
  const ob1 = c.ob1 ? osNP({ ...c.ob1, case: c.ob1Case || 'acc' }, lex) : [];
  const ob2 = c.ob2 ? osNP({ ...c.ob2, case: 'dat' }, lex) : [];
  let prd = [];
  if (c.prd) {
    if (c.prd.kind === 'adj') prd = [c.prd.row.word];
    else prd = osNP({ ...c.prd, case: 'nom' }, lex) || null;
  }
  if (!sbj || !ob1 || !ob2 || !prd) return null;
  const person = c.sbj ? (c.sbj.kind === 'pron' ? c.sbj.person : 3) : v.person || 3;
  const num = c.sbj ? (c.sbj.coord || c.sbj.num === 'du' ? 'pl' : c.sbj.num) : v.num || 'sg';
  let finite;
  let nonfinite = [];
  const feats = { tense: v.tense, mood: v.mood, person, num, vform: 'fin' };
  if (c.aux) {
    finite = lex.verbForm(c.aux.row, feats) || miss(c.aux.lemma);
    const nf = lex.verbForm(v.row, { vform: c.aux.kind === 'modal' ? 'inf' : 'ptcp' }) || miss(v.row.word);
    if (!nf) return null;
    nonfinite = [nf];
  } else finite = lex.verbForm(v.row, feats) || miss(v.row ? v.row.word : v.lemma);
  if (!finite) return null;
  const vfin = v.neg ? [NEGATOR, finite] : [finite];
  parts['NP-SBJ'] = sbj;
  parts['NP-OB1'] = ob1;
  parts['NP-OB2'] = ob2;
  parts.PRD = prd;
  parts.VFIN = vfin;
  parts.VNF = nonfinite;
  const adj = c.adjuncts.map((a) => osAdjunct(a, lex));
  if (adj.some((a) => !a)) return null;

  let order;
  if (c.order && c.order.length) {
    order = c.order.map((x) => (x === 'NP-PRD' || x === 'ADJP-PRD' ? 'PRD' : x === 'VINF' || x === 'VPTCP' ? 'VNF' : x));
    for (const k of ['NP-SBJ', 'NP-OB2', 'NP-OB1', 'PRD', 'VNF']) {
      if (parts[k].length && !order.includes(k)) order.push(k);
    }
  } else if (v.mood === 'imp') {
    order = ['VFIN', 'NP-OB2', 'NP-OB1', 'PRD', 'VNF'];
  } else if (c.sub) {
    order = ['NP-SBJ', 'NP-OB2', 'NP-OB1', 'PRD', 'VNF', 'VFIN'];
  } else if (c.whFirst) {
    order = ['NP-OB1', 'VFIN', 'NP-SBJ', 'NP-OB2', 'PRD', 'VNF'];
  } else if (c.fronted >= 0) {
    order = ['FRONT', 'VFIN', 'NP-SBJ', 'NP-OB2', 'NP-OB1', 'PRD', 'VNF'];
  } else {
    order = ['NP-SBJ', 'VFIN', 'NP-OB2', 'NP-OB1', 'PRD', 'VNF'];
  }
  // pronoun objects move left, next to the verb (as in the Heliand)
  const words = [];
  const rest = adj.filter((_, i) => i !== c.fronted);
  for (const k of order) {
    if (k === 'FRONT') words.push(...adj[c.fronted]);
    else if (k === 'VNF') {
      for (const a of rest) words.push(...a);
      rest.length = 0;
      words.push(...parts.VNF);
    } else words.push(...(parts[k] || []));
  }
  for (const a of rest) words.push(...a);
  if (c.sub) words.unshift(c.sub);
  return words;
}

export function osSentence(s, lex, { lenient = false } = {}) {
  const out = [];
  LENIENT = lenient;
  for (const { conj, clause } of s.clauses) {
    const w = osClause(clause, lex);
    if (!w) { LENIENT = false; return null; }
    if (conj) out.push(conj.lemma);
    out.push(...w);
  }
  LENIENT = false;
  const text = out.join(' ');
  return capitalize(text) + (s.punct === '?' ? '?' : s.punct === '!' ? '!' : '.');
}
