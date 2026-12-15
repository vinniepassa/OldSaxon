/*
 * The language-neutral clause structure shared by every part of the Translator.
 *
 *   Clause = {
 *     verb:     { row, lemma, tense: 'pres'|'pret', mood: 'ind'|'subj'|'imp', person, num, neg },
 *     aux:      null | { kind: 'modal'|'passive'|'perfect', row, lemma }   // finite auxiliary,
 *               the lexical verb in `verb` is then non-finite (infinitive or participle)
 *     sbj, ob1, ob2: NP | null      ob1Case: 'acc'|'gen'
 *     prd:      null | NP | { kind: 'adj', row, lemma }
 *     adjuncts: [ { kind: 'pp', prep, case, np } | { kind: 'adv', lemma, en, neg } | { kind: 'np', np } ]
 *     fronted:  index into adjuncts of a clause-initial adjunct, or -1
 *     sub:      null | conjunction lemma that introduces the clause ('that', 'ef', …)
 *     order:    optional Old Saxon word-order skeleton (from the HeliPaD templates)
 *   }
 *   NP = {
 *     kind: 'noun'|'pron'|'dem'|'adj', row, lemma, case, num, gender, person,
 *     det: null | { kind: 'def'|'dem'|'poss', possPerson, possNum, possGender },
 *     adjs: [ { row, lemma } ], gen: NP | null, wh: bool, proper: bool
 *   }
 *   Sentence = { clauses: [ { conj: null | { lemma, en }, clause } ], punct, notes, leftovers }
 */

// Verbs whose English rendering does not come from the dictionary's first sense.
export const VERB_ENGLISH = {
  wesan: 'be', werthan: 'become', hebbian: 'have', skulan: 'shall', mugan: 'can',
  willian: 'want', 'mōtan': 'may', motan: 'may', kunnan: 'know how', thurvan: 'need', witan: 'know',
  'dōn': 'do', 'gān': 'go', gangan: 'go', 'stān': 'stand', kwethan: 'say', quethan: 'say',
  seggian: 'say', kuman: 'come', sehan: 'see', 'gevan': 'give', 'geƀan': 'give',
};
// Modal auxiliaries: Old Saxon lemma → [English present, English past]
export const MODALS = {
  skulan: ['shall', 'should'], mugan: ['can', 'could'], willian: ['will', 'would'],
  'mōtan': ['may', 'might'], motan: ['may', 'might'], kunnan: ['can', 'could'], thurvan: ['need', 'needed'],
};
export const MODAL_ENGLISH = {
  shall: 'skulan', should: 'skulan', must: 'skulan', can: 'mugan', could: 'mugan', will: 'willian',
  would: 'willian', may: 'mōtan', might: 'mōtan',
};
// English nouns used without article
export const PROPER_ENGLISH = { god: 'God', krist: 'Christ', 'hēliand': 'the Saviour', drohtin: 'the Lord', 'drohtīn': 'the Lord' };
// English verbs that take their dative argument with "to"
export const TO_DATIVE = new Set([
  'say', 'speak', 'come', 'go', 'cry', 'call', 'send', 'bring', 'show', 'pray', 'bow', 'turn', 'answer', 'reply',
  'appear', 'happen', 'belong', 'seem', 'be', 'become', 'listen', 'announce', 'proclaim', 'teach', 'declare',
  'complain', 'bear', 'yield', 'submit',
]);

export function emptyClause() {
  return {
    verb: null, aux: null, sbj: null, ob1: null, ob1Case: 'acc', ob2: null, prd: null,
    adjuncts: [], fronted: -1, sub: null, order: null,
  };
}

// Biblical names: English → the Heliand's spelling (treated as indeclinable proper nouns)
export const NAMES = {
  Peter: 'Petrus', John: 'Johannes', Mary: 'Maria', Jesus: 'Hêliand', Joseph: 'Joseph', Herod: 'Erodes',
  Jerusalem: 'Hierusalem', Galilee: 'Galilealand', Israel: 'Israhel', Rome: 'Rūmuburg', Judas: 'Judas',
  Andrew: 'Andreas', James: 'Jacobus', Thomas: 'Thomas', Zachary: 'Zacharias', Elizabeth: 'Elizabeth',
  Christ: 'Krist', Abraham: 'Abraham', David: 'David', Lazarus: 'Lazarus', Martha: 'Martha', Simon: 'Simon',
  Pilate: 'Pilatus', Satan: 'Satanas', Bethlehem: 'Bethleem', Nazareth: 'Nazareth', Jordan: 'Jordan',
};
