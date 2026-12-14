"""Stage 2: split each headword line into headword / label / gloss using BOTH OCRs, and vote.

Inputs:  entries.json (parse_lex.py, Latin-model OCR), polywords.json (PolyOCR text layer words, image coords)
Output:  heads.json  — one record per dictionary entry with candidate readings and the chosen one
"""
import json, re, sys, unicodedata
from collections import Counter, defaultdict

UPC = "A-ZĀĒĪŌŪÂÊÎÔÛÆÞÐǢȲŸÄÖÜĂĔĬŎŬĘĄŁŚŠŻŽÝĜĞÉÈÁÀÍÌÓÒÚÙ"
IMG_W = 4023

LABEL_WORDS = {'adj', 'adv', 'praep', 'conj', 'interj', 'num', 'pron', 'art', 'partcl', 'anv', 'ptps', 'anom',
               'subst', 'indecl', 'mlat', 'lat', 'refl', 'pers', 'dem', 'poss', 'rel', 'indef', 'interr'}


def is_head_token(t):
    if re.match(r'^\(?[vV]v?-', t) or re.match(r'^\(?(m|f|nt|n)\(?[-/]', t) or re.match(r'^-(cons|r|a|n|i)$', t):
        return False
    core = re.sub(r"[^\w]", '', t)
    if not core:
        return t in (',', '/', '(', ')', '-', '—', '[', ']')
    up = sum(1 for ch in core if ch.isupper())
    low = sum(1 for ch in core if ch.islower())
    if core.lower() in LABEL_WORDS:
        return False
    return up >= 1 and up >= low


def split_line(words):
    """words: [{t,x0..}] → (head_words, rest_words)."""
    head = []
    for i, w in enumerate(words):
        t = w['t']
        if is_head_token(t) or (head and t in (',', '/')):
            head.append(w)
            continue
        # "ADIK, ADUK" — comma attached
        break
    return head, words[len(head):]


def poly_words_in(poly, y0, y1, x0, x1):
    out = []
    for (a, b, c, d, t) in poly:
        cy = (b + d) / 2
        if y0 - 15 <= cy <= y1 + 15 and c >= x0 - 25 and a <= x1 + 25:
            out.append(dict(t=t, x0=a, y0=b, x1=c, y1=d))
    out.sort(key=lambda w: w['x0'])
    return out


def main(entries_path, poly_path, out):
    E = json.load(open(entries_path, encoding='utf-8'))
    P = json.load(open(poly_path, encoding='utf-8'))
    res = []
    for e in E:
        if e['kind'] != 'entry':
            continue
        words = e['words']
        head, rest = split_line(words)
        if not head:
            continue
        hx0 = head[0]['x0']; hx1 = head[-1]['x1']
        colx0, colx1 = (0, IMG_W / 2) if e['col'] == 0 else (IMG_W / 2, IMG_W)
        pline = poly_words_in(P[str(e['page'])], e['y0'], e['y1'], colx0, colx1)
        pline = [w for w in pline if colx0 <= (w['x0'] + w['x1']) / 2 < colx1]
        phead = [w for w in pline if w['x1'] <= hx1 + 30 and w['x0'] >= hx0 - 40]
        prest = [w for w in pline if w['x0'] > hx1 + 10]
        res.append(dict(page=e['page'], col=e['col'], y0=e['y0'], y1=e['y1'], hx0=hx0, hx1=hx1, first_x1=head[0]['x1'],
                        head_lat=' '.join(w['t'] for w in head), head_poly=' '.join(w['t'] for w in phead),
                        rest_lat=' '.join(w['t'] for w in rest), rest_poly=' '.join(w['t'] for w in prest),
                        rest_words=rest, poly_rest_words=prest,
                        gloss_lines=e['gloss_lines'], attest_raw=e['attest_raw'], latin_raw=e['latin_raw']))
    json.dump(res, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
    print(len(res), 'headword lines')


if __name__ == '__main__':
    main(*sys.argv[1:4])
