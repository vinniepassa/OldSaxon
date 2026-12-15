/*
 * Old Saxon → clause structures.
 *
 * Old Saxon word order is free, so the parser relies on morphology: every word is analysed by the
 * lexicon (all forms the engines can build + all forms attested in the Heliand), a beam search
 * picks one analysis per word, words are grouped into agreeing noun phrases, and grammatical roles
 * are assigned by case, agreement with the finite verb and the verb's attested argument frames.
 */
import { normKey, PREP_ENGLISH } from './osLexicon';
import { MODALS, emptyClause } from './structure';

const MODAL_KEYS = new Set(Object.keys(MODALS).map(normKey));
const NP_POS = new Set(['D', 'ADJ', 'NUM', 'N', 'PRO']);
const BEAM = 150;
const SPLITTERS = new Set(['CONJ', 'C']);

export function tokenize(text) {
  const out = [];
  const re = /([\p{L}\p{M}*-]+)|([.,;:!?])/gu;   // quotation marks are dropped
  let m;
  while ((m = re.exec(text))) out.push(m[1] ? { form: m[1].replace(/^\*/, ''), word: true } : { form: m[2], word: false });
  return out;
}

const featKey = (a) => [a.pos, a.row ? a.row.id : a.lemma, a.case, a.num, a.gender, a.person, a.tense, a.mood, a.vform, a.det].join('|');

function analysesOf(lex, form) {
  const seen = new Set();
  const out = [];
  for (const a of lex.analyze(form)) {
    const k = featKey(a);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(a);
    if (out.length >= 24) break;
  }
  // an unknown capitalised word is most likely a name
  if (!out.length && /^\p{Lu}/u.test(form) && form.length > 2) {
    const row = { id: `name:${form}`, word: form, english: form, gender: 'M', frequency: 0, proper: true, pos_code: 'NPR', _pos: 'N', _senses: [form] };
    for (const cas of ['nom', 'acc', 'dat', 'gen']) out.push({ pos: 'N', lemma: form, row, case: cas, num: 'sg', gender: 'm', proper: true, src: 'guess', weight: cas === 'gen' ? 0.2 : 0.5 });
  }
  return out;
}

const isFinite = (a) => a && a.pos === 'V' && a.vform === 'fin';
const numOk = (a, b) => a === b || ((a === 'du' || a === 'pl') && (b === 'du' || b === 'pl'));
function agrees(x, y) {
  if (!x || !y) return false;
  if (x.case !== y.case || !numOk(x.num, y.num)) return false;
  return !x.gender || !y.gender || x.gender === y.gender;
}

// ───────────────────────────────────────────────────────────────────
// Segmentation into clauses
// ───────────────────────────────────────────────────────────────────

function likelyFinite(tok) {
  if (!tok.analyses.length) return false;
  const top = tok.analyses[0].weight;
  return tok.analyses.some((a) => isFinite(a) && a.weight >= top * 0.5);
}

function segment(tokens) {
  const clauses = [];
  let cur = { tokens: [], link: null };
  const hasVerb = (ts) => ts.some(likelyFinite);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const linkA = t.analyses.find((a) => SPLITTERS.has(a.pos));
    const isComma = !t.word && t.form === ',';
    // "… quath hē, …": the verb of saying inserted into direct speech starts a clause of its own
    if (t.word && cur.tokens.length && t.analyses.some((a) => isFinite(a) && normKey(a.lemma) === 'kwethan' && a.weight >= t.analyses[0].weight * 0.5)) {
      clauses.push(cur);
      cur = { tokens: [t], link: null };
      continue;
    }
    if ((linkA || isComma) && cur.tokens.length && hasVerb(cur.tokens)) {
      // look ahead: does the stretch up to the next split point have its own finite verb?
      let j = i + 1;
      const ahead = [];
      // (a verbless stretch between commas is a variation of something before it: it stays in this clause)
      while (j < tokens.length && !(tokens[j].analyses.some((a) => SPLITTERS.has(a.pos)) && ahead.some(likelyFinite))
        && !(!tokens[j].word && tokens[j].form === ',')) {
        if (tokens[j].word) ahead.push(tokens[j]);
        j++;
      }
      if (hasVerb(ahead)) {
        clauses.push(cur);
        cur = { tokens: [], link: isComma ? null : { token: t, analysis: linkA } };
        if (!isComma) continue;
        continue;
      }
    }
    if (t.word) cur.tokens.push(t);
  }
  if (cur.tokens.length || cur.link) clauses.push(cur);
  // a comma followed directly by a conjunction: move the conjunction into the link
  for (const c of clauses) {
    if (!c.link && c.tokens.length > 1) {
      const a = c.tokens[0].analyses.find((x) => SPLITTERS.has(x.pos));
      if (a && clauses.indexOf(c) > 0) c.link = { token: c.tokens.shift(), analysis: a };
    }
  }
  return clauses;
}

// ───────────────────────────────────────────────────────────────────
// Beam search over analyses
// ───────────────────────────────────────────────────────────────────

function localScore(prev, a, toks, i, choice) {
  let s = 0;
  const prev2 = i >= 2 ? choice[i - 2] : null;
  if (prev2 && prev && ['D', 'ADJ'].includes(prev2.pos) && prev.pos === 'N' && prev.case === 'gen' && a.pos === 'N' && agrees(prev2, a)) {
    s += 2.2;                                                       // "thē godes sunu"
  }
  if (prev && ['D', 'ADJ', 'NUM'].includes(prev.pos) && NP_POS.has(a.pos) && a.pos !== 'PRO' && a.pos !== 'D') {
    if (agrees(prev, a)) s += 1.6;
    else if (prev.pos === 'D' && a.case === 'gen' && a.pos === 'N') s -= 0.2;   // "thē godes sunu"
    else s -= 2.5;
  }
  if (prev && prev.pos === 'P' && NP_POS.has(a.pos)) {
    s += (prev.cases || []).includes(a.case) ? 1.5 : -2.5;
    if ((prev.cases || [])[0] === a.case) s += 0.4;                 // the preposition's usual case
  }
  if (prev && prev.pos === 'NEG' && isFinite(a)) s += 1.0;
  if (a.pos === 'ADJ' && normKey(a.lemma || '') === 'self' && prev && (prev.pos === 'N' || prev.pos === 'PRO')
    && prev.case === a.case && numOk(prev.num, a.num)) s += 2;                 // "Krist selvo", "hē selvo"
  if (a.proper && /^[A-ZĀĒĪŌŪÂÊÎÔÛ]/.test(toks[i].form)) s += 2.5;            // capitalised → name
  if (prev2 && prev && prev.pos === 'CONJ' && NP_POS.has(prev2.pos) && NP_POS.has(a.pos) && prev2.case && prev2.case === a.case) s += 1.5;
  if (a.pos === 'P' && i === toks.length - 1) s -= 1.5;
  if (a.pos === 'C' && i > 0) s -= 0.5;
  return s;
}

function beamSearch(toks) {
  let beam = [{ choice: [], score: 0, finites: 0 }];
  toks.forEach((t, i) => {
    const opts = t.analyses.length ? t.analyses : [{ pos: 'UNK', lemma: t.form, weight: 0 }];
    const top = opts[0].weight;
    const next = [];
    for (const st of beam) {
      const prev = i ? st.choice[i - 1] : null;
      for (const a of opts) {
        let sc = st.score + (a.weight - top) * 0.35 + localScore(prev, a, toks, i, st.choice);
        const finites = st.finites + (isFinite(a) ? 1 : 0);
        if (isFinite(a) && finites > 1) sc -= 5;
        next.push({ choice: [...st.choice, a], score: sc, finites });
      }
    }
    next.sort((x, y) => y.score - x.score);
    beam = next.slice(0, BEAM);
  });
  // a clause without a finite verb is unlikely when one of its words can be one
  if (toks.some((t) => t.analyses.some(isFinite))) {
    for (const st of beam) if (!st.finites) st.score -= 4;
    beam.sort((x, y) => y.score - x.score);
  }
  return beam;
}

// ───────────────────────────────────────────────────────────────────
// Chunking and role assignment
// ───────────────────────────────────────────────────────────────────

function chunk(toks, choice) {
  const items = []; // { type: 'np'|'pp'|'v'|'adv'|'neg'|'unk'|'link', … }
  let np = null;
  const close = () => { if (np) { items.push(np); np = null; } };
  choice.forEach((a, i) => {
    const t = toks[i];
    if (NP_POS.has(a.pos)) {
      // postposed 'self' belongs to the noun phrase or pronoun before it
      if (a.pos === 'ADJ' && normKey(a.lemma || '') === 'self') {
        const last = np || items[items.length - 1];
        if (last && last.type === 'np' && last.feats.case === a.case && numOk(last.feats.num, a.num)) {
          last.words.push({ t, a });
          last.self = true;
          return;
        }
      }
      if (a.pos === 'PRO') {
        close();
        items.push({ type: 'np', words: [{ t, a }], feats: a, closed: true, start: i });
        return;
      }
      // "thes godes rīkies": determiner + genitive noun + noun agreeing with the determiner → genitive inside
      const nx = choice[i + 1];
      if (np && !np.closed && a.pos === 'N' && a.case === 'gen' && np.words.every((w) => w.a.pos === 'D' && w.a.det !== 'poss')
        && nx && nx.pos === 'N' && agrees(np.feats, nx) && !np.pendingGen) {
        np.pendingGen = { type: 'np', words: [{ t, a }], feats: { case: a.case, num: a.num, gender: a.gender }, start: i, closed: true };
        return;
      }
      if (np && !np.closed && agrees(np.feats, a) && !(a.pos === 'D' && np.words.length)) {
        np.words.push({ t, a });
        if (!np.feats.gender && a.gender) np.feats = { ...np.feats, gender: a.gender };
      } else {
        close();
        np = { type: 'np', words: [{ t, a }], feats: { case: a.case, num: a.num, gender: a.gender }, start: i };
      }
      if (a.pos === 'N') {
        np.closed = true;
        if (np.pendingGen) { np.innerGen = np.pendingGen; delete np.pendingGen; }
      }
      return;
    }
    close();
    if (a.pos === 'P') items.push({ type: 'p', t, a, start: i });
    else if (a.pos === 'V') items.push({ type: 'v', t, a, start: i });
    else if (a.pos === 'NEG') items.push({ type: 'neg', t, a, start: i });
    else if (a.pos === 'ADV' || a.pos === 'C' || a.pos === 'CONJ' || a.pos === 'INTJ') items.push({ type: 'adv', t, a, start: i });
    else items.push({ type: 'unk', t, a, start: i });
  });
  close();
  // determiner + genitive + noun: "thē godes sunu" → one NP with a genitive inside
  for (let i = 0; i + 2 < items.length; i++) {
    const [a, b, c] = items.slice(i, i + 3);
    if (a.type === 'np' && b.type === 'np' && c.type === 'np' && b.feats.case === 'gen'
      && a.words.every((w) => w.a.pos === 'D' || w.a.pos === 'ADJ') && agrees(a.feats, c.feats)) {
      c.words = [...a.words, ...c.words];
      c.innerGen = b;
      c.start = a.start;
      items.splice(i, 2);
    }
  }
  // "brôd endi watar": two noun phrases in the same case joined by a coordinating conjunction
  for (let i = 0; i + 2 < items.length; i++) {
    const [a, b, c] = items.slice(i, i + 3);
    if (a.type === 'np' && b.type === 'adv' && b.a.pos === 'CONJ' && ['endi', 'eftho'].includes(b.a.lemma)
      && c.type === 'np' && a.feats.case === c.feats.case) {
      a.coord = { conj: b.a.lemma === 'eftho' ? 'or' : 'and', item: c };
      a.feats = { ...a.feats, num: 'pl', coordNum: true };
      items.splice(i + 1, 2);
    }
  }
  // prepositions take the following noun phrase
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.type === 'p' && items[i + 1] && items[i + 1].type === 'np' && (it.a.cases || []).includes(items[i + 1].feats.case)) {
      out.push({ type: 'pp', p: it, np: items[i + 1], start: it.start });
      i++;
    } else if (it.type === 'p' && items[i + 2] && items[i + 1].type === 'np' && items[i + 1].feats.case === 'gen'
      && items[i + 2].type === 'np' && (it.a.cases || []).includes(items[i + 2].feats.case)) {
      items[i + 2].innerGen = items[i + 1];                     // "te thes kuninges hūse"
      out.push({ type: 'pp', p: it, np: items[i + 2], start: it.start });
      i += 2;
    } else if (it.type === 'np' && it.feats.case === 'gen' && out.length && out[out.length - 1].type === 'pp'
      && !out[out.length - 1].np.innerGen && it.words.some((w) => w.a.pos === 'N')) {
      out[out.length - 1].np.innerGen = it;                     // "te themu hūse thes kuninges"
    } else if (it.type === 'p') out.push({ type: 'adv', t: it.t, a: { ...it.a, pos: 'ADV', en: it.a.en || null }, start: it.start, particle: true });
    else out.push(it);
  }
  return out;
}

/** Noun-phrase chunk → NP structure. */
function toNP(ch, lex) {
  if (ch.coord) {
    const first = toNP({ ...ch, coord: null, feats: { ...ch.feats, num: ch.words[ch.words.length - 1].a.num } }, lex);
    return { ...first, coord: { conj: ch.coord.conj, np: toNP(ch.coord.item, lex) } };
  }
  const words = ch.words;
  const head = [...words].reverse().find((w) => w.a.pos === 'N');
  const f = ch.feats;
  if (words.length === 1 && words[0].a.pos === 'PRO') {
    const a = words[0].a;
    return { kind: 'pron', person: a.person, num: a.num, gender: a.gender, case: a.case, wh: !!a.wh, lemma: a.lemma };
  }
  if (words[0].a.pos === 'PRO' && ch.self) {
    const a = words[0].a;
    return { kind: 'pron', person: a.person, num: a.num, gender: a.gender, case: a.case, wh: !!a.wh, lemma: a.lemma, self: true };
  }
  const detW = words.find((w) => w.a.pos === 'D');
  let det = null;
  if (detW) {
    const d = detW.a;
    det = d.det === 'poss'
      ? { kind: 'poss', possPerson: d.possPerson, possNum: d.possNum, possGender: null }
      : { kind: d.det || 'def' };
  }
  const adjWords = words.filter((w) => (w.a.pos === 'ADJ' || w.a.pos === 'NUM') && w !== head);
  const innerGen = ch.innerGen ? toNP(ch.innerGen, lex) : null;
  if (head) {
    const row = head.a.row;
    return {
      kind: 'noun', row, lemma: head.a.lemma, case: f.case, num: f.num, gender: lex.nounGender(row), det,
      adjs: adjWords.map((w) => ({ row: w.a.row, lemma: w.a.lemma })), gen: innerGen,
      proper: !!head.a.proper || lex.isProper(row),
    };
  }
  if (adjWords.length) {
    const last = adjWords[adjWords.length - 1];
    return {
      kind: 'adj', row: last.a.row, lemma: last.a.lemma, case: f.case, num: f.num, gender: f.gender, det,
      adjs: adjWords.slice(0, -1).map((w) => ({ row: w.a.row, lemma: w.a.lemma })), gen: null,
    };
  }
  return { kind: 'dem', case: f.case, num: f.num, gender: f.gender, det, lemma: detW ? detW.a.lemma : '' };
}

const COPULA = new Set(['wesan', 'werthan']);

function frameFlags(lex, row) {
  const fr = row ? lex.framesOf(row) : null;
  if (!fr) return null;
  const keys = Object.keys(fr).join(' ');
  return { acc: /OB1:acc/.test(keys), dat: /OB2:dat/.test(keys), gen: /OB1:gen/.test(keys), prd: /PRD/.test(keys) };
}

/** Assign roles to the free noun phrases; returns { score, roles } */
function assignRoles(nps, verbInfo, lex) {
  const { finite, lexical, copula } = verbInfo;
  const flags = frameFlags(lex, lexical && lexical.row);
  const imperative = finite && finite.mood === 'imp';
  let best = { score: -Infinity, roles: null };
  const roles = new Array(nps.length);
  const options = nps.map((np, i) => {
    const o = [];
    const c = np.np.case;
    const adjacentNoun = (j) => nps[j] && nps[j].np.kind !== 'pron' && Math.abs(nps[j].start - np.start) <= np.len + nps[j].len;
    if (c === 'nom') { o.push('SBJ'); if (copula) o.push('PRD'); o.push('VOC', 'APP'); }
    if (c === 'acc') { o.push('OB1', 'ADV', 'APP'); }
    if (c === 'dat') { o.push('OB2', 'ADV', 'APP'); }
    if (c === 'gen') {
      if (np.np.kind !== 'pron' || true) {
        if (adjacentNoun(i + 1) && (nps[i + 1].np.case !== 'gen' || np.np.kind === 'pron')) o.push('GEN+');
        if (adjacentNoun(i - 1) && nps[i - 1].np.case !== 'gen') o.push('GEN-');
      }
      o.push('OB1g', 'ADV');
    }
    if (c === 'ins' || c === 'voc' || !c) o.push('ADV');
    return o;
  });
  const agreeV = (np) => {
    if (!finite || imperative) return false;
    const person = np.kind === 'pron' ? np.person : 3;
    if (finite.person != null && finite.person !== person) return false;
    return numOk(finite.num, np.coord || np.num === 'du' ? 'pl' : np.num);
  };
  let count = 0;
  const rec = (i, sc, used) => {
    if (count++ > 20000) return;
    if (i === nps.length) {
      let s = sc;
      if (!used.SBJ && finite && !imperative) s -= 0.6;
      if (copula && !used.PRD) s -= 0.6;
      if (s > best.score) best = { score: s, roles: [...roles] };
      return;
    }
    const np = nps[i].np;
    for (const r of options[i]) {
      let s = 0;
      if (r === 'SBJ') {
        if (used.SBJ || !agreeV(np)) continue;
        s += 2.2 + (used.OB1 ? -0.3 : 0.3) + (i === 0 ? 0.6 : 0) + (np.kind === 'dem' ? -1.8 : np.kind === 'adj' && !np.det ? (copula ? -1.8 : -0.6) : 0);
      } else if (r === 'PRD') {
        if (used.PRD) continue;
        s += used.SBJ ? 2 : 1.2;
      } else if (r === 'OB1' || r === 'OB1g') {
        if (used.OB1 || copula) continue;
        if (r === 'OB1') s += flags ? (flags.acc ? 2 : 0.3) : 1.2;
        else s += flags ? (flags.gen ? 1.8 : -0.5) : 0;
      } else if (r === 'OB2') {
        if (used.OB2) continue;
        s += copula ? 0.4 : flags ? (flags.dat ? 1.8 : 0.4) : 0.8;
      } else if (r === 'GEN+' || r === 'GEN-') {
        s += np.kind === 'pron' ? (r === 'GEN+' && !nps[i + 1].np.det ? 2.4 : -1) : 1.4;
      }
      else if (r === 'APP') {
        // variation: a second noun phrase restating the subject or an object already found to its left
        const host = np.case === 'nom' ? 'SBJ' : np.case === 'acc' ? 'OB1' : 'OB2';
        if (!used[host] || np.kind === 'pron' || (np.case === 'acc' && copula)) continue;
        const hi = roles.slice(0, i).lastIndexOf(host);
        if (hi < 0 || (!numOk(nps[hi].np.num, np.num) && !nps[hi].np.coord)) continue;
        s += 0.4;
      } else if (r === 'VOC') s -= 2.5;
      else if (r === 'ADV') s -= np.case === 'ins' ? 0 : 1.2;
      if (np.kind === 'dem' && r !== 'SBJ') s -= 0.5;
      roles[i] = r;
      const key = r === 'OB1g' ? 'OB1' : r;
      const was = used[key];
      used[key] = true;
      rec(i + 1, sc + s, used);
      used[key] = was;
    }
  };
  rec(0, 0, {});
  return best;
}

function buildClause(toks, choice, lex) {
  const items = chunk(toks, choice);
  const c = emptyClause();
  const verbs = items.filter((x) => x.type === 'v');
  const finiteIt = verbs.find((v) => isFinite(v.a));
  const nonfin = verbs.find((v) => !isFinite(v.a));
  let finite = finiteIt ? finiteIt.a : null;
  let lexical = finite;
  let score = 0;
  if (finite) {
    const fk = normKey(finite.lemma);
    if (nonfin && MODAL_KEYS.has(fk) && nonfin.a.vform === 'inf') {
      c.aux = { kind: 'modal', row: finite.row, lemma: finite.lemma };
      lexical = nonfin.a;
      score += 1.5;
    } else if (nonfin && nonfin.a.vform === 'ptcp' && (fk === 'wesan' || fk === 'werthan')) {
      c.aux = { kind: 'passive', row: finite.row, lemma: finite.lemma };
      lexical = nonfin.a;
      score += 1.5;
    } else if (nonfin && nonfin.a.vform === 'ptcp' && (fk === 'hebbian' || fk === 'egan')) {
      c.aux = { kind: 'perfect', row: finite.row, lemma: finite.lemma };
      lexical = nonfin.a;
      score += 1.5;
    } else if (nonfin) score -= 0.3;
    if (finite.mood === 'imp') score -= 0.8;              // imperatives are rarer than statements
    c.verb = {
      row: lexical.row, lemma: lexical.lemma, tense: finite.tense, mood: finite.mood,
      person: finite.person, num: finite.num, neg: !!finite.neg,
    };
  } else if (nonfin) {
    score -= 2;
  } else score -= 3;
  if (items.some((x) => x.type === 'neg') && c.verb) c.verb.neg = true;

  const nps = items.map((x, i) => ({ x, i })).filter(({ x }) => x.type === 'np')
    .map(({ x, i }) => ({ item: x, idx: i, start: x.start, len: x.words.length, np: toNP(x, lex) }));
  const copula = !!(finite && !c.aux && COPULA.has(normKey(finite.lemma)));
  const verbInfo = { finite, lexical, copula };
  const { score: rs, roles } = assignRoles(nps, verbInfo, lex);
  if (roles == null) return { clause: c, score: -Infinity, items };
  score += rs;
  score += 1.4 * items.filter((x) => x.innerGen || (x.type === 'pp' && x.np.innerGen)).length;

  // attach genitives, fill roles
  const roleOf = new Map();
  nps.forEach((n, i) => roleOf.set(n.item, roles[i]));
  nps.forEach((n, i) => {
    const r = roles[i];
    if (r === 'GEN+' || r === 'GEN-') {
      const target = nps[r === 'GEN+' ? i + 1 : i - 1];
      if (target && !target.np.gen) target.np.gen = n.np;
    }
  });
  const adjuncts = [];
  let firstConstituent = null;
  for (const it of items) {
    if (it.type === 'neg' || (it.type === 'adv' && ['C', 'CONJ'].includes(it.a.pos))) continue;
    if (firstConstituent === null) firstConstituent = it;
    if (it.type === 'np') {
      const n = nps.find((x) => x.item === it);
      const r = roleOf.get(it);
      if (r === 'SBJ') c.sbj = n.np;
      else if (r === 'OB1') c.ob1 = n.np;
      else if (r === 'OB1g') { c.ob1 = n.np; c.ob1Case = 'gen'; }
      else if (r === 'OB2') c.ob2 = n.np;
      else if (r === 'PRD') c.prd = n.np.kind === 'adj' && !n.np.det ? { kind: 'adj', row: n.np.row, lemma: n.np.lemma } : n.np;
      else if (r === 'APP') {
        const host = n.np.case === 'nom' ? 'sbj' : n.np.case === 'acc' ? 'ob1' : 'ob2';
        (c.apps || (c.apps = { sbj: [], ob1: [], ob2: [] }))[host].push(n.np);
      } else if (r === 'ADV' || r === 'VOC') adjuncts.push({ kind: 'np', np: n.np, src: it });
    } else if (it.type === 'pp') {
      adjuncts.push({ kind: 'pp', prep: it.p.a.lemma, row: it.p.a.row, case: it.np.feats.case, np: toNP(it.np, lex), src: it });
    } else if (it.type === 'adv') {
      adjuncts.push({ kind: 'adv', lemma: it.a.lemma, en: it.a.en || (it.a.row ? null : it.a.lemma), row: it.a.row, neg: !!it.a.neg, wh: !!it.a.wh, src: it });
    } else if (it.type === 'unk') {
      adjuncts.push({ kind: 'adv', lemma: it.t.form, en: `[${it.t.form}]`, unknown: true, src: it });
      score -= 1;
    } else if (it.type === 'v' && it !== finiteIt && it.a !== lexical) {
      // a further infinitive or participle: complement of the verb ("quam gangan", "fundun ina sittian")
      adjuncts.push({ kind: 'vinf', row: it.a.row, lemma: it.a.lemma, vform: it.a.vform, src: it });
    }
  }
  // adjectival predicate with a copula: "hē was gōd"
  if (copula && !c.prd) {
    const i = adjuncts.findIndex((a) => a.kind === 'np' && a.np.kind === 'adj' && a.np.case === 'nom');
    if (i >= 0) { c.prd = { kind: 'adj', row: adjuncts[i].np.row, lemma: adjuncts[i].np.lemma }; adjuncts.splice(i, 1); }
  }
  c.adjuncts = adjuncts.map(({ src, ...a }) => a);
  const fi = adjuncts.findIndex((a) => a.src === firstConstituent);
  if (fi >= 0 && c.verb) c.fronted = fi;
  return { clause: c, score, items, roleOf };
}

// ───────────────────────────────────────────────────────────────────
// Interlinear gloss
// ───────────────────────────────────────────────────────────────────

const CASE_ABBR = { nom: 'NOM', acc: 'ACC', gen: 'GEN', dat: 'DAT', ins: 'INS' };
function glossOf(a, englishOf) {
  if (!a || a.pos === 'UNK') return '?';
  const feats = [];
  if (a.gender && a.pos !== 'N') feats.push(a.gender.toUpperCase());
  if (a.case) feats.push(CASE_ABBR[a.case] || a.case);
  if (a.pos === 'V') {
    if (a.vform === 'inf') feats.push('INF');
    else if (a.vform === 'ptcp') feats.push('PTCP');
    else if (a.vform === 'ptcp.pres') feats.push('PRS.PTCP');
    else {
      if (a.mood === 'imp') feats.push('IMP');
      else feats.push(a.tense === 'pret' ? 'PST' : 'PRS');
      if (a.mood === 'subj') feats.push('SBJV');
      feats.push(`${a.person || ''}${(a.num || '').toUpperCase()}`);
    }
  } else if (a.num) feats.push(a.num.toUpperCase());
  let base;
  if (a.pos === 'PRO') base = a.wh ? (a.gender === 'n' ? 'what' : 'who') : `${a.person}`;
  else if (a.pos === 'D') base = a.det === 'def' ? 'the' : a.det === 'dem' ? 'this' : a.det === 'poss' ? `POSS.${a.possPerson}${a.possNum.toUpperCase()}` : a.lemma;
  else if (a.pos === 'NEG') base = 'NEG';
  else if (a.pos === 'P') base = (PREP_ENGLISH[normKey(a.lemma)] || {}).def || a.en || a.lemma;
  else if (a.en) base = a.en;
  else base = a.row ? englishOf(a.row, a.lemma) : a.lemma;
  return [String(base).replace(/ /g, '.'), ...feats.filter(Boolean)].join('.');
}

// ───────────────────────────────────────────────────────────────────
// Public API
// ───────────────────────────────────────────────────────────────────

export function parseOs(text, lex, { englishOf } = {}) {
  const sentences = [];
  const all = tokenize(text);
  let cur = [];
  const flush = (punct) => {
    if (cur.length) sentences.push({ tokens: cur, punct });
    cur = [];
  };
  for (const t of all) {
    if (!t.word && /[.;:!?]/.test(t.form)) flush(t.form === ';' || t.form === ':' ? '.' : t.form);
    else cur.push(t);
  }
  flush('.');
  return sentences.map((s) => parseSentence(s, lex, englishOf));
}

function parseSentence(s, lex, englishOf) {
  for (const t of s.tokens) t.analyses = t.word ? analysesOf(lex, t.form) : [];
  const segs = segment(s.tokens);
  const clauses = [];
  const gloss = [];
  for (const seg of segs) {
    let conj = null;
    let sub = null;
    if (seg.link) {
      const a = seg.link.analysis;
      if (a.pos === 'CONJ') conj = { lemma: a.lemma, en: a.en };
      else sub = { lemma: a.lemma, en: a.en };
      gloss.push({ form: seg.link.token.form, gloss: a.en, role: a.pos === 'CONJ' ? 'conj' : 'sub' });
    }
    const toks = seg.tokens;
    if (!toks.length) continue;
    const beam = beamSearch(toks);
    let best = null;
    for (const cand of beam.slice(0, 25)) {
      const r = buildClause(toks, cand.choice, lex);
      const total = cand.score + r.score;
      if (!best || total > best.total) best = { ...r, total, choice: cand.choice };
    }
    const clause = best.clause;
    if (sub) { clause.sub = sub.lemma; clause.subEn = sub.en; }
    clauses.push({ conj, clause });
    toks.forEach((t, i) => {
      const a = best.choice[i];
      let role = null;
      for (const it of best.items) {
        if (it.type === 'np' && it.words.some((w) => w.t === t)) role = best.roleOf.get(it);
        if (it.type === 'np' && it.innerGen && it.innerGen.words.some((w) => w.t === t)) role = 'GEN';
        if (it.type === 'pp' && (it.p.t === t || it.np.words.some((w) => w.t === t))) role = 'PP';
        if (it.type === 'pp' && it.np.innerGen && it.np.innerGen.words.some((w) => w.t === t)) role = 'PP';
        if (it.type === 'v' && it.t === t) role = 'V';
      }
      gloss.push({
        form: t.form, gloss: glossOf(a, englishOf), role, lemma: a && a.row ? a.row.word : a && a.lemma,
        pos: a ? a.pos : 'UNK', known: !!(a && a.pos !== 'UNK'),
      });
    });
  }
  return { clauses, punct: s.punct, gloss };
}

// exported for tests
export const __beam = beamSearch;
export const __build = buildClause;
