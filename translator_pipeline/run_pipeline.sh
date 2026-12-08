#!/usr/bin/env bash
# Old Saxon ⇄ English Translator — offline pipeline
# From the Heliand treebank and the dictionary to the data files the Translator page loads.
#
#   cd translator_pipeline          (this folder sits in the app's root, next to src/ and public/)
#   npm install                     (esbuild, used to run the app's own JS modules in Node)
#   ./run_pipeline.sh /path/to/heliand.psd [N_CANDIDATES]
#
# Python ≥ 3.10 with: nltk (+ wordnet, verbnet, gutenberg, brown data), spacy (+ en_core_web_sm),
# scikit-learn, numpy.  Node ≥ 18.
set -euo pipefail
PSD=${1:?usage: ./run_pipeline.sh heliand.psd [N_CANDIDATES]}
N=${2:-100000}
DB=../public/old_saxon.db
OUT=../public/translator
cd "$(dirname "$0")"
mkdir -p data build "$OUT"
B="node_modules/.bin/esbuild --bundle --platform=node --format=esm --log-level=warning"

echo "1/8 Old Saxon grammar from HeliPaD"
python3 pipeline/grammar/extract_grammar.py "$PSD" "$DB" pipeline/grammar/out >/dev/null
cp pipeline/grammar/out/clause_templates.json data/

echo "2/8 Heliand data for the browser"
python3 pipeline/build_runtime_data.py pipeline/grammar/out "$OUT/heliand.json" "$DB"
python3 pipeline/export_rows.py "$DB" data/rows.json

echo "3/8 English corpus statistics (KJV + Brown, spaCy) — skipped if data/cooc.json exists"
[ -f data/cooc.json ] || python3 pipeline/build_cooc.py data/cooc.json

echo "4/8 English glosses, synonyms, selectional preferences, real Heliand clauses"
$B pipeline/export_glosses.mjs --outfile=build/export_glosses.mjs && node build/export_glosses.mjs
python3 pipeline/synonyms.py data/english_index.json data/cooc.json "$OUT/synonyms.json"
python3 pipeline/selpref.py data/cooc.json data/rows_english.json data/selpref.json
python3 pipeline/heliand_roles.py "$PSD" data/helipad_english.json > data/heliand_roles.jsonl

echo "5/8 Generate $N candidate sentence pairs"
$B pipeline/generate.mjs --outfile=build/generate.mjs && node build/generate.mjs "$N" 21 > data/candidates.jsonl

echo "6/8 Score English coherence and filter"
KEEP_REAL=${KEEP_REAL:-0.5} python3 pipeline/score.py data/candidates.jsonl data/heliand_roles.jsonl data/cooc.json data/scored

echo "7/8 Translation memory"
python3 pipeline/build_memory.py data/scored/accepted.jsonl "$OUT/memory.json" data/test_pairs.jsonl "${MEMORY_SIZE:-12000}"

echo "8/8 Evaluate the rule-based translator on held-out pairs"
$B pipeline/evaluate.mjs --outfile=build/evaluate.mjs && node build/evaluate.mjs data/test_pairs.jsonl | tee data/evaluation.txt
