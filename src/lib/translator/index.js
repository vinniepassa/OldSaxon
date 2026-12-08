/*
 * Old Saxon ⇄ English Translator — public API.
 *
 *   const t = createTranslator({ rows, heliand, memory });
 *   t.osToEn('Thō sprak thē godes sunu.')   → { output, sentences: [...] }
 *   t.enToOs('The king saw the man.')        → { output, sentences: [...] }
 *
 * rows     prepared dictionary rows (loadDictionary())
 * heliand  public/translator/heliand.json   (attested forms, verb frames, preposition cases)
 * memory   public/translator/memory.json    (the filtered parallel corpus; optional)
 * synonyms public/translator/synonyms.json  (WordNet fallbacks for English words missing from the glosses; optional)
 *
 * Each sentence result: { input, output, source: 'memory'|'grammar', gloss: [...], notes: [...], similar: [...] }
 */
import { buildLexicon, normKey } from './osLexicon';
import { parseOs } from './osParser';
import { realizeSentence, englishOf } from './englishRealizer';
import { parseEnglish, setSynonyms } from './englishParser';
import { osSentence, osNP } from './osRealizer';

const enKey = (s) => s.toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim();
const osKey = (s) => normKey(s).replace(/[^\p{L} ]/gu, ' ').replace(/\s+/g, ' ').trim();

export class TranslationMemory {
  constructor(pairs = []) {
    this.pairs = pairs; // [os, en, score]
    this.byOs = new Map();
    this.byEn = new Map();
    this.wordsOs = new Map();
    this.wordsEn = new Map();
    pairs.forEach((p, i) => {
      this.byOs.set(osKey(p[0]), i);
      this.byEn.set(enKey(p[1]), i);
      for (const w of new Set(osKey(p[0]).split(' '))) (this.wordsOs.get(w) || this.wordsOs.set(w, []).get(w)).push(i);
      for (const w of new Set(enKey(p[1]).split(' '))) (this.wordsEn.get(w) || this.wordsEn.set(w, []).get(w)).push(i);
    });
  }

  exact(text, dir) {
    const i = dir === 'os' ? this.byOs.get(osKey(text)) : this.byEn.get(enKey(text));
    return i == null ? null : this.pairs[i];
  }

  /** Pairs sharing the most (rare) words with the input. */
  similar(text, dir, k = 3) {
    const key = dir === 'os' ? osKey(text) : enKey(text);
    const index = dir === 'os' ? this.wordsOs : this.wordsEn;
    const STOP = new Set(['the', 'a', 'an', 'he', 'she', 'it', 'they', 'to', 'of', 'and', 'not', 'did', 'does', 'his', 'her', 'their',
      'the', 'thi', 'that', 'thiu', 'thea', 'themu', 'them', 'he', 'hie', 'sia', 'ni', 'endi']);
    const score = new Map();
    for (const w of new Set(key.split(' '))) {
      if (STOP.has(w)) continue;
      const list = index.get(w) || [];
      if (list.length > 2000) continue;
      const idf = Math.log(1 + this.pairs.length / (1 + list.length));
      for (const i of list) score.set(i, (score.get(i) || 0) + idf);
    }
    return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([i]) => this.pairs[i]);
  }
}

export function createTranslator({ rows, heliand, memory = [], synonyms = null }) {
  const lex = buildLexicon(rows, heliand);
  setSynonyms(synonyms);
  const tm = new TranslationMemory(memory);

  function osToEn(text) {
    const sentences = [];
    for (const s of parseOs(text, lex, { englishOf })) {
      const input = s.gloss.map((g) => g.form).join(' ');
      const hit = tm.exact(input, 'os');
      const output = hit ? hit[1] : realizeSentence(s, {});
      sentences.push({
        input,
        output,
        source: hit ? 'memory' : 'grammar',
        gloss: s.gloss,
        notes: s.gloss.filter((g) => !g.known).map((g) => `“${g.form}” is not a known Old Saxon form.`),
        similar: tm.similar(input, 'os'),
        structure: s,
      });
    }
    return { output: sentences.map((s) => s.output).join(' '), sentences };
  }

  function enToOs(text) {
    const sentences = [];
    for (const s of parseEnglish(text, lex)) {
      const input = text;
      if (!s.clauses.length) {
        sentences.push({ input, output: '', source: 'grammar', gloss: [], notes: s.notes, similar: tm.similar(text, 'en') });
        continue;
      }
      const output = osSentence(s, lex, { lenient: true }) || '';
      const hit = tm.exact(realizeSentence(s, {}), 'en');
      sentences.push({
        input,
        output: hit && !s.notes.length ? hit[0] : output,
        source: hit ? 'memory' : 'grammar',
        gloss: glossClauses(s),
        notes: s.notes,
        similar: tm.similar(text, 'en'),
        structure: s,
      });
    }
    return { output: sentences.map((s) => s.output).join(' '), sentences };
  }

  /** Word-by-word view for EN→OS output: each constituent with its Old Saxon form. */
  function glossClauses(s) {
    const out = [];
    for (const { clause: c } of s.clauses) {
      const add = (role, np) => {
        if (!np) return;
        const w = osNP({ ...np, case: np.case || caseOf(role, c) }, lex);
        out.push({ role, form: w ? w.join(' ') : '?', gloss: np.kind === 'pron' ? 'pronoun' : englishOf(np.row, np.lemma) });
      };
      add('SBJ', c.sbj);
      if (c.verb && c.verb.row) out.push({ role: 'V', form: c.verb.row.word, gloss: englishOf(c.verb.row) });
      add('OB2', c.ob2);
      add('OB1', c.ob1);
    }
    return out;
  }

  return { lex, memory: tm, osToEn, enToOs };
}

function caseOf(role, c) {
  return role === 'SBJ' ? 'nom' : role === 'OB2' ? 'dat' : role === 'OB1' ? c.ob1Case || 'acc' : 'nom';
}
