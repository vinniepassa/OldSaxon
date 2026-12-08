"""Stage 4: accepted candidates → the Translator's translation memory and a test set.

    python3 build_memory.py data/scored/accepted.jsonl public/translator/memory.json data/test_pairs.jsonl [N]

memory.json  [[old_saxon, english, coherence], …]  the N most coherent pairs (one per English sentence)
test_pairs   1,000 other accepted pairs, for evaluating the rule-based translator without the memory
"""
import json, random, sys

def main(src, dst, test, n=12000):
    n = int(n)
    # keep only the fields needed (the pooled file can hold hundreds of thousands of pairs)
    rows = []
    for line in open(src, encoding='utf-8'):
        r = json.loads(line)
        rows.append({k: r[k] for k in ('os', 'en', 'coherence', 'frame', 'order')})
    rows.sort(key=lambda r: -r['coherence'])
    seen, mem, rest = set(), [], []
    for r in rows:
        k = r['en'].lower()
        if k in seen:
            continue
        seen.add(k)
        (mem if len(mem) < n else rest).append(r)
    json.dump([[r['os'], r['en'], round(r['coherence'], 3)] for r in mem], open(dst, 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    random.Random(5).shuffle(rest)
    with open(test, 'w', encoding='utf-8') as f:
        for r in rest[:1000]:
            f.write(json.dumps({'os': r['os'], 'en': r['en'], 'frame': r['frame'], 'order': r['order']}, ensure_ascii=False) + '\n')
    print(f'{len(mem)} pairs in memory, {min(1000, len(rest))} test pairs')

if __name__ == '__main__':
    main(*sys.argv[1:])
