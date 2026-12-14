"""Independent occurrences of headwords, for validating the entry headwords:
  1. the reverse index (pp. 545–594): every headword once
  2. cross-reference targets in the lexicon (form → HEADWORD)
Both OCRs are merged line by line with the same rules as the entries.
Output: index_sets.json  {rev: [..], xref: [..]}  (merged, cleaned headword strings; with uncertainty flags)
"""
import json, re, sys
from parse_lex import read_lines
from merge import clean, merge

IMG_W = 4023


def poly_text(P, page, l):
    ws = []
    for (a, b, c, d, t) in P[str(page)]:
        cy = (b + d) / 2
        if l['y0'] - 12 <= cy <= l['y1'] + 12 and c >= l['x0'] - 30 and a <= l['x1'] + 30:
            ws.append((a, t))
    ws.sort()
    return ' '.join(t for _, t in ws)


def split_heads(s):
    """'ETTARNETILA (ÊTTAR- ?)' → ['ETTARNETILA'] ; 'ADIK, ADUK' → both ; 'HEBBIAN?' → ['HEBBIAN']"""
    s = re.sub(r'\(.*?\)', ' ', s) if ' (' in s else s
    out = []
    for part in re.split(r'[,;]\s*|\s+', s):
        part = part.strip(' .:')
        if len(re.sub(r'[^A-ZĀĒĪŌŪÂÊÎÔÛÆÞÐ]', '', part)) >= 2:
            out.append(part)
    return out


def main(ocrdir, poly_path, entries_path, out):
    P = json.load(open(poly_path, encoding='utf-8'))
    rev = []
    for page in range(545, 595):
        for l in read_lines(f'{ocrdir}/p{page:03d}.tsv'):
            lat = l['text']
            if 'Index' in lat or 'retrogradus' in lat:
                continue
            pol = poly_text(P, page, l)
            a, ma = clean(lat)
            b, mb = clean(pol)
            m, unc, notes = merge(a, b)
            for h in split_heads(m):
                rev.append(dict(h=h, unc=unc, lat=lat, poly=pol, page=page))
    E = json.load(open(entries_path, encoding='utf-8'))
    xref = []
    for e in E:
        if e['kind'] != 'xref':
            continue
        # poly reading of the target part of the same line
        l = dict(x0=e['x0'], x1=e['x1'], y0=e['y0'], y1=e['y1'])
        pol = poly_text(P, e['page'], l)
        m_ = re.search(r'(?:—→|→|->|—|>)\s*(.+)$', pol)
        ptarget = m_.group(1) if m_ else ''
        for lat_t, pol_t in zip(re.split(r',\s*', e['xref_to']), re.split(r',\s*', ptarget) + [''] * 5):
            a, _ = clean(lat_t)
            b, _ = clean(pol_t)
            m, unc, notes = merge(a, b)
            for h in split_heads(m):
                xref.append(dict(h=h, unc=unc, lat=lat_t, poly=pol_t, page=e['page'], src=e['xref_from']))
    json.dump(dict(rev=rev, xref=xref), open(out, 'w', encoding='utf-8'), ensure_ascii=False)
    print(len(rev), 'reverse-index headwords;', len(xref), 'cross-reference targets')


if __name__ == '__main__':
    main(*sys.argv[1:5])
