/*
 * Clause structure → English sentence.
 */
import {
  inflectVerb, beForm, pluralize, indefiniteArticle, capitalize, englishPronoun,
} from './english';
import { sensesOf, normKey, PREP_ENGLISH } from './osLexicon';
import { VERB_ENGLISH, MODALS, PROPER_ENGLISH, TO_DATIVE } from './structure';

const VERB_EN = Object.fromEntries(Object.entries(VERB_ENGLISH).map(([k, v]) => [normKey(k), v]));
const MODAL_EN = Object.fromEntries(Object.entries(MODALS).map(([k, v]) => [normKey(k), v]));
const PROPER_EN = Object.fromEntries(Object.entries(PROPER_ENGLISH).map(([k, v]) => [normKey(k), v]));

/** English lemma for a dictionary row (optionally a chosen sense index). */
export function englishOf(row, lemma, senseIndex = 0) {
  const k = normKey(lemma || (row && row.word) || '');
  if (VERB_EN[k] && row && row.verb && row.verb.ok) return VERB_EN[k];
  const s = sensesOf(row);
  return s[senseIndex] || s[0] || lemma || (row && row.word) || '?';
}

function nounEnglish(np, opts) {
  const pick = opts && opts.sense ? opts.sense(np) : 0;
  return englishOf(np.row, np.lemma, pick);
}

/** Realise a noun phrase in an English slot: subj | obj | poss. */
export function realizeNP(np, slot = 'obj', opts = {}) {
  if (!np) return '';
  if (np.coord) {
    return `${realizeNP({ ...np, coord: null }, slot, opts)} ${np.coord.conj === 'or' ? 'or' : 'and'} ${realizeNP(np.coord.np, slot, opts)}`;
  }
  if (np.kind === 'pron') {
    if (np.wh) return np.gender === 'n' ? 'what' : slot === 'obj' ? 'whom' : slot === 'poss' ? 'whose' : 'who';
    const s = slot === 'poss' ? 'poss' : slot === 'subj' ? 'subj' : 'obj';
    return englishPronoun(np.person, np.num === 'du' ? 'du' : np.num, np.gender, s);
  }
  if (np.kind === 'dem') {
    const w = np.det && np.det.kind === 'dem' ? (np.num === 'pl' ? 'these' : 'this') : (np.num === 'pl' ? 'those' : 'that');
    return slot === 'poss' ? `of ${w}` : w;
  }
  const adjs = (np.adjs || []).map((a) => englishOf(a.row, a.lemma));
  let head;
  if (np.kind === 'adj') {
    head = np.num === 'pl' ? 'ones' : 'one';
    adjs.push(englishOf(np.row, np.lemma));
  } else {
    head = nounEnglish(np, opts);
    if (np.num === 'pl') head = pluralize(head);
  }
  const proper = PROPER_EN[normKey(np.lemma || '')];
  let det = '';
  let tail = '';
  const g = np.gen;
  if (np.det && np.det.kind === 'def') det = 'the';
  else if (np.det && np.det.kind === 'dem') det = np.num === 'pl' ? 'these' : 'this';
  else if (np.det && np.det.kind === 'poss') {
    det = englishPronoun(np.det.possPerson, np.det.possNum, np.det.possGender || 'm', 'poss');
  }
  if (g) {
    if (g.kind === 'pron' && !g.wh) det = realizeNP(g, 'poss', opts);
    else if (g.kind === 'noun' && (PROPER_EN[normKey(g.lemma)] === 'God' || g.proper) && !g.adjs?.length) {
      det = `${PROPER_EN[normKey(g.lemma)] || capitalize(nounEnglish(g, opts))}'s`;
    } else {
      if (!det) det = 'the';
      tail = ` of ${realizeNP(g, 'obj', opts)}`;
    }
  }
  if (proper && !det && !adjs.length && np.num !== 'pl') return proper + tail;
  if (np.proper && !det && !adjs.length) return capitalize(head) + tail;
  const words = [...adjs, head].join(' ');
  if (!det) {
    if (np.num === 'pl' || np.mass || /^(one|two|three|many|all|some|no)\b/.test(words)) det = '';
    else det = indefiniteArticle(words);
  }
  return [det, words].filter(Boolean).join(' ') + tail;
}

function prepEnglish(adj) {
  const t = PREP_ENGLISH[normKey(adj.prep)];
  if (t) return t[adj.case] || t.def;
  const s = sensesOf(adj.row);
  return s[0] || adj.prep;
}

function realizeAdjunct(a, opts) {
  if (a.kind === 'pp') return `${prepEnglish(a)} ${realizeNP(a.np, 'obj', opts)}`;
  if (a.kind === 'adv') return a.en || englishOf(a.row, a.lemma);
  if (a.kind === 'np') {
    const np = realizeNP(a.np, 'obj', opts);
    if (a.np.case === 'ins') return `with ${np}`;
    if (a.np.case === 'dat') return `for ${np}`;
    return np;
  }
  return '';
}

/**
 * Build the English verb group.
 * Returns { finite, rest, inverted? } where `finite` carries tense/agreement and `rest` follows the subject.
 */
function verbGroup(c, person, num, { question = false } = {}) {
  const v = c.verb;
  const neg = !!v.neg;
  const past = v.tense === 'pret';
  const vEn = englishOf(v.row, v.lemma);
  const agree = (lemma) => {
    if (lemma === 'be') return beForm(past ? 'past' : 'pres', person, num);
    if (past) return inflectVerb(lemma, 'past');
    return person === 3 && num === 'sg' ? inflectVerb(lemma, '3sg') : inflectVerb(lemma, 'base');
  };
  if (v.mood === 'imp') {
    return { finite: neg ? "don't" : '', rest: inflectVerb(vEn, 'base'), imperative: true };
  }
  if (c.aux) {
    const ak = normKey(c.aux.lemma);
    if (c.aux.kind === 'modal' && MODAL_EN[ak]) {
      const m = MODAL_EN[ak][past ? 1 : 0];
      return { finite: m, rest: [neg ? 'not' : '', inflectVerb(vEn, 'base')].filter(Boolean).join(' ') };
    }
    if (c.aux.kind === 'passive') {
      return { finite: agree('be'), rest: [neg ? 'not' : '', inflectVerb(vEn, 'pp')].filter(Boolean).join(' ') };
    }
    if (c.aux.kind === 'perfect') {
      return { finite: agree('have'), rest: [neg ? 'not' : '', inflectVerb(vEn, 'pp')].filter(Boolean).join(' ') };
    }
  }
  if (v.mood === 'subj' && !c.sub) {
    const m = past ? 'would' : 'may';
    return { finite: m, rest: [neg ? 'not' : '', inflectVerb(vEn, 'base')].filter(Boolean).join(' ') };
  }
  const [head, ...particle] = vEn.split(' ');
  if (head === 'be' || (head === 'have' && neg && false)) {
    return { finite: agree('be'), rest: [neg ? 'not' : '', ...particle].filter(Boolean).join(' ') };
  }
  if (neg || question) {
    const d = past ? 'did' : person === 3 && num === 'sg' ? 'does' : 'do';
    return { finite: d, rest: [neg ? 'not' : '', vEn].filter(Boolean).join(' ') };
  }
  return { finite: agree(head) + (particle.length ? ` ${particle.join(' ')}` : ''), rest: '' };
}

/** Realise one clause; returns the English string (no final punctuation). */
export function realizeClause(c, opts = {}) {
  if (!c.verb) {
    // verbless fragment: just list the constituents
    const parts = [c.sbj, c.ob1, c.ob2].filter(Boolean).map((np) => realizeNP(np, 'subj', opts));
    for (const a of c.adjuncts) parts.push(realizeAdjunct(a, opts));
    return parts.join(' ');
  }
  const sbj = c.sbj;
  const person = sbj ? (sbj.kind === 'pron' ? sbj.person : 3) : c.verb.person || 3;
  const num = sbj ? (sbj.coord || sbj.num === 'du' ? 'pl' : sbj.num) : c.verb.num || 'sg';
  const whObj = [c.ob1, c.ob2].find((np) => np && np.wh);
  const vg = verbGroup(c, person, num, { question: !!whObj });

  let subj = '';
  if (sbj) subj = realizeNP(sbj, 'subj', opts);
  else if (!vg.imperative) subj = englishPronoun(person, num, person === 3 && num === 'sg' ? 'm' : null, 'subj');

  const vEn = englishOf(c.verb.row, c.verb.lemma);
  const objects = [];
  const ob1 = c.ob1 && !c.ob1.wh ? realizeNP(c.ob1, 'obj', opts) : '';
  const ob2 = c.ob2 && !c.ob2.wh ? realizeNP(c.ob2, 'obj', opts) : '';
  if (ob1 && ob2) {
    if (c.ob1.kind === 'pron' && c.ob2.kind !== 'pron') objects.push(ob1, `to ${ob2}`);
    else if (c.ob1.kind === 'pron') objects.push(ob1, `to ${ob2}`);
    else objects.push(ob2, ob1);
  } else if (ob1) {
    objects.push(c.ob1Case === 'gen' && /^(be|become)/.test(vEn) ? `of ${ob1}` : ob1);
  } else if (ob2 && !c.prd) {
    objects.push(TO_DATIVE.has(vEn.split(' ')[0]) || c.aux?.kind === 'passive' ? `to ${ob2}` : ob2);
  }
  if (c.prd) {
    if (c.prd.kind === 'adj') objects.push(englishOf(c.prd.row, c.prd.lemma));
    else objects.push(realizeNP(c.prd, 'subj', opts));
    if (ob2 && !ob1) objects.push(`to ${ob2}`);              // "dear to him"
  }
  if (!objects.length && /\s(for|of|to|with|at|on|about|after)$/.test(vg.rest || vg.finite)) {
    if (vg.rest) vg.rest = vg.rest.replace(/\s(for|of|to|with|at|on|about|after)$/, '');
    else vg.finite = vg.finite.replace(/\s(for|of|to|with|at|on|about|after)$/, '');
  }
  const adjuncts = c.adjuncts.map((a) => realizeAdjunct(a, opts));
  let front = '';
  if (c.fronted >= 0 && c.fronted < adjuncts.length) {
    front = adjuncts[c.fronted];
    adjuncts.splice(c.fronted, 1);
  }
  const negAdv = c.adjuncts.some((a) => a.neg);

  let words;
  const ex = c.fronted >= 0 && c.adjuncts[c.fronted].kind === 'adv' && normKey(c.adjuncts[c.fronted].lemma || '') === 'thar'
    && !c.prd && !c.aux && sbj && sbj.kind !== 'pron' && /^be$/.test(englishOf(c.verb.row, c.verb.lemma)) && !objects.length;
  if (ex) {
    words = ['there', vg.finite, vg.rest, subj, ...adjuncts];
  } else if (whObj) {
    const wh = realizeNP(whObj, 'obj', opts);
    words = [front, wh, vg.finite, subj, vg.rest, ...objects, ...adjuncts];
  } else if (vg.imperative) {
    words = [front, vg.finite, vg.rest, ...objects, ...adjuncts];
  } else if (negAdv && !vg.rest) {
    words = [front, subj, 'never', vg.finite, ...objects, ...adjuncts.filter((a) => a !== 'never')];
  } else {
    words = [front, subj, vg.finite, vg.rest, ...objects, ...adjuncts];
  }
  return words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export function realizeSentence(s, opts = {}) {
  const parts = [];
  for (const { conj, clause } of s.clauses) {
    const text = realizeClause(clause, opts);
    const sub = clause.sub ? (clause.subEn || '') : '';
    parts.push({ text: [conj ? conj.en : '', sub, text].filter(Boolean).join(' '), sub: !!clause.sub });
  }
  let out = parts.filter((p) => p.text).map((p, i) => (i === 0 ? p.text : (p.sub ? ' ' : ', ') + p.text)).join('')
    .replace(/, (and|but|or) /g, ' $1 ');
  if (s.leftovers && s.leftovers.length) out += ` [${s.leftovers.join(' ')}]`;
  const isQ = s.punct === '?' || s.clauses.some(({ clause }) => [clause.sbj, clause.ob1, clause.ob2].some((n) => n && n.wh));
  return capitalize(out) + (isQ ? '?' : s.punct === '!' ? '!' : '.');
}
