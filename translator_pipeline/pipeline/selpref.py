"""Selectional-preference tables for the generator's proposal distribution → data/selpref.json

    python3 selpref.py data/cooc.json data/rows_english.json data/selpref.json

  verbs  English verb → {subj|obj|iobj: {WordNet supersense: P(supersense | verb, relation)}}
  adjs   English adjective → {supersense: P(supersense | adjective)}       (from amod pairs)
  preps  English preposition → {supersense: P}
  nouns  dictionary row id → supersense of its English gloss
The generator samples argument nouns in proportion to these probabilities, so that the
candidates it proposes are already biased towards plausible ones; the scorer still decides.
"""
import json, sys
from collections import Counter, defaultdict
sys.path.insert(0, __import__('os').path.dirname(__file__))
from score import supersense, head_noun, head_adj

def dist(counter, smooth=0.5):
    total = sum(counter.values())
    return {k: round((v + smooth) / (total + smooth * 26), 4) for k, v in counter.items() if v >= 1} if total >= 5 else None

def main(cooc_path, rows_path, out):
    d = json.load(open(cooc_path))
    rows = json.load(open(rows_path))
    verbs, adjs, preps = defaultdict(dict), {}, {}
    for rel in ('subj', 'obj', 'iobj'):
        by = defaultdict(Counter)
        for k, c in d[rel].items():
            v, n = k.split('|')
            ss = supersense(n)
            if ss:
                by[v][ss] += c
        for v, cnt in by.items():
            p = dist(cnt)
            if p:
                verbs[v][rel] = p
    by = defaultdict(Counter)
    for k, c in d['amod'].items():
        a, n = k.split('|')
        ss = supersense(n)
        if ss:
            by[a][ss] += c
    adjs = {a: p for a, cnt in by.items() if (p := dist(cnt))}
    by = defaultdict(Counter)
    for k, c in d['prep'].items():
        _, p_, n = k.split('|')
        ss = supersense(n)
        if ss:
            by[p_][ss] += c
    preps = {a: p for a, cnt in by.items() if (p := dist(cnt))}
    nouns = {i: supersense(head_noun(e)) for i, e in rows['N'].items()}
    nouns = {i: s for i, s in nouns.items() if s}
    json.dump({'verbs': verbs, 'adjs': adjs, 'preps': preps, 'nouns': nouns}, open(out, 'w'))
    print(len(verbs), 'verbs', len(adjs), 'adjectives', len(nouns), 'nouns with supersense')

if __name__ == '__main__':
    main(*sys.argv[1:4])
