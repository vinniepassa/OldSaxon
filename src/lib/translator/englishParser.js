/*
 * English → clause structures (for English → Old Saxon).
 *
 * English word order is fixed, so a small deterministic parser is enough for simple sentences:
 *   [fronted adverbials] [subject] [auxiliaries] [not] verb [objects] [predicate] [adverbials]
 * Words are mapped to Old Saxon lemmas through the reverse dictionary index; the choice
 * between several Old Saxon verbs prefers verbs whose Heliand argument frames fit the clause.
 */
import {
  lemmatizeVerb, lemmatizeNoun, ENGLISH_PRONOUNS,
} from './english';
import { emptyClause, MODAL_ENGLISH, NAMES } from './structure';

const DETS = { the: 'def', a: 'indef', an: 'indef', this: 'dem', these: 'dem', that: 'dem', those: 'dem', every: 'indef', some: 'indef' };
const POSS = {
  my: [1, 'sg', null], your: [2, 'sg', null], thy: [2, 'sg', null], his: [3, 'sg', 'm'], her: [3, 'sg', 'f'],
  its: [3, 'sg', 'n'], our: [1, 'pl', null], their: [3, 'pl', null],
};
// English preposition → [Old Saxon preposition, case] (null case: use the corpus majority)
const PREPS = {
  in: ['an', 'dat'], on: ['an', 'dat'], into: ['an', 'acc'], onto: ['an', 'acc'], to: ['te', 'dat'], toward: ['te', 'dat'],
  towards: ['te', 'dat'], with: ['mid', 'dat'], from: ['fan', 'dat'], of: ['fan', 'dat'], among: ['undar', 'dat'],
  under: ['undar', 'dat'], through: ['thurh', 'acc'], after: ['aftar', 'dat'], over: ['obar', 'acc'], above: ['obar', 'dat'],
  before: ['for', 'dat'], by: ['bi', 'dat'], around: ['umbi', 'acc'], about: ['umbi', 'acc'], against: ['with', 'acc'],
  at: ['at', 'dat'], upon: ['uppan', 'dat'], within: ['binnan', 'dat'], until: ['ant', 'acc'], for: ['for', 'dat'],
  without: ['āno', 'acc'],
};
const ADVS = {
  then: 'thō', there: 'thar', here: 'hēr', now: 'nū', again: 'eft', also: 'ōk', always: 'simla', ever: 'io',
  well: 'wel', very: 'swīđo', forever: 'simla', often: 'oft', soon: 'sān', still: 'noh', together: 'samad', out: 'ūt', up: 'up', forth: 'forth', never: 'nio', yet: 'thoh', thence: 'thanan',
};
const CONJ = { and: ['endi', 'and'], but: ['ak', 'but'], or: ['eftho', 'or'] };
const SUBS = { that: 'that', if: 'ef', when: 'thō', because: 'hwand', where: 'thar', as: 'sō', until: 'unthat', while: 'sō' };
const WH = { who: ['m', 'nom'], whom: ['m', 'acc'], what: ['n', null] };
const WH_ADV = { where: 'hwār', how: 'hwō', why: 'hwī' };
const AUX_BE = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being']);
const AUX_HAVE = new Set(['have', 'has', 'had']);
const AUX_DO = new Set(['do', 'does', 'did']);
const PROPER = { god: 'god', christ: 'Krist', lord: null };
const MOTION_VERBS = new Set(['go', 'come', 'run', 'walk', 'travel', 'return', 'flee', 'ride', 'sail', 'climb', 'fall',
  'turn', 'move', 'hasten', 'hurry', 'journey', 'lead', 'enter', 'rise', 'descend', 'ascend', 'wander', 'bring']);
const DATIVE_VERBS = new Set(['give', 'say', 'tell', 'show', 'send', 'bring', 'offer', 'speak', 'grant', 'promise', 'teach',
  'announce', 'answer', 'pay', 'forgive', 'help', 'serve', 'thank', 'lend', 'sell', 'hand', 'yield', 'proclaim']);

export function tokenizeEnglish(text) {
  return text
    .replace(/n't\b/gi, ' not')
    .replace(/'s\b/g, " 's")
    .replace(/’s\b/g, " 's")
    .split(/(\s+|[.,;:!?])/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => ({ form: t, w: t.toLowerCase(), punct: /^[.,;:!?]$/.test(t) }));
}

function verbCandidates(lex, word) {
  const out = [];
  for (const { lemma, form } of lemmatizeVerb(word)) {
    const rows = lex.lookupEnglish(lemma, 'V');
    if (rows.length) out.push({ lemma, form, rows });
  }
  if (!out.length) {
    for (const { lemma, form } of lemmatizeVerb(word)) {
      const r = viaSyn(lex, lemma, 'V');
      if (r) out.push({ lemma: r.syn, form, rows: r.rows, syn: true });
    }
  }
  return out;
}
let SYN = {};
/** English synonyms (WordNet, precomputed) for words missing from the dictionary glosses. */
export function setSynonyms(map) { SYN = map || {}; }
const viaSyn = (lex, w, pos) => {
  for (const s of (SYN[pos] && SYN[pos][w]) || []) {
    const rows = lex.lookupEnglish(s, pos);
    if (rows.length) return { rows, syn: s };
  }
  return null;
};
const nounRows = (lex, w, capitalized = false) => {
  for (const { lemma, num } of lemmatizeNoun(w)) {
    const rows = lex.lookupEnglish(lemma, 'N');
    if (rows.length) return { lemma, num, rows };
  }
  if (capitalized) return null;                       // never guess synonyms for names
  for (const { lemma, num } of lemmatizeNoun(w)) {
    const r = viaSyn(lex, lemma, 'N');
    if (r) return { lemma, num, rows: r.rows, syn: r.syn };
  }
  return null;
};
const adjRows = (lex, w) => {
  const r = lex.lookupEnglish(w, 'ADJ');
  if (r.length) return r;
  const v = viaSyn(lex, w, 'ADJ');
  if (v) return v.rows;
  // cardinal numerals agree with their noun like adjectives ("one man" → ên man)
  return /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|hundred|thousand)$/.test(w)
    ? lex.lookupEnglish(w, 'NUM') : [];
};

/** Parse an English NP starting at i; returns { np, next } or null. */
function parseNP(toks, i, lex, notes) {
  const t = toks[i];
  if (!t || t.punct) return null;
  if (ENGLISH_PRONOUNS[t.w] && !(t.w === 'her' && toks[i + 1] && nounRows(lex, toks[i + 1].w))
    && !(t.w === 'his' || t.w === 'my' || t.w === 'our' || t.w === 'your' || t.w === 'their' || t.w === 'its' || t.w === 'thy')) {
    const p = ENGLISH_PRONOUNS[t.w][0];
    return { np: { kind: 'pron', person: p.person, num: p.num, gender: p.gender || (p.person === 3 && p.num === 'pl' ? 'm' : null), slot: p.slot }, next: i + 1 };
  }
  if (WH[t.w]) {
    return { np: { kind: 'pron', wh: true, person: 3, num: 'sg', gender: WH[t.w][0] }, next: i + 1 };
  }
  let j = i;
  let det = null;
  let indefinite = false;
  if (DETS[toks[j].w] && toks[j + 1] && !toks[j + 1].punct) {
    const d = DETS[toks[j].w];
    if (d === 'indef') indefinite = true;
    else det = { kind: d };
    if (toks[j].w === 'that' || toks[j].w === 'those') det = { kind: 'def' };
    j++;
  } else if (POSS[toks[j].w]) {
    const [pp, pn, pg] = POSS[toks[j].w];
    det = { kind: 'poss', possPerson: pp, possNum: pn, possGender: pg };
    j++;
  }
  const adjs = [];
  let head = null;
  let proper = false;
  while (j < toks.length && !toks[j].punct) {
    const w = toks[j].w;
    if (PREPS[w] || CONJ[w] || AUX_BE.has(w) || AUX_DO.has(w) || AUX_HAVE.has(w) || MODAL_ENGLISH[w] || w === 'not') break;
    const cap = /^[A-Z]/.test(toks[j].form) && (j > 0 || NAMES[toks[j].form]);
    if (cap && NAMES[toks[j].form]) {
      head = { lemma: toks[j].form, num: 'sg', rows: [], raw: NAMES[toks[j].form], name: true };
      proper = true;
      j++;
      break;
    }
    // multi-word dictionary senses: "maternal relative", "fellow countryman", "secret conference"
    let multi = null;
    for (const len of [3, 2]) {
      const span = toks.slice(j, j + len);
      if (span.length < len || span.some((x) => x.punct)) continue;
      const lastForms = lemmatizeNoun(span[len - 1].w);
      for (const { lemma, num } of lastForms) {
        const phrase = [...span.slice(0, -1).map((x) => x.w), lemma].join(' ');
        const rows = lex.lookupEnglish(phrase, 'N');
        if (rows.length) { multi = { head: { lemma: phrase, num, rows }, len }; break; }
      }
      if (multi) break;
    }
    if (multi) {
      head = multi.head;
      j += multi.len;
      break;
    }
    const n = nounRows(lex, w, cap);
    const a = cap ? [] : adjRows(lex, w);
    const nx = toks[j + 1];
    const nextIsNominal = nx && !nx.punct && !PREPS[nx.w] && !CONJ[nx.w] && !AUX_BE.has(nx.w) && !AUX_DO.has(nx.w)
      && !MODAL_ENGLISH[nx.w] && nx.w !== 'not' && nx.w !== "'s"
      && (nounRows(lex, nx.w) || adjRows(lex, nx.w).length || !verbCandidates(lex, nx.w).length)
      && !(verbCandidates(lex, nx.w).length && !nounRows(lex, nx.w));
    // a word that can be a noun, followed by a word that can be a verb, is the head noun ("the god spoke")
    // …unless the word after that is itself a verb ("the good shepherd loves …")
    const nx2 = toks[j + 2];
    const nx2Verb = nx2 && !nx2.punct && (verbCandidates(lex, nx2.w).some((c) => !c.syn) || AUX_BE.has(nx2.w) || AUX_DO.has(nx2.w) || MODAL_ENGLISH[nx2.w]);
    const nextCanBeVerb = nx && !nx.punct && !nx2Verb
      && (verbCandidates(lex, nx.w).length > 0 || AUX_BE.has(nx.w) || AUX_DO.has(nx.w) || MODAL_ENGLISH[nx.w]);
    if (a.length && ((nextIsNominal && !(n && nextCanBeVerb)) || !n)) {
      adjs.push({ row: a[0].row, lemma: a[0].row.word, en: w });
      j++;
      continue;
    }
    if (n) {
      head = n;
      proper = /^[A-Z]/.test(toks[j].form) && j > 0;
      j++;
      break;
    }
    const unknown = !n && !a.length && !verbCandidates(lex, w).length && !DETS[w] && !POSS[w] && !ENGLISH_PRONOUNS[w] && !ADVS[w];
    if (unknown && (det || adjs.length || /^[A-Z]/.test(toks[j].form))) {
      // unknown proper name: keep it as it is
      head = { lemma: toks[j].form, num: 'sg', rows: [], raw: /^[A-Z]/.test(toks[j].form) ? toks[j].form : toks[j].w };
      proper = true;
      j++;
      break;
    }
    break;
  }
  if (!head && !adjs.length) {
    if (det && det.kind === 'dem' && j === i + 1) return { np: { kind: 'dem', det, num: toks[i].w === 'these' || toks[i].w === 'those' ? 'pl' : 'sg', gender: 'n' }, next: i + 1 };
    return null;
  }
  let np;
  if (!head) {
    const last = adjs.pop();
    np = { kind: 'adj', row: last.row, lemma: last.lemma, num: 'sg', gender: 'm', det, adjs, gen: null };
  } else if (head.raw) {
    np = { kind: 'raw', lemma: head.raw, num: 'sg', gender: 'm', det, adjs, gen: null, proper: !det, name: !!head.name };
    if (!head.name) notes.push(`“${head.raw}” is not in the dictionary; it is kept as it is.`);
  } else {
    const row = head.rows[0].row;
    np = {
      // 'people' = liudi, a plural in Old Saxon
      kind: 'noun', row, lemma: row.word, num: head.lemma === 'people' && row.word === 'liud' ? 'pl' : head.num, gender: lex.nounGender(row), det, adjs, gen: null,
      proper: proper || !!PROPER[head.lemma], en: head.lemma,
    };
    if (indefinite) np.indefinite = true;
  }
  // "of NP" → genitive; "NP's NP" → genitive
  if (toks[j] && toks[j].w === 'of' && np.kind !== 'pron') {
    const g = parseNP(toks, j + 1, lex, notes);
    if (g) { np.gen = g.np; j = g.next; }
  }
  if (toks[j] && toks[j].w === "'s") {
    const owned = parseNP(toks, j + 1, lex, notes);
    if (owned) { owned.np.gen = np; return { np: owned.np, next: owned.next }; }
  }
  // "bread and water": coordination of two noun phrases (not of two clauses)
  if (toks[j] && (toks[j].w === 'and' || toks[j].w === 'or') && np.kind !== 'pron') {
    const second = parseNP(toks, j + 1, lex, notes);
    const after = second && toks[second.next];
    const clauseFollows = after && !after.punct && (verbCandidates(lex, after.w).length || AUX_BE.has(after.w)) && !PREPS[after.w];
    if (second && !(clauseFollows && j + 1 === i)) {
      np.coord = { conj: toks[j].w, np: second.np };
      return { np, next: second.next };
    }
  }
  return { np, next: j };
}

/** Parse the verb group at i: returns { verb info, next } or null. */
function parseVerbGroup(toks, i, lex) {
  let j = i;
  let neg = false;
  let tense = null;
  let aux = null;
  let modal = null;
  let doSupport = false;
  let person = null;
  let num = null;
  const take = () => toks[j++];
  const skipNot = () => { while (toks[j] && (toks[j].w === 'not' || toks[j].w === 'never')) { if (toks[j].w === 'never') neg = 'never'; else neg = true; j++; } };
  const t = toks[j];
  if (!t) return null;
  if (MODAL_ENGLISH[t.w]) {
    take();
    modal = t.w;
    tense = ['should', 'could', 'would', 'might'].includes(t.w) ? 'pret' : 'pres';
  } else if (AUX_DO.has(t.w) && toks[j + 1] && !toks[j + 1].punct
    && (toks[j + 1].w === 'not' || verbCandidates(lex, toks[j + 1].w).some((c) => c.form === 'base'))
    && !(toks[j + 1].w !== 'not' && (DETS[toks[j + 1].w] || POSS[toks[j + 1].w] || ENGLISH_PRONOUNS[toks[j + 1].w]))) {
    take();
    doSupport = true;
    tense = t.w === 'did' ? 'pret' : 'pres';
    if (t.w === 'does') { person = 3; num = 'sg'; }
  } else if (AUX_HAVE.has(t.w) && toks[j + 1]) {
    // "has seen" / "had seen": perfect → Old Saxon preterite
    const after = toks[j + 1].w === 'not' ? toks[j + 2] : toks[j + 1];
    if (after && verbCandidates(lex, after.w).some((c) => c.form === 'pp' || c.form === 'past')) {
      take();
      tense = 'pret';
      aux = 'perfect';
    }
  } else if (AUX_BE.has(t.w) && toks[j + 1]) {
    const after = toks[j + 1].w === 'not' ? toks[j + 2] : toks[j + 1];
    const vc = after ? verbCandidates(lex, after.w) : [];
    if (vc.some((c) => c.form === 'pp' || (c.form === 'past' && /ed$|en$/.test(after.w)))) {
      take();
      tense = ['was', 'were'].includes(t.w) ? 'pret' : 'pres';
      aux = 'passive';
      if (t.w === 'am') { person = 1; num = 'sg'; }
    } else if (vc.some((c) => c.form === 'ing')) {
      take();
      tense = ['was', 'were'].includes(t.w) ? 'pret' : 'pres';
      aux = 'progressive';
    }
  }
  skipNot();
  const v = toks[j];
  if (!v || v.punct) {
    if (!modal && !doSupport && AUX_BE.has(t.w)) return null;
    return null;
  }
  // copula "be"
  if (!aux && !modal && !doSupport && AUX_BE.has(v.w)) {
    j++;
    skipNot();
    const past = v.w === 'was' || v.w === 'were';
    return {
      verb: { english: 'be', tense: past ? 'pret' : 'pres', neg, copula: true, person: v.w === 'am' ? 1 : null },
      next: j,
    };
  }
  let cands = verbCandidates(lex, v.w);
  if (!cands.length && toks[j + 1] && !toks[j + 1].punct) {
    // "turns away": only the phrase is in the dictionary
    cands = lemmatizeVerb(v.w).filter(({ lemma }) => lex.lookupEnglish(`${lemma} ${toks[j + 1].w}`, 'V').length)
      .map(({ lemma, form }) => ({ lemma, form, rows: lex.lookupEnglish(`${lemma} ${toks[j + 1].w}`, 'V') }));
  }
  if (!cands.length) return null;
  let pick = cands[0];
  if (aux === 'passive' || aux === 'perfect') pick = cands.find((c) => c.form === 'pp' || c.form === 'past') || pick;
  else if (aux === 'progressive') pick = cands.find((c) => c.form === 'ing') || pick;
  else if (modal || doSupport) pick = cands.find((c) => c.form === 'base') || pick;
  else if (!tense) pick = cands.find((c) => c.form === 'past') || cands.find((c) => c.form === '3sg') || cands.find((c) => c.form === 'base') || pick;
  if (!tense) tense = pick.form === 'past' ? 'pret' : 'pres';
  if (pick.form === '3sg' && !person) { person = 3; num = 'sg'; }
  j++;
  // particle verbs: "take away", "go out"
  let english = pick.lemma;
  if (toks[j] && !toks[j].punct && lex.lookupEnglish(`${pick.lemma} ${toks[j].w}`, 'V').length) {
    english = `${pick.lemma} ${toks[j].w}`;
    j++;
  }
  return {
    verb: { english, tense, neg, modal, aux: aux === 'progressive' ? null : aux, person, num, base: pick.form === 'base' },
    next: j,
  };
}

/** Pick the Old Saxon verb for an English verb, preferring frames that fit the arguments. */
function chooseVerb(lex, english, args) {
  const cands = lex.lookupEnglish(english, 'V');
  if (!cands.length) return null;
  let best = null;
  for (const c of cands.slice(0, 8)) {
    const fr = lex.framesOf(c.row);
    let s = c.score;
    if (fr) {
      const keys = Object.keys(fr).join(' ');
      if (args.ob1 && /OB1/.test(keys)) s += 1.5;
      if (args.ob2 && /OB2/.test(keys)) s += 1.5;
      if (!args.ob1 && /^SBJ$|^SBJ /.test(keys)) s += 0.5;
    }
    if (!best || s > best.s) best = { row: c.row, s };
  }
  return best.row;
}

const COPULA_ROWS = {};
function copulaRow(lex) {
  if (!COPULA_ROWS.wesan) COPULA_ROWS.wesan = lex.rows.find((r) => r.word === 'wesan' && r.verb && r.verb.ok);
  return COPULA_ROWS.wesan;
}
function auxRow(lex, lemma) {
  if (!COPULA_ROWS[lemma]) COPULA_ROWS[lemma] = lex.rows.find((r) => r.word === lemma && r.verb && r.verb.ok);
  return COPULA_ROWS[lemma];
}

function parseClause(toks, lex, notes) {
  const c = emptyClause();
  let i = 0;
  const adjuncts = [];
  const pushAdjunct = (a, fronted) => { adjuncts.push({ ...a, fronted }); };
  let whNP = null;
  let whAdv = null;
  // fronted material
  for (;;) {
    const t = toks[i];
    if (!t) break;
    if (ADVS[t.w] && !(toks[i + 1] && toks[i + 1].w === 'is')) { pushAdjunct({ kind: 'adv', lemma: ADVS[t.w], en: t.w, neg: t.w === 'never' }, true); i++; continue; }
    if (WH_ADV[t.w]) { whAdv = WH_ADV[t.w]; i++; continue; }
    if (PREPS[t.w] && toks[i + 1]) {
      const r = parseNP(toks, i + 1, lex, notes);
      if (r) { pushAdjunct({ kind: 'pp', prep: PREPS[t.w][0], case: PREPS[t.w][1], np: r.np, en: t.w }, true); i = r.next; if (toks[i] && toks[i].w === ',') i++; continue; }
    }
    if (WH[t.w] && toks[i + 1] && (AUX_DO.has(toks[i + 1].w) || MODAL_ENGLISH[toks[i + 1].w])) {
      whNP = { kind: 'pron', wh: true, person: 3, num: 'sg', gender: WH[t.w][0] };
      i++;
      continue;
    }
    break;
  }
  // subject (unless imperative or question inversion)
  let sbj = null;
  let vg = parseVerbGroup(toks, i, lex);
  let imperative = false;
  if (vg && vg.verb.base && !vg.verb.modal && i === 0 && !whNP) imperative = true;
  if (!vg || whNP || whAdv) {
    // inverted question: "did he go", "what did he say", "where is he"
    if (toks[i] && (AUX_DO.has(toks[i].w) || MODAL_ENGLISH[toks[i].w] || AUX_BE.has(toks[i].w)) && (whNP || whAdv)) {
      const auxTok = toks[i];
      const s = parseNP(toks, i + 1, lex, notes);
      if (s) {
        sbj = s.np;
        const rest = [auxTok, ...toks.slice(s.next)];
        vg = parseVerbGroup(rest, 0, lex);
        if (vg) { toks = rest; i = vg.next; }
      }
    } else if (!vg) {
      const s = parseNP(toks, i, lex, notes);
      if (s) {
        sbj = s.np;
        i = s.next;
        vg = parseVerbGroup(toks, i, lex);
        if (vg) i = vg.next;
      }
    }
  } else {
    i = vg.next;
  }
  if (!vg) return null;
  const v = vg.verb;
  // objects and the rest
  const objs = [];
  let prd = null;
  while (i < toks.length) {
    const t = toks[i];
    if (t.punct) { i++; continue; }
    if (ADVS[t.w]) { pushAdjunct({ kind: 'adv', lemma: ADVS[t.w], en: t.w, neg: t.w === 'never' }, false); i++; continue; }
    if (t.w === 'not') { v.neg = true; i++; continue; }
    if (PREPS[t.w]) {
      const r = parseNP(toks, i + 1, lex, notes);
      if (r) {
        if (t.w === 'to' && !objs.some((o) => o.dative) && !v.copula) objs.push({ np: r.np, dative: true, en: t.w });
        else pushAdjunct({ kind: 'pp', prep: PREPS[t.w][0], case: PREPS[t.w][1], np: r.np, en: t.w }, false);
        i = r.next;
        continue;
      }
    }
    const r = parseNP(toks, i, lex, notes);
    if (r) {
      if (v.copula && !prd) prd = r.np;
      else objs.push({ np: r.np });
      i = r.next;
      continue;
    }
    const a = adjRows(lex, t.w);
    if (v.copula && a.length && !prd) { prd = { kind: 'adj', row: a[0].row, lemma: a[0].row.word }; i++; continue; }
    notes.push(`Skipped “${t.form}”: not recognised.`);
    i++;
  }
  // "to NP": an indirect object only with verbs that take a dative in the Heliand (or verbs of giving and saying)
  const toObj = objs.find((o) => o.dative);
  if (toObj && !v.copula) {
    const cands = lex.lookupEnglish(v.english, 'V').slice(0, 3);
    const datOk = DATIVE_VERBS.has(v.english.split(' ')[0])
      || cands.some((c) => { const fr = lex.framesOf(c.row); return fr && Object.entries(fr).some(([k, n]) => /OB2/.test(k) && n >= 3); });
    const motion = MOTION_VERBS.has(v.english.split(' ')[0]) && toObj.np.kind !== 'pron';
    if (!datOk || motion) {
      objs.splice(objs.indexOf(toObj), 1);
      pushAdjunct({ kind: 'pp', prep: 'te', case: 'dat', np: toObj.np, en: 'to' }, false);
    }
  }
  // roles
  const dative = objs.find((o) => o.dative);
  const plain = objs.filter((o) => !o.dative);
  let ob1 = null;
  let ob2 = dative ? dative.np : null;
  if (plain.length >= 2) { ob2 = plain[0].np; ob1 = plain[1].np; } else if (plain.length === 1) ob1 = plain[0].np;
  if (whNP) { if (ob1) ob2 = ob2 || ob1; ob1 = whNP; }
  if (v.copula) {
    c.verb = { row: copulaRow(lex), lemma: 'wesan', tense: v.tense, mood: 'ind', neg: !!v.neg };
    c.prd = prd && prd.kind === 'adj' ? prd : prd;
  } else {
    if (v.aux === 'passive') {
      // English passive: the English subject is the patient; Old Saxon: werthan + participle, same subject
      c.aux = { kind: 'passive', row: auxRow(lex, 'werthan'), lemma: 'werthan' };
    }
    const row = chooseVerb(lex, v.english, { ob1, ob2 });
    if (!row) { notes.push(`No Old Saxon verb found for “${v.english}”.`); return null; }
    c.verb = { row, lemma: row.word, tense: v.tense, mood: imperative ? 'imp' : 'ind', neg: !!v.neg };
    if (v.modal) {
      const ml = MODAL_ENGLISH[v.modal];
      if (v.modal === 'will' || v.modal === 'would') {
        notes.push(`“${v.modal}”: Old Saxon uses the ${v.modal === 'will' ? 'present' : 'preterite'} tense for this.`);
        if (v.modal === 'would') c.verb.mood = 'subj';
      } else {
        c.aux = { kind: 'modal', row: auxRow(lex, ml === 'mōtan' ? 'mōtan' : ml), lemma: ml };
        if (!c.aux.row) c.aux = null;
      }
    }
    if (ob1 && ob1.kind === 'pron' && ob1.case === undefined) ob1.case = 'acc';
    // genitive-object verbs in the Heliand take the object in the genitive
    const fr = lex.framesOf(row);
    if (fr && ob1 && !/OB1:acc/.test(Object.keys(fr).join(' ')) && /OB1:gen/.test(Object.keys(fr).join(' '))) c.ob1Case = 'gen';
  }
  if (v.neg === 'never') { c.verb.neg = false; adjuncts.push({ kind: 'adv', lemma: 'nio', en: 'never', neg: true }); }
  if (imperative) { c.verb.person = 2; c.verb.num = 'sg'; }
  c.sbj = sbj;
  c.ob1 = ob1;
  c.ob2 = ob2;
  if (whAdv) adjuncts.unshift({ kind: 'adv', lemma: whAdv, wh: true, fronted: true });
  c.adjuncts = adjuncts.map(({ fronted, ...a }) => a);
  c.fronted = adjuncts.findIndex((a) => a.fronted);
  if (whNP && c.fronted < 0) c.whFirst = true;
  return c;
}

/** Split an English sentence into clauses at conjunctions and subordinators. */
function splitClauses(toks, lex) {
  const hasVerb = (ts) => ts.some((t) => !t.punct && (verbCandidates(lex, t.w).length || AUX_BE.has(t.w) || MODAL_ENGLISH[t.w]));
  const parts = [];
  let cur = [];
  let link = null;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const isLink = CONJ[t.w] || (SUBS[t.w] && (t.w !== 'that' || !(toks[i + 1] && (nounRows(lex, toks[i + 1].w) || adjRows(lex, toks[i + 1].w).length))));
    if (isLink && cur.length && hasVerb(cur) && hasVerb(toks.slice(i + 1))) {
      parts.push({ toks: cur, link });
      link = t.w;
      cur = [];
      continue;
    }
    if (t.w === ',' ) continue;
    cur.push(t);
  }
  parts.push({ toks: cur, link });
  return parts;
}

export function parseEnglish(text, lex) {
  const out = [];
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim());
  for (const sText of sentences) {
    const notes = [];
    const toks = tokenizeEnglish(sText);
    const punct = (toks.length && toks[toks.length - 1].punct && toks[toks.length - 1].form) || '.';
    const body = toks.filter((t) => !/^[.!?;:]$/.test(t.form));
    const clauses = [];
    let lastSubject = null;
    for (const part of splitClauses(body, lex)) {
      const c = parseClause(part.toks, lex, notes);
      if (!c) { notes.push(`Could not analyse “${part.toks.map((t) => t.form).join(' ')}”.`); continue; }
      if (!c.sbj && c.verb.mood !== 'imp' && lastSubject && part.link && CONJ[part.link]) c.verb.person = lastSubject.person || 3;
      if (c.sbj) lastSubject = c.sbj;
      let conj = null;
      if (part.link && CONJ[part.link]) conj = { lemma: CONJ[part.link][0], en: CONJ[part.link][1] };
      else if (part.link && SUBS[part.link]) c.sub = SUBS[part.link];
      clauses.push({ conj, clause: c });
    }
    out.push({ clauses, punct, notes });
  }
  return out;
}
