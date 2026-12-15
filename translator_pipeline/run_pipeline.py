"""Old Saxon ⇄ English Translator — offline pipeline (Windows, macOS, Linux).

Run from the translator_pipeline folder, which sits in the app root next to src/ and public/:

    python run_pipeline.py C:\\path\\to\\heliand.psd                 (Heliand data, learned senses, Heliand memory, evaluation)
    python run_pipeline.py C:\\path\\to\\heliand.psd --kone C:\\path\\to\\Heliand_Koene.html
    python run_pipeline.py C:\\path\\to\\heliand.psd --synthetic --batches 10

What it builds (public/translator/)
  heliand.json   forms, verb frames, preposition cases and proper names of the Heliand (HeliPaD)
  senses.json    the English that fits each Old Saxon word in the Heliand, learned from the aligned translation
  memory.json    all 3,549 Heliand sentences with their English translation (data/kone/english.json)

The aligned translation lives in data/kone/: aligned.json (HeliPaD sentences ↔ Köne half-lines) and english.json
(the English of every sentence, keyed by HeliPaD id). --kone rebuilds aligned.json from Köne's German text
(only needed if the treebank changes). Every 10th sentence is held out from the learning and used for the
evaluation (data/kone/evaluation.txt).

Options
  --kone FILE      Köne 1855 HTML: rebuild data/kone/aligned.json from it
  --skip-setup     skip step 1 (grammar, Heliand data, dictionary rows) when it was already built
  --synthetic      also run the old generator (corpus statistics, synonyms, candidates, filter); its sentences are
                   NOT put into the memory any more, but synonyms.json is rebuilt
  --n, --batches, --first-seed, --keep-real, --keep-scored   generator settings (only with --synthetic)
"""
import argparse
import glob
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join('..', 'public', 'old_saxon_tiefenbach.db')
OUT = os.path.join('..', 'public', 'translator')
PY = sys.executable
ENV = dict(os.environ, PYTHONUTF8='1', PYTHONIOENCODING='utf-8')   # UTF-8 everywhere, also on Windows


def run(args, stdout=None, env=None):
    print('   $', ' '.join(str(a) for a in args), flush=True)
    r = subprocess.run([str(a) for a in args], stdout=stdout, env=env or ENV, cwd=HERE)
    if r.returncode:
        sys.exit(f'Step failed (exit code {r.returncode}).')


def bundle(name):
    """Bundle a pipeline .mjs (it imports the app's own src/lib modules) into build/ with esbuild."""
    if not os.path.isdir(os.path.join(HERE, 'node_modules', 'esbuild')):
        sys.exit('esbuild is missing: run "npm install" in the translator_pipeline folder first.')
    run(['node', 'pipeline/bundle.mjs', name])          # name may include a sub-folder: kone/normalize


def to_file(path, args):
    with open(os.path.join(HERE, path), 'w', encoding='utf-8') as f:
        run(args, stdout=f)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('psd', help='path to heliand.psd')
    ap.add_argument('--kone', help="Köne 1855 HTML (rebuilds data/kone/aligned.json)")
    ap.add_argument('--skip-setup', action='store_true')
    ap.add_argument('--synthetic', action='store_true')
    ap.add_argument('--n', type=int, default=100000)
    ap.add_argument('--batches', type=int, default=1)
    ap.add_argument('--first-seed', type=int, default=21)
    ap.add_argument('--keep-real', type=float, default=0.5)
    ap.add_argument('--keep-scored', action='store_true')
    a = ap.parse_args()
    psd = os.path.abspath(a.psd)
    if not os.path.exists(psd):
        sys.exit(f'heliand.psd not found: {psd}')
    if not os.path.exists(os.path.join(HERE, DB)):
        sys.exit(f'old_saxon_tiefenbach.db not found at {os.path.abspath(os.path.join(HERE, DB))}')
    for d in ('data', 'data/kone', 'build', 'build/kone', 'data/batches', OUT):
        os.makedirs(os.path.join(HERE, d), exist_ok=True)
    for need in ('data/kone/english.json',):
        if not os.path.exists(os.path.join(HERE, need)):
            sys.exit(f'{need} is missing (it comes with the pipeline package).')

    if a.kone:
        print('0. Köne German text → verse lines → aligned with the HeliPaD sentences', flush=True)
        run([PY, 'pipeline/kone/parse_kone.py', os.path.abspath(a.kone), 'data/kone/kone_lines.json'], stdout=subprocess.DEVNULL)
        run([PY, 'pipeline/kone/align.py', psd, 'data/kone/kone_lines.json', 'data/kone/aligned.json'])

    if not a.skip_setup:
        print('1/4 Old Saxon grammar from HeliPaD, Heliand names, Heliand data for the browser', flush=True)
        run([PY, 'pipeline/grammar/extract_grammar.py', psd, DB, 'pipeline/grammar/out'], stdout=subprocess.DEVNULL)
        shutil.copy(os.path.join(HERE, 'pipeline/grammar/out/clause_templates.json'), os.path.join(HERE, 'data'))
        run([PY, 'pipeline/kone/build_names.py', 'data/kone/aligned.json', 'data/kone/english.json', 'data/kone/names.json'],
            stdout=subprocess.DEVNULL)
        run([PY, 'pipeline/build_runtime_data.py', 'pipeline/grammar/out', f'{OUT}/heliand.json', DB, 'data/kone/names.json'])
        run([PY, 'pipeline/export_rows.py', DB, 'data/rows.json'])

    if a.synthetic:
        synthetic(a, psd)
    elif not os.path.exists(os.path.join(HERE, OUT, 'synonyms.json')):
        sys.exit('public/translator/synonyms.json is missing: run once with --synthetic.')

    print('2/4 Heliand sentences in Tiefenbach spelling (paradigm-based normalisation)', flush=True)
    for name in ('kone/normalize', 'kone/learn_senses', 'kone/eval_heliand'):
        bundle(name)
    run(['node', 'build/kone/normalize.mjs', 'data/kone/aligned.json', 'data/kone/normalized.json'])

    print('3/4 Learned senses + translation memory', flush=True)
    run(['node', 'build/kone/learn_senses.mjs', 'data/kone/normalized.json', 'data/kone/english.json', f'{OUT}/senses.json'])
    run([PY, 'pipeline/kone/build_heliand_memory.py', 'data/kone/normalized.json', 'data/kone/english.json', f'{OUT}/memory.json'])

    print('4/4 Evaluation on the held-out Heliand sentences (every 10th; memory switched off)', flush=True)
    to_file('data/kone/evaluation.txt', ['node', 'build/kone/eval_heliand.mjs', 'data/kone/normalized.json',
                                         'data/kone/english.json', 'test', 'data/kone/evaluation_sentences.tsv'])
    with open(os.path.join(HERE, 'data/kone/evaluation.txt'), encoding='utf-8') as f:
        print('   ' + f.read().strip())
    print('Done. Commit public/translator/ (heliand.json, senses.json, memory.json) and push to redeploy.')


def synthetic(a, psd):
    """The earlier generate-and-filter pipeline (kept for synonyms.json and for experiments)."""
    print('S1 English corpus statistics (KJV + Brown with spaCy, 5–20 min; skipped if data/cooc.json exists)', flush=True)
    if not os.path.exists(os.path.join(HERE, 'data/cooc.json')):
        run([PY, 'pipeline/build_cooc.py', 'data/cooc.json'])
    print('S2 Glosses, synonyms, selectional preferences, real Heliand clauses', flush=True)
    bundle('export_glosses')
    run(['node', 'build/export_glosses.mjs'])
    run([PY, 'pipeline/synonyms.py', 'data/english_index.json', 'data/cooc.json', f'{OUT}/synonyms.json'])
    run([PY, 'pipeline/selpref.py', 'data/cooc.json', 'data/rows_english.json', 'data/selpref.json'])
    to_file('data/heliand_roles.jsonl', [PY, 'pipeline/heliand_roles.py', psd, 'data/helipad_english.json'])
    bundle('generate')
    env = dict(ENV, KEEP_REAL=str(a.keep_real))
    for k in range(a.batches):
        seed = a.first_seed + k
        print(f'S3 Batch {k + 1}/{a.batches} (seed {seed}): generate {a.n:,} candidates, score, filter', flush=True)
        cand = f'data/cand_{seed}.jsonl'
        to_file(cand, ['node', 'build/generate.mjs', a.n, seed])
        outdir = f'data/scored_{seed}'
        run([PY, 'pipeline/score.py', cand, 'data/heliand_roles.jsonl', 'data/cooc.json', outdir], env=env)
        shutil.copy(os.path.join(HERE, outdir, 'accepted.jsonl'), os.path.join(HERE, f'data/batches/accepted_{seed}.jsonl'))
        os.remove(os.path.join(HERE, cand))
        if not a.keep_scored:
            shutil.rmtree(os.path.join(HERE, outdir))
    print('   accepted synthetic pairs are in data/batches/ (not used by the app)', flush=True)


if __name__ == '__main__':
    main()
