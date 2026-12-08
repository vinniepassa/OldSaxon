/*
 * English morphology for the Translator: inflection and lemmatisation.
 *
 *   inflectVerb('see', 'past')  → 'saw'        forms: base | 3sg | past | pp | ing
 *   pluralize('man')            → 'men'
 *   lemmatizeVerb('saw')        → [{ lemma: 'see', form: 'past' }, …]
 *   lemmatizeNoun('men')        → [{ lemma: 'man', num: 'pl' }]
 */

// base past participle (participle omitted when equal to past)
const IRREGULAR_VERBS = `
arise arose arisen|awake awoke awoken|be was been|bear bore borne|beat beat beaten|become became become|
befall befell befallen|beget begat begotten|begin began begun|behold beheld|bend bent|beseech besought|
bet bet|bid bade bidden|bind bound|bite bit bitten|bleed bled|blow blew blown|break broke broken|
breed bred|bring brought|build built|burn burnt|burst burst|buy bought|cast cast|catch caught|
choose chose chosen|cleave clove cloven|cling clung|come came come|cost cost|creep crept|cut cut|
deal dealt|dig dug|do did done|draw drew drawn|dream dreamt|drink drank drunk|drive drove driven|
dwell dwelt|eat ate eaten|fall fell fallen|feed fed|feel felt|fight fought|find found|flee fled|
fling flung|fly flew flown|forbid forbade forbidden|forget forgot forgotten|forgive forgave forgiven|
forsake forsook forsaken|freeze froze frozen|get got gotten|give gave given|go went gone|grind ground|
grow grew grown|hang hung|have had|hear heard|hew hewed hewn|hide hid hidden|hit hit|hold held|
hurt hurt|keep kept|kneel knelt|know knew known|lay laid|lead led|lean leant|leap leapt|learn learnt|
leave left|lend lent|let let|lie lay lain|light lit|lose lost|make made|mean meant|meet met|mow mowed mown|
pay paid|put put|quit quit|read read|rend rent|rid rid|ride rode ridden|ring rang rung|rise rose risen|
run ran run|saw sawed sawn|say said|see saw seen|seek sought|sell sold|send sent|set set|sew sewed sewn|
shake shook shaken|shed shed|shine shone|shoot shot|show showed shown|shrink shrank shrunk|shut shut|
sing sang sung|sink sank sunk|sit sat|slay slew slain|sleep slept|slide slid|sling slung|smite smote smitten|
sow sowed sown|speak spoke spoken|speed sped|spend spent|spill spilt|spin spun|spit spat|split split|
spread spread|spring sprang sprung|stand stood|steal stole stolen|stick stuck|sting stung|stink stank stunk|
stride strode stridden|strike struck|strive strove striven|swear swore sworn|sweep swept|swell swelled swollen|
swim swam swum|swing swung|take took taken|teach taught|tear tore torn|tell told|think thought|thrive throve thriven|
throw threw thrown|thrust thrust|tread trod trodden|understand understood|wake woke woken|wear wore worn|
weave wove woven|weep wept|win won|wind wound|withdraw withdrew withdrawn|withhold withheld|wring wrung|
write wrote written|shall should|can could|may might|will would|must must|forbear forbore forborne|
undertake undertook undertaken|overcome overcame overcome|uphold upheld|foresee foresaw foreseen|
mistake mistook mistaken|bless blessed|dare dared`;

const PAST = new Map();
const PP = new Map();
const PAST_REV = new Map(); // form → [lemma, form]
for (const item of IRREGULAR_VERBS.replace(/\s*\n\s*/g, '').split('|')) {
  const [base, past, pp = past] = item.trim().split(/\s+/);
  PAST.set(base, past);
  PP.set(base, pp);
}
for (const [base, past] of PAST) {
  if (!PAST_REV.has(past)) PAST_REV.set(past, []);
  PAST_REV.get(past).push([base, 'past']);
  const pp = PP.get(base);
  if (pp !== past) {
    if (!PAST_REV.has(pp)) PAST_REV.set(pp, []);
    PAST_REV.get(pp).push([base, 'pp']);
  }
}

const VOWEL = /[aeiou]/;
// double the final consonant: stop → stopped (stressed CVC, short words only)
function doubles(v) {
  return /^[^aeiou]*[aeiou][bdgklmnprt]$/.test(v) && v.length <= 4 && !/w$|x$|y$/.test(v);
}

function regularPast(v) {
  if (v.endsWith('e')) return `${v}d`;
  if (/[^aeiou]y$/.test(v)) return `${v.slice(0, -1)}ied`;
  if (doubles(v)) return `${v}${v.slice(-1)}ed`;
  return `${v}ed`;
}

function thirdSingular(v) {
  if (v === 'have') return 'has';
  if (v === 'be') return 'is';
  if (v === 'do') return 'does';
  if (v === 'go') return 'goes';
  if (['shall', 'can', 'may', 'will', 'must'].includes(v)) return v;
  if (/(s|sh|ch|x|z|o)$/.test(v)) return `${v}es`;
  if (/[^aeiou]y$/.test(v)) return `${v.slice(0, -1)}ies`;
  return `${v}s`;
}

function ingForm(v) {
  if (v === 'be') return 'being';
  if (/ie$/.test(v)) return `${v.slice(0, -2)}ying`;
  if (/[^e]e$/.test(v) && v.length > 2) return `${v.slice(0, -1)}ing`;
  if (doubles(v)) return `${v}${v.slice(-1)}ing`;
  return `${v}ing`;
}

/** Inflect a verb lemma, which may be a phrase ("be able", "take away"): only the first word changes. */
export function inflectVerb(lemma, form) {
  const [head, ...rest] = lemma.split(' ');
  let out;
  switch (form) {
    case 'past': out = PAST.get(head) || regularPast(head); break;
    case 'pp': out = PP.get(head) || regularPast(head); break;
    case '3sg': out = thirdSingular(head); break;
    case 'ing': out = ingForm(head); break;
    default: out = head;
  }
  return [out, ...rest].join(' ');
}

/** "be" is special: agreement in person and number, also in the past. */
export function beForm(tense, person, num) {
  if (tense === 'past') return num === 'sg' && person !== 2 ? 'was' : 'were';
  if (num === 'sg' && person === 1) return 'am';
  if (num === 'sg' && person === 3) return 'is';
  return 'are';
}

const IRREGULAR_PLURALS = {
  man: 'men', woman: 'women', child: 'children', foot: 'feet', tooth: 'teeth', goose: 'geese', mouse: 'mice',
  ox: 'oxen', lamb: 'lambs', brother: 'brothers', sheep: 'sheep', deer: 'deer', fish: 'fish', swine: 'swine', people: 'people',
  folk: 'folk', gallows: 'gallows', means: 'means', tidings: 'tidings', alms: 'alms', clothes: 'clothes', thief: 'thieves', wife: 'wives', knife: 'knives', life: 'lives', leaf: 'leaves', loaf: 'loaves',
  wolf: 'wolves', calf: 'calves', half: 'halves', self: 'selves', shelf: 'shelves', youth: 'youths',
  kindred: 'kindred', cattle: 'cattle', money: 'money', gold: 'gold', silver: 'silver', bread: 'bread',
  wine: 'wine', water: 'water', light: 'lights', news: 'news', staff: 'staves', ruler: 'rulers',
};
const PLURAL_REV = Object.fromEntries(Object.entries(IRREGULAR_PLURALS).map(([s, p]) => [p, s]));

/** Pluralize a noun or noun phrase ("son of god" → "sons of god", "wise man" → "wise men"). */
export function pluralize(noun) {
  const ofIdx = noun.indexOf(' of ');
  if (ofIdx > 0) return `${pluralize(noun.slice(0, ofIdx))}${noun.slice(ofIdx)}`;
  const parts = noun.split(' ');
  const last = parts.pop();
  let p;
  if (IRREGULAR_PLURALS[last]) p = IRREGULAR_PLURALS[last];
  else if (/[^su]s$/.test(last) && last.length > 3 && !/(ness|ss|us|is|os)$/.test(last)) p = last; // already plural
  else if (/(s|sh|ch|x|z)$/.test(last)) p = `${last}es`;
  else if (/[^aeiou]y$/.test(last)) p = `${last.slice(0, -1)}ies`;
  else p = `${last}s`;
  return [...parts, p].join(' ');
}

/** Candidate lemmas for an English verb form. */
export function lemmatizeVerb(word) {
  const w = word.toLowerCase();
  const out = [];
  const add = (lemma, form) => { if (!out.some((o) => o.lemma === lemma && o.form === form)) out.push({ lemma, form }); };
  for (const [lemma, form] of PAST_REV.get(w) || []) add(lemma, form === 'past' && PP.get(lemma) === w ? 'past' : form);
  const BE = { am: 'pres', is: 'pres', are: 'pres', was: 'past', were: 'past', been: 'pp', being: 'ing', be: 'base' };
  if (BE[w]) add('be', BE[w]);
  if (w === 'has') add('have', '3sg');
  if (w === 'does') add('do', '3sg');
  if (w === 'goes') add('go', '3sg');
  add(w, 'base');
  if (w.endsWith('ies')) add(`${w.slice(0, -3)}y`, '3sg');
  if (w.endsWith('es')) { add(w.slice(0, -2), '3sg'); add(w.slice(0, -1), '3sg'); }
  if (w.endsWith('s') && !w.endsWith('ss')) add(w.slice(0, -1), '3sg');
  if (w.endsWith('ied')) add(`${w.slice(0, -3)}y`, 'past');
  if (w.endsWith('ed')) {
    add(w.slice(0, -2), 'past');
    add(w.slice(0, -1), 'past');
    if (/(.)\1ed$/.test(w)) add(w.slice(0, -3), 'past');
  }
  if (w.endsWith('ing')) {
    add(w.slice(0, -3), 'ing');
    add(`${w.slice(0, -3)}e`, 'ing');
    if (/(.)\1ing$/.test(w)) add(w.slice(0, -4), 'ing');
  }
  return out;
}

/** Candidate lemmas for an English noun form. */
export function lemmatizeNoun(word) {
  const w = word.toLowerCase();
  const out = [{ lemma: w, num: 'sg' }];
  if (PLURAL_REV[w]) out.unshift({ lemma: PLURAL_REV[w], num: 'pl' });
  if (w.endsWith('ies')) out.push({ lemma: `${w.slice(0, -3)}y`, num: 'pl' });
  if (w.endsWith('ves')) out.push({ lemma: `${w.slice(0, -3)}f`, num: 'pl' }, { lemma: `${w.slice(0, -3)}fe`, num: 'pl' });
  if (/(s|sh|ch|x|z)es$/.test(w)) out.push({ lemma: w.slice(0, -2), num: 'pl' });
  if (w.endsWith('s') && !w.endsWith('ss')) out.push({ lemma: w.slice(0, -1), num: 'pl' });
  return out;
}

export function indefiniteArticle(word) {
  if (/^(hour|honou?r|heir)/i.test(word)) return 'an';
  if (/^(one|uni|use|eu|u[bcfgklmnprst][aeiou])/i.test(word)) return 'a';
  return VOWEL.test(word[0] || '') ? 'an' : 'a';
}

export function capitalize(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** English personal pronouns: PRONOUNS[case][person][num][gender]. */
const PRON = {
  1: { sg: ['I', 'me', 'my', 'mine'], du: ['we two', 'us two', 'our', 'ours'], pl: ['we', 'us', 'our', 'ours'] },
  2: { sg: ['you', 'you', 'your', 'yours'], du: ['you two', 'you two', 'your', 'yours'], pl: ['you', 'you', 'your', 'yours'] },
  3: {
    m: ['he', 'him', 'his', 'his'], n: ['it', 'it', 'its', 'its'], f: ['she', 'her', 'her', 'hers'],
    pl: ['they', 'them', 'their', 'theirs'],
  },
};
const SLOT = { subj: 0, obj: 1, poss: 2, posspro: 3 };

export function englishPronoun(person, num, gender, slot) {
  const i = SLOT[slot];
  if (person === 3) {
    if (num === 'sg') return PRON[3][gender || 'm'][i];
    return PRON[3].pl[i];
  }
  return PRON[person][num][i];
}

/** Reverse lookup: English pronoun → { person, num, gender, slot }. */
export const ENGLISH_PRONOUNS = (() => {
  const out = {};
  const add = (w, v) => { (out[w] = out[w] || []).push(v); };
  for (const slot of Object.keys(SLOT)) {
    for (const person of [1, 2]) {
      for (const num of ['sg', 'pl']) add(englishPronoun(person, num, null, slot).toLowerCase(), { person, num, gender: null, slot });
    }
    for (const g of ['m', 'n', 'f']) add(englishPronoun(3, 'sg', g, slot), { person: 3, num: 'sg', gender: g, slot });
    add(englishPronoun(3, 'pl', null, slot), { person: 3, num: 'pl', gender: null, slot });
  }
  add('thou', { person: 2, num: 'sg', gender: null, slot: 'subj' });
  add('thee', { person: 2, num: 'sg', gender: null, slot: 'obj' });
  add('thy', { person: 2, num: 'sg', gender: null, slot: 'poss' });
  add('thine', { person: 2, num: 'sg', gender: null, slot: 'poss' });
  add('ye', { person: 2, num: 'pl', gender: null, slot: 'subj' });
  return out;
})();
