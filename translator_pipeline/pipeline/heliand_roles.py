"""Real Heliand clauses as role records (the positive set for calibrating the scorer).

    python3 heliand_roles.py heliand.psd data/helipad_english.json > data/heliand_roles.jsonl

Same record shape as the generator's candidates: roles (verb, sbj, ob1, ob2, prd) and pairs (amod, poss, pp),
with English heads from the dictionary.
"""
import json, sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'grammar'))
from psd import read_trees
from extract_grammar import clean, np_head

PRON_GENDER = {'he': 'm', 'it': 'n', 'siu': 'f'}

def pron_key(w):
    f = w.feats
    num = f.get('num', 'sg')
    person = f.get('person', '3')
    g = PRON_GENDER.get(w.lemma, 'm') if person == '3' and num == 'sg' else ''
    return f'PRON:{person}{num}{g}'

def head_en(np, gl):
    h = np_head(np)
    if not h:
        return None
    if h.cat in ('PRO',):
        return pron_key(h)
    return gl.get(h.lemma)

def main(psd, gl_path):
    gl = json.load(open(gl_path, encoding='utf-8'))
    n = 0
    for t in read_trees(psd):
        for ip in (x for r in clean(t) for x in r.walk()):
            if ip.is_word() or not ip.cat.startswith('IP'):
                continue
            kids = [c for c in ip.children if 'PRN' not in c.flags]
            verbs = [c for c in kids if c.is_word() and c.feats.get('vclass') == 'lex']
            if not verbs:
                continue
            v = verbs[-1]
            roles = {'verb': gl.get(v.lemma), 'verb_os': v.lemma}
            if not roles['verb']:
                continue
            pairs = {'amod': [], 'poss': [], 'pp': []}
            for c in kids:
                if c.is_word():
                    continue
                key = {'NP-SBJ': 'sbj', 'NP-OB1': 'ob1', 'NP-OB2': 'ob2', 'NP-PRD': 'prd'}.get(c.cat)
                if key:
                    roles[key] = head_en(c, gl)
                if c.cat == 'ADJP-PRD':
                    a = next((w for w in c.children if w.is_word() and w.cat.startswith('ADJ')), None)
                    if a and gl.get(a.lemma):
                        roles['prd'] = f'ADJ:{gl[a.lemma]}'
                if c.cat == 'PP':
                    p = next((w for w in c.children if w.is_word() and w.cat == 'P'), None)
                    o = next((w for w in c.children if not w.is_word() and w.cat.startswith('NP')), None)
                    if p and o and head_en(o, gl):
                        pairs['pp'].append([p.lemma, head_en(o, gl)])
            for np in ip.walk():
                if np.is_word() or not np.cat.startswith('NP'):
                    continue
                h = np_head(np)
                if not h or h.cat not in ('N', 'NPR') or not gl.get(h.lemma):
                    continue
                for w in np.children:
                    if w.is_word() and w.cat == 'ADJ' and gl.get(w.lemma):
                        pairs['amod'].append([gl[w.lemma], gl[h.lemma]])
                    if not w.is_word() and w.cat == 'NP-POS':
                        e = head_en(w, gl)
                        if e:
                            pairs['poss'].append([gl[h.lemma], e])
            if not any(roles.get(k) for k in ('sbj', 'ob1', 'ob2', 'prd')) and not any(pairs.values()):
                continue
            print(json.dumps({'id': n, 'roles': roles, 'pairs': pairs, 'source': 'heliand'}, ensure_ascii=False))
            n += 1
    print(n, 'clauses', file=sys.stderr)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
