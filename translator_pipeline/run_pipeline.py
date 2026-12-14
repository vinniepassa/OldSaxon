"""Old Saxon ⇄ English Translator — offline pipeline (Windows, macOS, Linux).

Run from the translator_pipeline folder, which sits in the app root next to src/ and public/:

    python run_pipeline.py C:\\path\\to\\heliand.psd
    python run_pipeline.py C:\\path\\to\\heliand.psd --batches 10 --memory 30000
    python run_pipeline.py C:\\path\\to\\heliand.psd --skip-setup --batches 10 --first-seed 101

Options
  --n N            candidates per batch (default 100000)
  --batches B      number of batches to generate and score (default 1)
  --first-seed S   seed of the first batch; batch k uses S + k (default 21). Different seeds → different sentences.
  --keep-real X    filter strictness: share of natural English clauses that would pass (default 0.5; lower = stricter)
  --memory M       pairs written to public/translator/memory.json (default 12000)
  --skip-setup     skip steps 1–4 (grammar, Heliand data, corpus statistics, synonyms) when they were already built
  --keep-scored    keep the large scored.jsonl files (otherwise deleted after each batch)

Accepted pairs of every batch ever run are kept in data/batches/, and the memory is always built from all of
them, so you can add batches later (with new seeds) without redoing earlier ones.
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
    run(['node', 'pipeline/bundle.mjs', name])


def to_file(path, args):
    with open(os.path.join(HERE, path), 'w', encoding='utf-8') as f:
        run(args, stdout=f)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('psd', help='path to heliand.psd')
    ap.add_argument('--n', type=int, default=100000)
    ap.add_argument('--batches', type=int, default=1)
    ap.add_argument('--first-seed', type=int, default=21)
    ap.add_argument('--keep-real', type=float, default=0.5)
    ap.add_argument('--memory', type=int, default=12000)
    ap.add_argument('--skip-setup', action='store_true')
    ap.add_argument('--keep-scored', action='store_true')
    a = ap.parse_args()
    psd = os.path.abspath(a.psd)
    if not os.path.exists(psd):
        sys.exit(f'heliand.psd not found: {psd}')
    if not os.path.exists(os.path.join(HERE, DB)):
        sys.exit(f'old_saxon_tiefenbach.db not found at {os.path.abspath(os.path.join(HERE, DB))}')
    for d in ('data', 'build', 'data/batches', OUT):
        os.makedirs(os.path.join(HERE, d), exist_ok=True)

    if not a.skip_setup:
        print('1/4 Old Saxon grammar from HeliPaD + Heliand data for the browser', flush=True)
        run([PY, 'pipeline/grammar/extract_grammar.py', psd, DB, 'pipeline/grammar/out'], stdout=subprocess.DEVNULL)
        shutil.copy(os.path.join(HERE, 'pipeline/grammar/out/clause_templates.json'), os.path.join(HERE, 'data'))
        run([PY, 'pipeline/build_runtime_data.py', 'pipeline/grammar/out', f'{OUT}/heliand.json', DB])
        run([PY, 'pipeline/export_rows.py', DB, 'data/rows.json'])

        print('2/4 English corpus statistics (KJV + Brown with spaCy, 5–20 min; skipped if data/cooc.json exists)', flush=True)
        if not os.path.exists(os.path.join(HERE, 'data/cooc.json')):
            run([PY, 'pipeline/build_cooc.py', 'data/cooc.json'])

        print('3/4 Glosses, synonyms, selectional preferences, real Heliand clauses', flush=True)
        bundle('export_glosses')
        run(['node', 'build/export_glosses.mjs'])
        run([PY, 'pipeline/synonyms.py', 'data/english_index.json', 'data/cooc.json', f'{OUT}/synonyms.json'])
        run([PY, 'pipeline/selpref.py', 'data/cooc.json', 'data/rows_english.json', 'data/selpref.json'])
        to_file('data/heliand_roles.jsonl', [PY, 'pipeline/heliand_roles.py', psd, 'data/helipad_english.json'])
        bundle('generate')
        bundle('evaluate')
    else:
        for need in ('data/cooc.json', 'data/selpref.json', 'data/heliand_roles.jsonl', 'build/generate.mjs'):
            if not os.path.exists(os.path.join(HERE, need)):
                sys.exit(f'{need} is missing: run once without --skip-setup.')

    env = dict(ENV, KEEP_REAL=str(a.keep_real))
    for k in range(a.batches):
        seed = a.first_seed + k
        print(f'4/4 Batch {k + 1}/{a.batches} (seed {seed}): generate {a.n:,} candidates, score, filter', flush=True)
        cand = f'data/cand_{seed}.jsonl'
        to_file(cand, ['node', 'build/generate.mjs', a.n, seed])
        outdir = f'data/scored_{seed}'
        run([PY, 'pipeline/score.py', cand, 'data/heliand_roles.jsonl', 'data/cooc.json', outdir], env=env)
        shutil.copy(os.path.join(HERE, outdir, 'accepted.jsonl'), os.path.join(HERE, f'data/batches/accepted_{seed}.jsonl'))
        shutil.copy(os.path.join(HERE, outdir, 'report.json'), os.path.join(HERE, f'data/batches/report_{seed}.json'))
        os.remove(os.path.join(HERE, cand))
        if not a.keep_scored:
            shutil.rmtree(os.path.join(HERE, outdir))

    print('Translation memory from all accepted batches', flush=True)
    parts = sorted(glob.glob(os.path.join(HERE, 'data', 'batches', 'accepted_*.jsonl')))
    pooled = os.path.join(HERE, 'data', 'accepted_all.jsonl')
    with open(pooled, 'w', encoding='utf-8') as out:
        for p in parts:
            with open(p, encoding='utf-8') as f:
                shutil.copyfileobj(f, out)
    print(f'   {len(parts)} batch file(s) pooled', flush=True)
    run([PY, 'pipeline/build_memory.py', 'data/accepted_all.jsonl', f'{OUT}/memory.json', 'data/test_pairs.jsonl', a.memory])

    print('Evaluation on held-out pairs (memory switched off)', flush=True)
    to_file('data/evaluation.txt', ['node', 'build/evaluate.mjs', 'data/test_pairs.jsonl'])
    with open(os.path.join(HERE, 'data/evaluation.txt'), encoding='utf-8') as f:
        print(''.join(f.readlines()[:4]))
    size = os.path.getsize(os.path.join(HERE, OUT, 'memory.json')) / 1e6
    print(f'Done. public/translator/memory.json: {size:.1f} MB. Commit it and push to redeploy.')


if __name__ == '__main__':
    main()
