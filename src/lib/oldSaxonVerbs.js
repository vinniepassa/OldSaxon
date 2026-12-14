/*
 * Dictionary rows → conjugation specs for the Conjugator.
 *
 * The dictionary gives, for verbs (Tiefenbach labels v-1…v-7, v-I…v-III, ptps, anv are stored in these forms):
 *   pos_code  'st. V.' (strong) | 'sw. V.' (weak) | 'anom. V.' (irregular)
 *   stem_class '1', '1a', '1b' … '6' (strong: ablaut class; weak: class + root type)
 * Class VII (reduplicating) verbs and the preterite-presents carry no part of
 * speech; they are recognised from the gloss “(V.)” and the shape of the word.
 */

import {
  conjugate, splitPrefix, PRETPRES_LEMMAS, ANOMALOUS_LEMMAS, irregularBase,
} from './conjugationEngine';

const ROMAN = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI', 7: 'VII' };

/** Guess the strong class of a verb from its root vowel (used when the dictionary gives none). */
export function guessStrongClass(lemma) {
  const [, bare] = splitPrefix(lemma);
  const stem = bare.replace(/(ian|an|en)$/, '');
  const m = stem.match(/([aeiouāēīōūâêîôûė]{1,2})([^aeiouāēīōūâêîôûė]*)$/);
  if (!m) return null;
  const [, n, coda] = m;
  if (['ê', 'ā', 'ô', 'ō', 'au'].includes(n)) return 'VII';
  if (n === 'a' && /^(ll|ld|lt|nd|ng|nn|lk|nk)/.test(coda)) return 'VII';
  if (n === 'a') return 'VI';
  if (['ī', 'î'].includes(n)) return 'I';
  if (['io', 'eo', 'iu', 'ū', 'û'].includes(n)) return 'II';
  if (['e', 'i', 'ė'].includes(n)) {
    if (/^(ll|rr|mm|nn)$/.test(coda)) return 'III';
    if (coda.length >= 2 && !/^(.)\1$/.test(coda)) return 'III';
    if (/^[lrmn]$/.test(coda)) return 'IV';
    return 'V';
  }
  return null;
}

const ok = (spec, extraNotes = []) => ({ ok: true, spec, notes: extraNotes });
const fail = (reason, prefill) => ({ ok: false, reason, prefill });

/**
 * classifyVerb(row, known) → { ok, spec, notes } | { ok: false, reason, prefill }
 * `known` is a Set of bare verb lemmas (to recognise prefixed verbs).
 */
export function classifyVerb(r, known) {
  const word = r.word;
  const pos = r.pos_code || '';
  const gloss = r.modern_english || (r.target && r.target.modern_english) || '';
  const prefill = { word };
  const looksVerb = /\(V\.\)/.test(gloss) || pos.includes('V.');

  // forms of wesan listed as separate entries
  if (pos.includes('V.') && ['sī', 'sīn', 'sind', 'sint', 'sindun', 'bium', 'biun', 'bist', 'is', 'ist', 'nis', 'nist'].includes(word)) {
    return ok({ type: 'anomalous', lemma: 'wesan' }, [`“${word}” is a form of wesan ‘to be’; the whole paradigm is shown.`]);
  }

  // irregular verbs (and their compounds)
  const [pa, anom] = irregularBase(word, ANOMALOUS_LEMMAS);
  if (anom && (pos === 'anom. V.' || pos === 'st. V.' || (pos === '' && looksVerb))) {
    return ok({ type: 'anomalous', lemma: word, prefix: pa });
  }
  if (word === 'dōan' || word === 'duan' || word === 'dûan') return ok({ type: 'anomalous', lemma: 'dōn' });

  // preterite-presents (no part of speech in the dictionary)
  const [pp, pret] = irregularBase(word, PRETPRES_LEMMAS);
  if (pret && (pos === '' || pos.includes('V.'))) return ok({ type: 'pretpres', lemma: word, prefix: pp });

  if (pos === 'st. V.' || (pos === 'sw. V.' && (r.stem_class || '').startsWith('6')) || (pos === 'anom. V.' && /innan$/.test(word))) {
    const raw = (r.stem_class || '').replace(/[?.\s]/g, '');
    const num = raw.match(/^\d/);
    let cls = num ? ROMAN[num[0]] : null;
    const notes = [];
    if (!cls || pos === 'anom. V.') cls = guessStrongClass(word);
    if (!cls) return fail('The strong class of this verb could not be determined.', { ...prefill, type: 'strong' });
    if ((r.stem_class || '').includes('?')) notes.push('The dictionary marks this class as uncertain.');
    const sub = cls === 'III' ? (raw.endsWith('a') ? 'a' : raw.endsWith('b') ? 'b' : undefined) : undefined;
    const spec = { type: 'strong', lemma: word, cls, sub, known };
    return tryConj(spec, notes, prefill);
  }

  if (pos === 'sw. V.') {
    const raw = (r.stem_class || '').replace(/[?.\s]/g, '');
    let cls = Number(raw[0]) || null;
    if (cls === 3 && !/(hėbbian|hebbian|habbian|habēn|sėggian|seggian|libbian|leven)$/.test(word)) cls = null;
    if (!cls) cls = /[oō]n$/.test(word) ? 2 : /[ie]an$/.test(word) ? 1 : null;
    if (cls === 1 && /[oō]n$/.test(word)) cls = 2;
    if (cls === 2 && /[ie]an$/.test(word)) cls = 1;
    if (!cls) return fail('The weak class of this verb could not be determined.', { ...prefill, type: 'weak' });
    const notes = (r.stem_class || '').includes('?') ? ['The dictionary marks this class as uncertain.'] : [];
    return tryConj({ type: 'weak', lemma: word, cls, known }, notes, prefill);
  }

  if (pos === '' && looksVerb) {
    // class VII verbs and weak verbs without part of speech
    if (/[oō]n$/.test(word)) return tryConj({ type: 'weak', lemma: word, cls: 2, known }, ['Class inferred from the ending -on.'], prefill);
    const cls = guessStrongClass(word);
    if (cls === 'VII') {
      return tryConj({ type: 'strong', lemma: word, cls: 'VII', known },
        ['The dictionary gives no class; identified as a class VII (originally reduplicating) verb from its root vowel.'], prefill);
    }
    if (/[ie]an$/.test(word)) return tryConj({ type: 'weak', lemma: word, cls: 1, known }, ['Class inferred from the ending -ian.'], prefill);
    return fail('The dictionary gives no class for this verb.', { ...prefill, type: 'strong' });
  }

  if (pos.includes('V.')) return fail('This verb type is not supported.', prefill);
  return fail(`${r.pos_full || 'Not a verb'} — not a verb.`, null);
}

function tryConj(spec, notes, prefill) {
  try {
    conjugate(spec);
    return ok(spec, notes);
  } catch (e) {
    return fail(e.message, { ...prefill, type: spec.type, cls: spec.cls });
  }
}

/** Annotate all rows once with `row.verb`. */
export function annotateVerbs(rows) {
  if (rows.verbsAnnotated) return rows;
  const known = new Set();
  for (const r of rows) {
    if (r.word && ((r.pos_code || '').includes('V.') || /\(V\.\)/.test(r.modern_english || ''))) known.add(r.word);
  }
  for (const r of rows) r.verb = r.word ? classifyVerb(r, known) : fail('Empty entry.', null);
  rows.verbsAnnotated = true;
  return rows;
}
