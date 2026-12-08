// Node helpers shared by the pipeline scripts: load dictionary rows + Heliand data like the app does.
import fs from 'fs';
import path from 'path';
import { prepareRows } from '../../src/lib/oldSaxonDb';
import { buildLexicon } from '../../src/lib/translator/osLexicon';

export function loadEnv(root = process.cwd()) {
  const rows = prepareRows(JSON.parse(fs.readFileSync(path.join(root, 'data/rows.json'), 'utf8')));
  const heliand = JSON.parse(fs.readFileSync(path.join(root, '../public/translator/heliand.json'), 'utf8'));
  const t0 = Date.now();
  const lex = buildLexicon(rows, heliand);
  return { rows, heliand, lex, buildMs: Date.now() - t0 };
}
