"""Parse the Latin-model OCR (TSV) of Tiefenbach's dictionary into raw entries.

Output: entries.json — list of dicts
  page, col, y0, x0, x1, y1      position of the headword line (image pixels)
  kind        'entry' | 'xref' | 'prefixlist'
  head_raw    OCR text of the headword part
  label_raw   grammar label (raw)
  gloss_raw   German ◊ English text
  attest_raw  attestation lines ('•' section)
  latin_raw   Latin section
  xref_from, xref_to    for cross references
"""
import csv, glob, json, re, sys, os

IMG_W = 4023

def read_lines(path):
    rows = list(csv.DictReader(open(path, encoding='utf-8'), delimiter='\t', quoting=csv.QUOTE_NONE))
    L = {}
    for r in rows:
        if r['level'] != '5' or not (r['text'] or '').strip():
            continue
        k = (int(r['block_num']), int(r['par_num']), int(r['line_num']))
        L.setdefault(k, []).append(r)
    # split lines that run across the column gutter (Tesseract sometimes joins both columns)
    L2 = {}
    for k, ws in L.items():
        ws.sort(key=lambda w: int(w['left']))
        seg = 0
        for i, w in enumerate(ws):
            if i:
                prev = ws[i - 1]
                gap = int(w['left']) - (int(prev['left']) + int(prev['width']))
                if gap > 110 and int(prev['left']) + int(prev['width']) < IMG_W / 2 + 60 and int(w['left']) > IMG_W / 2 - 60:
                    seg += 1
            L2.setdefault(k + (seg,), []).append(w)
    L = L2
    # Tesseract sometimes splits one printed line into two (big gap after the headword): merge
    # word groups of the same column whose vertical extents overlap
    groups = []
    for k, ws in sorted(L.items(), key=lambda kv: min(int(w['top']) for w in kv[1])):
        top = min(int(w['top']) for w in ws); bot = max(int(w['top']) + int(w['height']) for w in ws)
        col = 0 if min(int(w['left']) for w in ws) < IMG_W / 2 - 40 and max(int(w['left']) + int(w['width']) for w in ws) < IMG_W / 2 + 200 else 1
        cx = sum(int(w['left']) for w in ws) / len(ws)
        col = 0 if cx < IMG_W / 2 else 1
        for g in groups:
            if g['col'] == col and min(bot, g['bot']) - max(top, g['top']) > 0.5 * min(bot - top, g['bot'] - g['top']):
                g['ws'].extend(ws); g['top'] = min(top, g['top']); g['bot'] = max(bot, g['bot'])
                break
        else:
            groups.append(dict(col=col, top=top, bot=bot, ws=list(ws)))
    L = {i: g['ws'] for i, g in enumerate(groups)}
    out = []
    for k, ws in L.items():
        ws.sort(key=lambda w: int(w['left']))
        x0 = min(int(w['left']) for w in ws); y0 = min(int(w['top']) for w in ws)
        x1 = max(int(w['left']) + int(w['width']) for w in ws); y1 = max(int(w['top']) + int(w['height']) for w in ws)
        out.append(dict(x0=x0, y0=y0, x1=x1, y1=y1, text=' '.join(w['text'] for w in ws),
                        words=[dict(t=w['text'], x0=int(w['left']), y0=int(w['top']),
                                    x1=int(w['left']) + int(w['width']), y1=int(w['top']) + int(w['height']),
                                    conf=float(w['conf'])) for w in ws]))
    return out


UP = "A-ZĀĒĪŌŪÂÊÎÔÛÆÞÐǢȲŸÄÖÜĂĔĬŎŬ"
HEAD_RE = re.compile(rf"^[\(\[]?[{UP}][{UP}()\[\]\-]*[{UP})\]]")
BULLET_RE = re.compile(r"^(e|•|o|O|0|©|°|\*|«|®|@|«)[\"”'’°]?(\s|\d)")
ARROW_RE = re.compile(r"\s(—→|→|->|—>|—|>|-»|»|©)\s")


def page_lines(path):
    lines = read_lines(path)
    if not lines:
        return []
    for l in lines:
        l['col'] = 0 if (l['x0'] + l['x1']) / 2 < IMG_W / 2 else 1
    res = []
    cols = {}
    margins = {}
    for col in (0, 1):
        ls = sorted([l for l in lines if l['col'] == col], key=lambda l: l['y0'])
        # running head: first line near the top, a single word
        if ls and ls[0]['y0'] < 420 and len(ls[0]['text'].split()) <= 2:
            ls = ls[1:]
        # page number at the bottom
        ls = [l for l in ls if not (l['y0'] > 5300 and re.fullmatch(r'[\dxivlXIVL]+', l['text'].strip()))]
        xs = sorted(l['x0'] for l in ls)
        cols[col] = ls
        margins[col] = xs[max(0, len(xs) // 20)] if xs else None
    # a column made only of indented attestation lines has no visible margin: use the other column's
    # margin and the fixed distance between the columns (≈1605 px)
    D = 1605
    if margins[0] is not None and margins[1] is not None:
        if margins[1] - margins[0] > D + 45:
            margins[1] = margins[0] + D
        elif margins[1] - margins[0] < D - 45:
            margins[0] = margins[1] - D
    for col in (0, 1):
        ls = cols[col]
        margin = margins[col] or 0
        for l in ls:
            l['indent'] = l['x0'] - margin
            res.append(l)
    return res


def upper_target(s):
    first = s.strip().split()[0] if s.strip() else ''
    core = re.sub(r"[^\w]", '', first)
    return len(core) >= 2 and not re.search(r'[a-z]', core) or bool(re.match(rf"^[\[(][{UP}]", first))


def fold1(w):
    import unicodedata
    w = unicodedata.normalize('NFD', w.strip().lower().lstrip('-([*'))
    w = ''.join(c for c in w if c.isalpha() and ord(c) < 0x300 or c in 'æþð')
    return w[:1]


def page_runhead(path):
    """First letter of the running heads of the page (the dictionary's alphabetical position)."""
    lines = read_lines(path)
    heads = [l['text'] for l in lines if l['y0'] < 420 and len(l['text'].split()) <= 2]
    letters = [fold1(h) for h in heads if fold1(h)]
    return letters[0] if letters else None


def classify(l):
    t = l['text'].strip()
    if l['indent'] > 60 and BULLET_RE.match(t):
        return 'bullet'
    if l['indent'] > 60:
        return 'indent'
    m = HEAD_RE.match(t)
    if m and len(re.sub(rf'[^{UP}]', '', m.group(0))) >= 1:
        # a margin line starting in capitals: headword, prefix list, or Latin sigla line like "GLMARF"
        return 'head'
    return 'margin'


def main(ocrdir, out):
    entries = []
    cur = None
    for path in sorted(glob.glob(f'{ocrdir}/p*.tsv')):
        page = int(os.path.basename(path)[1:4])
        if not (47 <= page <= 530):
            continue
        runhead = page_runhead(path)
        for l in page_lines(path):
            t = l['text'].strip()
            kind = classify(l)
            # cross reference: lowercase form(s) → TARGET
            in_gloss = cur is not None and cur.get('state') == 'gloss'
            if in_gloss:
                # a cross reference sorts alphabetically with the page; a gloss line ("marvellous — BETARA") does not
                mx = re.match(rf"^(.+?)\s+(?:—→|→|->|—>|-+>|—|>|-»|»|©|=>)\s*([{UP}\[(].*)$", t)
                if mx and runhead and fold1(mx.group(1)) == runhead and upper_target(mx.group(2)):
                    in_gloss = False
            if kind in ('margin', 'indent') and not in_gloss and not (cur and cur['state'] == 'attest' and kind == 'indent'):
                m = re.match(rf"^(.+?)\s+(?:—→|→|->|—>|-+>|—|>|-»|»|©|=>)\s*([{UP}\[(].*)$", t)
                if m and re.search(r'[a-zæþðáéíóúý]', m.group(1)[:3]) and upper_target(m.group(2)):
                    cur = None
                    entries.append(dict(page=page, col=l['col'], x0=l['x0'], y0=l['y0'], x1=l['x1'], y1=l['y1'],
                                        kind='xref', xref_from=m.group(1), xref_to=m.group(2), raw=t))
                    continue
            if kind == 'head' and cur is not None and cur.get('state') == 'gloss':
                prev = (cur['gloss_lines'][-1] if cur['gloss_lines'] else cur.get('line', '')).rstrip()
                if prev.endswith(('-', '—', ',', '>', '→')):
                    cur['gloss_lines'].append(t)          # "— NERI-" / "AND": a wrapped cross-reference in the gloss
                    continue
            if kind == 'head':
                if (re.match(rf"^[{UP}]+[-←]\s*:", t) or re.match(rf"^[{UP}]+[-←]:?\s+[-→←—][{UP}]", t)
                        or re.match(rf"^[{UP}]+\s*(—→|→|—|->)\s*[{UP}]", t)):
                    cur = dict(page=page, col=l['col'], x0=l['x0'], y0=l['y0'], x1=l['x1'], y1=l['y1'],
                               kind='prefixlist', raw=t, state='plist')
                    entries.append(cur)
                    continue
                if cur and cur.get('state') in ('attest', 'latin') and re.fullmatch(r"[A-Z0-9 ,.;:\-()]+", t) and not re.search(r'[a-z]', t):
                    # a line of sigla continuing the Latin section
                    cur['latin_raw'] = (cur.get('latin_raw', '') + ' ' + t).strip()
                    continue
                cur = dict(page=page, col=l['col'], x0=l['x0'], y0=l['y0'], x1=l['x1'], y1=l['y1'], kind='entry',
                           line=t, words=l['words'], gloss_lines=[], attest_raw='', latin_raw='', state='gloss')
                entries.append(cur)
                continue
            if cur is None:
                continue
            if cur['kind'] == 'prefixlist':
                cur['raw'] += ' ' + t
                continue
            if kind == 'bullet' or (kind == 'indent' and cur['state'] in ('attest',)):
                cur['state'] = 'attest'
                cur['attest_raw'] += ('\n' if kind == 'bullet' and cur['attest_raw'] else ' ') + t
                continue
            if kind == 'indent' and cur['state'] == 'gloss':
                # indented continuation without bullet (rare): treat as attestation
                cur['state'] = 'attest'
                cur['attest_raw'] += t
                continue
            if cur['state'] == 'gloss':
                cur['gloss_lines'].append(t)
            else:
                cur['state'] = 'latin'
                cur['latin_raw'] = (cur['latin_raw'] + ' ' + t).strip()
    for e in entries:
        e.pop('state', None)
    json.dump(entries, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
    from collections import Counter
    print(Counter(e['kind'] for e in entries))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
