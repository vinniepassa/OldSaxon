"""English synonyms for words the dictionary glosses do not contain → public/translator/synonyms.json

    python3 synonyms.py data/english_index.json data/cooc.json public/translator/synonyms.json

For the ~15,000 most frequent English words (KJV + Brown) that are not a dictionary gloss, WordNet
synonyms, then direct hypernyms, are searched for a word that is: "city" → "town"/"castle"…
The English → Old Saxon parser falls back on this map.
"""
import json, sys
from nltk.corpus import wordnet as wn

POS = {'N': wn.NOUN, 'V': wn.VERB, 'ADJ': wn.ADJ}

def main(index_path, cooc_path, out):
    known = {k: set(v) for k, v in json.load(open(index_path)).items()}
    uni = json.load(open(cooc_path))['unigram']
    words = [w for w, _ in sorted(uni.items(), key=lambda kv: -kv[1])[:15000] if w.isalpha() and len(w) > 2]
    res = {k: {} for k in POS}
    for pos, wpos in POS.items():
        for w in words:
            if w in known[pos]:
                continue
            syns = wn.synsets(w, pos=wpos)[:3]
            if not syns:
                continue
            found = []
            for s in syns:
                for l in s.lemma_names():
                    l = l.replace('_', ' ').lower()
                    if l != w and l in known[pos] and l not in found:
                        found.append(l)
            if not found and pos != 'ADJ':
                for s in syns[:2]:
                    for h in s.hypernyms():
                        for l in h.lemma_names():
                            l = l.replace('_', ' ').lower()
                            if l in known[pos] and l not in found:
                                found.append(l)
            if pos == 'ADJ' and not found:
                for s in syns[:2]:
                    for sim in s.similar_tos():
                        for l in sim.lemma_names():
                            l = l.replace('_', ' ').lower()
                            if l in known[pos] and l not in found:
                                found.append(l)
            if found:
                res[pos][w] = found[:3]
    json.dump(res, open(out, 'w'), separators=(',', ':'))
    print({k: len(v) for k, v in res.items()})

if __name__ == '__main__':
    main(*sys.argv[1:4])
