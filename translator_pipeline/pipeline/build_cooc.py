"""Dependency co-occurrence counts from the King James Bible + Brown corpus (spaCy).

    python3 pipeline/build_cooc.py data/cooc.json        (≈ 2–5 minutes)

Every 10th sentence/verse is held out (not counted) and written as clause records to
data/heldout_clauses.jsonl: natural English clauses for calibrating the coherence scorer.

Writes data/cooc.json: {"rel": {"head|dep": count}, "unigram": {lemma: count}}.
Relations: subj (verb, noun), obj (verb, noun), iobj (verb, noun; incl. 'to'-PP),
amod (adj, noun), poss (possessed noun, possessor noun), prep (verb/noun, preposition+noun).
"""
import json, os, re, sys
from collections import Counter
import spacy
from nltk.corpus import gutenberg, brown

nlp = spacy.load('en_core_web_sm', disable=['ner'])
nlp.max_length = 3_000_000

def texts():
    kjv = gutenberg.raw('bible-kjv.txt')
    for line in re.split(r'\n\s*\n', kjv):
        line = re.sub(r'\d+:\d+', ' ', line).replace('\n', ' ').strip()
        if line:
            yield line
    for fid in brown.fileids():
        for s in brown.sents(fid):
            yield ' '.join(s)

PRON_KEY = {'i': '1sg', 'we': '1pl', 'you': '2sg', 'he': '3sgm', 'she': '3sgf', 'it': '3sgn', 'they': '3pl'}
held = None
NOUNISH = {'NOUN', 'PROPN', 'PRON'}


def dep_key(t):
    l = t.lemma_.lower()
    if t.pos_ == 'PRON':
        return f'PRON:{PRON_KEY[l]}' if l in PRON_KEY else None
    return l


def heldout(doc):
    for v in doc:
        if v.pos_ != 'VERB':
            continue
        roles = {'verb': v.lemma_.lower()}
        pairs = {'amod': [], 'poss': [], 'pp': []}
        for c in v.children:
            if c.pos_ not in NOUNISH:
                continue
            k = {'nsubj': 'sbj', 'dobj': 'ob1', 'obj': 'ob1', 'dative': 'ob2', 'iobj': 'ob2'}.get(c.dep_)
            if k and dep_key(c):
                roles[k] = dep_key(c)
        for c in v.children:
            if c.dep_ == 'prep':
                o = next((x for x in c.children if x.dep_ == 'pobj' and x.pos_ in ('NOUN', 'PROPN')), None)
                if o:
                    pairs['pp'].append([c.lower_, o.lemma_.lower()])
        for c in v.subtree:
            if c.dep_ == 'amod' and c.head.pos_ == 'NOUN':
                pairs['amod'].append([c.lemma_.lower(), c.head.lemma_.lower()])
            if c.dep_ == 'poss' and c.pos_ in ('NOUN', 'PROPN') and c.head.pos_ == 'NOUN':
                pairs['poss'].append([c.head.lemma_.lower(), c.lemma_.lower()])
        if len(roles) > 1 or any(pairs.values()):
            held.write(json.dumps({'roles': roles, 'pairs': pairs, 'lang': 'en', 'text': v.sent.text[:200]}) + '\n')


def main():
    global held
    held = open('data/heldout_clauses.jsonl', 'w', encoding='utf-8')
    rel = {k: Counter() for k in ('subj', 'obj', 'iobj', 'amod', 'poss', 'prep')}
    uni = Counter()
    for i, doc in enumerate(nlp.pipe(texts(), batch_size=256, n_process=1 if os.name == 'nt' else 2)):
        if i % 10 == 7:
            heldout(doc)
            continue
        for t in doc:
            if t.is_alpha:
                uni[t.lemma_.lower()] += 1
            if t.pos_ not in NOUNISH:
                continue
            n = t.lemma_.lower()
            h = t.head
            hl = h.lemma_.lower()
            if t.dep_ in ('nsubj',) and h.pos_ in ('VERB', 'AUX'):
                rel['subj'][f'{hl}|{n}'] += 1
            elif t.dep_ in ('dobj', 'obj') and h.pos_ == 'VERB':
                rel['obj'][f'{hl}|{n}'] += 1
            elif t.dep_ in ('dative', 'iobj') and h.pos_ == 'VERB':
                rel['iobj'][f'{hl}|{n}'] += 1
            elif t.dep_ == 'pobj' and h.dep_ == 'prep':
                g = h.head
                if h.lower_ == 'to' and g.pos_ == 'VERB':
                    rel['iobj'][f'{g.lemma_.lower()}|{n}'] += 1
                if h.lower_ == 'of' and g.pos_ in ('NOUN', 'PROPN'):
                    rel['poss'][f'{g.lemma_.lower()}|{n}'] += 1
                rel['prep'][f'{g.lemma_.lower()}|{h.lower_}|{n}'] += 1
            elif t.dep_ == 'poss' and h.pos_ in ('NOUN', 'PROPN'):
                rel['poss'][f'{hl}|{n}'] += 1
        for t in doc:
            if t.dep_ == 'amod' and t.head.pos_ in ('NOUN', 'PROPN'):
                rel['amod'][f'{t.lemma_.lower()}|{t.head.lemma_.lower()}'] += 1
        if i % 20000 == 0:
            print(i, file=sys.stderr, flush=True)

    out = {k: {p: c for p, c in v.items() if c >= 1} for k, v in rel.items()}
    out['unigram'] = {w: c for w, c in uni.items() if c >= 2}
    json.dump(out, open(sys.argv[1] if len(sys.argv) > 1 else 'data/cooc.json', 'w', encoding='utf-8'))
    print({k: len(v) for k, v in out.items()})
    held.close()


if __name__ == '__main__':      # required on Windows (spaCy worker processes)
    main()
