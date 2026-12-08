// HeliPaD lemma → English head (the same englishOf() the Translator uses), for the scorer.
import fs from 'fs';
import { loadEnv } from './env.mjs';
import { englishOf } from '../../src/lib/translator/englishRealizer';
import { rowPos } from '../../src/lib/translator/osLexicon';
const { lex, heliand } = loadEnv();
const out = {};
for (const [h, [id]] of Object.entries(heliand.lemmas)) {
  const row = id != null ? lex.byId.get(id) : null;
  if (row && lex.senses(row).length) out[h] = englishOf(row, row.word);
}
fs.writeFileSync('data/helipad_english.json', JSON.stringify(out));
// dictionary nouns / adjectives → English head (for the selectional-preference proposal model)
const rowsEn = { N: {}, ADJ: {} };
for (const row of lex.rows) {
  const pos = rowPos(row);
  if ((pos === 'N' || pos === 'ADJ') && lex.senses(row).length) rowsEn[pos][row.id] = englishOf(row, row.word);
}
fs.writeFileSync('data/rows_english.json', JSON.stringify(rowsEn));
// every English sense the reverse index knows, by part of speech (for the synonym builder)
const known = { N: new Set(), V: new Set(), ADJ: new Set() };
for (const row of lex.rows) {
  const pos = rowPos(row);
  if (known[pos]) for (const s of lex.senses(row)) known[pos].add(s.toLowerCase());
}
fs.writeFileSync('data/english_index.json', JSON.stringify(Object.fromEntries(Object.entries(known).map(([k, v]) => [k, [...v]]))));
console.log(Object.keys(out).length, 'lemmas glossed');
