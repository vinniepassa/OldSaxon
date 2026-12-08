"""Demo sampler: generate Old Saxon main clauses from the HeliPaD-derived grammar.

    python3 generate.py out/ [N] [SEED]

Pipeline per sentence
  1. pick a verb, weighted by corpus frequency, and one of its attested frames
     (verb_frames.json), e.g.  SBJ OB1:acc
  2. pick an IP-MAT clause skeleton with exactly those arguments
     (clause_templates.json), weighted by its corpus probability, e.g.  NP-SBJ VFIN NP-OB1
  3. fill every NP slot in the case the slot requires (nom / acc / gen / dat):
     a personal pronoun, or a noun with the definite article (gender from the dictionary)
  4. inflect the verb for the subject's number (3rd person preterite indicative)
  5. print the clause with a Leipzig-style interlinear gloss built from the dictionary

All word forms are attested HeliPaD forms, so the output stays inside the corpus spelling.
The gloss is the input for the English-side coherence scoring stage that comes next.
"""
import json
import random
import re
import sys
from collections import defaultdict

ARTICLE = {  # Old Saxon definite article (Gallée / Cordes-Holthausen), normalised spelling
    ('M', 'nom', 'sg'): 'thie', ('M', 'acc', 'sg'): 'thena', ('M', 'dat', 'sg'): 'themu', ('M', 'gen', 'sg'): 'thes',
    ('N', 'nom', 'sg'): 'that', ('N', 'acc', 'sg'): 'that', ('N', 'dat', 'sg'): 'themu', ('N', 'gen', 'sg'): 'thes',
    ('F', 'nom', 'sg'): 'thiu', ('F', 'acc', 'sg'): 'thia', ('F', 'dat', 'sg'): 'theru', ('F', 'gen', 'sg'): 'thera',
    ('M', 'nom', 'pl'): 'thia', ('M', 'acc', 'pl'): 'thia', ('N', 'nom', 'pl'): 'thiu', ('N', 'acc', 'pl'): 'thiu',
    ('F', 'nom', 'pl'): 'thia', ('F', 'acc', 'pl'): 'thia',
    ('M', 'dat', 'pl'): 'them', ('N', 'dat', 'pl'): 'them', ('F', 'dat', 'pl'): 'them',
    ('M', 'gen', 'pl'): 'thero', ('N', 'gen', 'pl'): 'thero', ('F', 'gen', 'pl'): 'thero',
}
PRONOUN_GLOSS = {'sg': '3SG', 'pl': '3PL'}
FRAME_SLOTS = {'SBJ': 'NP-SBJ', 'OB1:acc': 'NP-OB1', 'OB1:gen': 'NP-OB1', 'OB2:dat': 'NP-OB2'}


def feats(s):
    # values may contain dots (vform=pret.ind), so split only before 'key='
    return dict(kv.split('=', 1) for kv in re.split(r'\.(?=\w+=)', s)) if s else {}


def gloss_word(entry):
    eng = (entry or {}).get('english') or ''
    first = eng.split(',')[0]
    first = re.sub(r'\(.*?\)', '', first).strip()
    return first.replace(' ', '.') or '?'


class Lexicon:
    def __init__(self, lex):
        self.lex = lex
        self.nouns = defaultdict(list)   # (case, num) -> [(lemma, form, gender, weight)]
        self.pron = {}                   # (case, num) -> form
        self.verbs = {}                  # lemma -> {num: form}
        for lemma, e in lex.items():
            d = e.get('dictionary') or {}
            for f in e['forms']:
                form = f['form'].lstrip('$')
                if not form.isalpha() or form[0].isupper():
                    continue
                ft = feats(f['feats'])
                if f['tag'] == 'N' and d.get('gender') in ('M', 'F', 'N') and lemma == lemma.lower():
                    self.nouns[(ft.get('case'), ft.get('num'))].append((lemma, form, d['gender'], f['count']))
                elif f['tag'] == 'PRO' and lemma == 'he' and ft.get('person') == '3':
                    key = (ft.get('case'), ft.get('num'))
                    if key not in self.pron:
                        self.pron[key] = form       # forms are sorted by frequency
                elif f['tag'] in ('VBDI',) and ft.get('person') == '3' and ft.get('vform') == 'pret.ind':
                    self.verbs.setdefault(lemma, {}).setdefault(ft.get('num'), form)

    def np(self, case, num, rng, pronoun_rate=0.35):
        if (case, num) in self.pron and rng.random() < pronoun_rate:
            return [self.pron[(case, num)]], [f'{PRONOUN_GLOSS[num]}.{case.upper()}']
        pool = [x for x in self.nouns[(case, num)] if x[3] >= 1]
        if not pool:
            return None
        lemma, form, gender, _ = rng.choices(pool, weights=[x[3] for x in pool])[0]
        eng = gloss_word(self.lex[lemma].get('dictionary'))
        return ([ARTICLE[(gender, case, num)], form],
                [f'the.{gender}.{case.upper()}.{num.upper()}', f'{eng}{"(PL)" if num == "pl" else ""}'])


def main(outdir, n=12, seed=7):
    rng = random.Random(seed)
    lex = json.load(open(f'{outdir}/lexicon.json', encoding='utf-8'))
    frames = json.load(open(f'{outdir}/verb_frames.json', encoding='utf-8'))
    skel = json.load(open(f'{outdir}/clause_templates.json', encoding='utf-8'))['IP-MAT']['skeletons']
    L = Lexicon(lex)

    # verbs with a usable frame and preterite forms in both numbers
    choices = []
    for lemma, v in frames.items():
        if lemma not in L.verbs or not {'sg', 'pl'} <= set(L.verbs[lemma]):
            continue
        for fr, k in v['frames'].items():
            parts = fr.split()
            if parts and parts[0] == 'SBJ' and all(p in FRAME_SLOTS for p in parts) and k >= 2:
                choices.append((lemma, parts, k))
    out = []
    tries = 0
    while len(out) < n and tries < n * 50:
        tries += 1
        lemma, parts, _ = rng.choices(choices, weights=[c[2] for c in choices])[0]
        wanted = sorted(['VFIN'] + [FRAME_SLOTS[p] for p in parts])
        cands = [s for s in skel if sorted(s['pattern']) == wanted]
        if not cands:
            continue
        pattern = rng.choices(cands, weights=[s['prob'] for s in cands])[0]['pattern']
        case_of = {'NP-SBJ': 'nom', 'NP-OB2': 'dat'}
        case_of['NP-OB1'] = 'gen' if 'OB1:gen' in parts else 'acc'
        sbj_num = rng.choice(['sg', 'sg', 'pl'])
        words, gloss, ok = [], [], True
        for slot in pattern:
            if slot == 'VFIN':
                words.append(L.verbs[lemma][sbj_num])
                gloss.append(f'{gloss_word(lex[lemma].get("dictionary"))}.PST.3{sbj_num.upper()}')
                continue
            num = sbj_num if slot == 'NP-SBJ' else rng.choice(['sg', 'sg', 'pl'])
            r = L.np(case_of[slot], num, rng)
            if r is None:
                ok = False
                break
            words += r[0]
            gloss += r[1]
        if ok:
            out.append({'verb': lemma, 'frame': ' '.join(parts), 'order': ' '.join(pattern),
                        'old_saxon': ' '.join(words), 'gloss': ' '.join(gloss)})
    return out


if __name__ == '__main__':
    outdir = sys.argv[1] if len(sys.argv) > 1 else 'out'
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 12
    seed = int(sys.argv[3]) if len(sys.argv) > 3 else 7
    res = main(outdir, n, seed)
    for r in res:
        print(f"[{r['frame']:<18}] [{r['order']}]")
        print(f"   {r['old_saxon']}")
        print(f"   {r['gloss']}\n")
    json.dump(res, open(f'{outdir}/sample_sentences.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
