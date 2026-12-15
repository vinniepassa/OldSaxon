"""Compact HeliPaD data for the in-browser Translator → public/translator/heliand.json

    python3 build_runtime_data.py grammar/out public/translator/heliand.json old_saxon.db [names.json]

Contents
  forms   normalised form → [[helipad_lemma, db_id, tag, feats, count], …]   (every attested form)
  lemmas  helipad_lemma → [db_id, corpus count]
  frames  helipad_lemma → {frame: count}       (top argument frames per verb)
  preps   helipad_lemma → {case: count}        (case government)
`norm` must stay identical to normKey() in src/lib/translator/osLexicon.js.
"""
import json, re, sys, unicodedata

def norm(s):
    s = s.lower().replace('ƀ', 'b').replace('đ', 'th').replace('æ', 'ae')
    s = ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')
    s = s.replace('uu', 'w')
    s = re.sub(r'^i(?=[aeouy])', 'j', s)
    s = s.replace('qu', 'kw').replace('c', 'k').replace('v', 'b')
    return s

def adjective_ids(db_path):
    """norm(headword) → id of an adjective entry, for relinking."""
    import sqlite3
    out = {}
    if not db_path:
        return out
    con = sqlite3.connect(db_path)
    for i, lemma, pos in con.execute("select id, coalesce(lemma_clean, lemma), pos_code from entries where pos_code = 'Adj.'"):
        m = re.match(r'[^\W\d_]+', lemma or '')
        if m:
            out.setdefault(norm(m.group(0)), i)
    return out


# HeliPaD lemmas the automatic linking sent to the wrong dictionary entry (HeliPaD lemma → headword, or None)
RELINK = {'al': 'all', 'for': 'fur(i)', 'we': None}

def relink_ids(db_path):
    import sqlite3
    out = {}
    if not db_path:
        return out
    con = sqlite3.connect(db_path)
    for k, head in RELINK.items():
        r = con.execute('select id from entries where lemma = ? or lemma_clean = ?', (head, head)).fetchone() if head else None
        out[k] = r[0] if r else None
    return out

def main(src, dst, db_path=None, names_path=None):
    adj_ids = adjective_ids(db_path)
    lex = json.load(open(f'{src}/lexicon.json', encoding='utf-8'))
    frames = json.load(open(f'{src}/verb_frames.json', encoding='utf-8'))
    preps = json.load(open(f'{src}/prepositions.json', encoding='utf-8'))
    relink = relink_ids(db_path)
    forms, lemmas = {}, {}
    for lemma, e in lex.items():
        d = e.get('dictionary') or {}
        dbid = d.get('id')
        if lemma in relink:
            dbid = relink[lemma]
            d = {'id': dbid, 'pos': 'Adj.' if lemma == 'al' else None}
        lemmas[lemma] = [dbid, e['count']]
        for f in e['forms']:
            form = f['form'].lstrip('$')
            if not re.fullmatch(r'[^\W\d_]+', form):
                continue
            fid = dbid
            if f['tag'].startswith('ADJ') and d.get('pos') != 'Adj.' and norm(lemma) in adj_ids:
                fid = adj_ids[norm(lemma)]             # e.g. HeliPaD 'god' (ADJ) → gōd 'good', not god 'God'
            forms.setdefault(norm(form), []).append([lemma, fid, f['tag'], f['feats'], f['count']])
    fr = {}
    for lemma, v in frames.items():
        top = sorted(v['frames'].items(), key=lambda kv: -kv[1])[:10]
        fr[lemma] = {k: c for k, c in top if c >= 1}
    pr = {k: {c: n for c, n in v.items() if c in ('acc', 'dat', 'gen', 'ins')} for k, v in preps.items()}
    out = {'forms': forms, 'lemmas': lemmas, 'frames': fr, 'preps': pr,
           'source': 'HeliPaD (Walkden 2015), CC BY 4.0'}
    if names_path:
        out['names'] = json.load(open(names_path, encoding='utf-8'))   # pipeline/kone/build_names.py
    json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'{len(forms)} forms, {len(lemmas)} lemmas, {len(fr)} verbs → {dst}')

if __name__ == '__main__':
    main(*sys.argv[1:5])
