"""Stage 3: headword lines → dictionary records (headword voted between OCRs and checked against
independent occurrences in the reverse index and in cross-references).

Output: records.json, review.json (headwords that need a visual check)
"""
import json, re, sys
from collections import Counter
from merge import clean, merge, strip_acc, base
from labels import parse_label, app_categories
from index_sets import split_heads

SEP = {'◊', '0', '9', 'Q', 'O', '©', 'Ý', '$', 'Ò', '°', 'o', '<>', 'Ó', 'Ö', 'Ô', '®', '@', '6', 'Ø', '♦', '◇', '◆', 'ö', 'Q.', 'Ọ', '¢', 'Ŏ', '0.', '◊.', 'ô', 'ò', 'Ø', 'Ő', '<', '©.', '9.'}


SIGLA = re.compile(r'^\(?(GL|PS|REG|URB|CONF|ABR|BEDA|GEN|HILD|CAL|CART|DIPL|TRAD|HEL|ADAM|BEN|LIB|NEKR|ORD|PAD|SAKR|THIETM|VITA|WID|CATAL|INSCR|ESS|FRECK|HV|LEX|MERS|NOT|NOM)[A-Z0-9]*\*?\)?[,.]?$')


SIGLA_SET = set()


def is_junk(hp, hl):
    for h in (hp, hl):
        toks = [t.strip('(),.;*') for t in h.split() if t.strip('(),.;*')]
        if toks and all(t in SIGLA_SET or re.fullmatch(r'[\d,.;:]+', t) for t in toks):
            return True
        if re.search(r'(^|[,\s])[-→←—]\s*[A-ZĀĒĪŌŪÂÊÎÔÛ]', h) and ',' in h:
            return True                                   # "-BELGAN, -BIDDIAN, …" prefix lists
        if re.search(r'[-←]$', h.strip()):
            return True
    return False


def norm_ws(s):
    return re.sub(r'\s+', ' ', s or '').strip()


def join_lines(lines):
    out = ''
    for l in lines:
        l = l.strip()
        if out.endswith('-') and l[:1].islower():
            out = out[:-1] + l
        else:
            out = (out + ' ' + l).strip()
    return out


def split_gloss(rest_tokens, poly_rest):
    """German ◊ English. Uses PolyOCR's reliable ◊ to locate the separator in the Latin-model text."""
    toks = rest_tokens
    cands = [i for i, t in enumerate(toks) if t in SEP and i > 0]
    pt = poly_rest.split()
    if '◊' in pt:
        n_ger = pt.index('◊')
        if cands:
            i = min(cands, key=lambda c: abs(c - n_ger))
        else:
            i = None
    else:
        i = cands[0] if cands else None
    if i is None:
        return ' '.join(toks), ''
    return ' '.join(toks[:i]), ' '.join(toks[i + 1:])


def tidy_english(en):
    en = norm_ws(en)
    idioms = ''
    m = re.search(r'\s[—–-]\s(?!cf\b)', en)
    if m:
        en, idioms = en[:m.start()], en[m.end():]
    en = re.sub(r'\s*[—–-]+\s*cf\b.*$', '', en)
    en = re.sub(r'\s*(—→|→|©|->)\s*[A-ZĀĒĪŌŪÂÊÎÔÛ].*$', '', en)
    return en.strip(' ,;'), idioms.strip()


def tidy_german(de):
    de = norm_ws(de)
    de = re.sub(r'^\(?\+\s*[adg](?:/[adg])*\)?\s*', '', de)   # valence "+ a/g"
    return de.strip(' ,;')


def lower_head(h):
    return h.lower().replace('Ǣ', 'ǣ')


def variants_of(head):
    """'DIUR(I)THA' → ['diuritha','diurtha']; 'ADIK, ADUK' → ['adik','aduk']; 'SKÊDAN/SKÊTHAN' → both."""
    parts = [p for p in re.split(r'\s*[,/]\s*', head) if p and re.search(r'[A-ZĀĒĪŌŪÂÊÎÔÛÆÞÐ]{2}', p)]
    out = []
    for p in parts:
        p = p.strip(' -')
        p = re.sub(r'\s+', '', p)
        if '(' in p:
            full = re.sub(r'[()]', '', p)
            short = re.sub(r'\([^)]*\)', '', p)
            for v in (full, short):
                if v and v not in out:
                    out.append(v)
        elif p not in out:
            out.append(p)
    return [lower_head(v) for v in out]


def main(heads_path, sets_path, out_path, review_path):
    H = json.load(open(heads_path, encoding='utf-8'))
    S = json.load(open(sets_path, encoding='utf-8'))
    rev = Counter(r['h'] for r in S['rev'])
    xr = Counter(r['h'] for r in S['xref'])
    rev_by_base = {}
    for h in list(rev) + list(xr):
        rev_by_base.setdefault(strip_acc(re.sub(r'[()]', '', h)), set()).add(h)

    # source sigla: capitalised tokens that recur in attestation / Latin sections
    cnt = Counter()
    for h in H:
        for t in re.findall(r'\b[A-Z][A-Z0-9]{2,}\b', h['attest_raw'] + ' ' + h['latin_raw']):
            cnt[t] += 1
    SIGLA_SET.update(t for t, n in cnt.items() if n >= 3 and t not in rev)      # headwords are never sigla
    SIGLA_SET.update({'BEDA', 'PSGERN', 'GLTR4O', 'GLPRUDFI', 'GLPBI'})
    recs, review = [], []
    for h in H:
        LT = re.compile(r'^(V|VV|V\(|W\(|F|/|M|N|7|NT|M/NT)[-(/]|^VI$|^VÎ$|^V-?J$|^/-?[IĪŌ]$', re.I)
        xp = ' '.join(t for t in h['head_poly'].split() if LT.match(t)).lower()
        xl = ' '.join(t for t in h['head_lat'].split() if LT.match(t)).lower()
        la = (parse_label((xp + ' ' + h['rest_poly']).strip()) or parse_label((xl + ' ' + h['rest_lat']).strip())
              or parse_label(h['rest_poly']) or parse_label(h['rest_lat']))
        ll = parse_label((xl + ' ' + h['rest_lat']).strip()) or parse_label(h['rest_lat'])
        if is_junk(h['head_poly'] or h['head_lat'], h['head_lat']):
            continue                                     # sigla line or prefix-list continuation
        if la is None:
            if '◊' not in h['rest_poly'] and not any(t in SEP for t in h['rest_lat'].split()):
                continue
            la = dict(label='', kind='', cls=None, uncertain=True, rest=h['rest_lat'])
        a, ma = clean(h['head_lat'])
        b, mb = clean(h['head_poly'])
        a = a.replace('İĪ', 'Ī').replace('İ', 'I')
        m, unc, notes = merge(a, b)
        marks = ma + mb
        # homograph digit glued to the headword (BLĪ2, BRŌK2)
        homo = None
        mm = re.match(r'^(.*?[A-ZĀĒĪŌŪÂÊÎÔÛ])([123])$', m)
        if mm:
            m, homo = mm.group(1), int(mm.group(2))
        heads = split_heads(m) or [m]
        first = heads[0]
        support = rev[first] + xr[first]
        # a trailing I (superscript 1 read as a letter): BOLLOI → BOLLO
        if not support and first.endswith('I') and (rev[first[:-1]] or xr[first[:-1]]):
            m = m.replace(first, first[:-1], 1); first = first[:-1]; homo = homo or 1; support = rev[first] + xr[first]
        alts = sorted(rev_by_base.get(strip_acc(re.sub(r'[()]', '', first)), set()) - {first})
        status = 'ok' if support and not unc else ('voted' if support else 'review')
        if support == 0 and len(alts) == 1 and not unc:
            status = 'review'
        rec = dict(page=h['page'], col=h['col'], y0=h['y0'], y1=h['y1'], hx0=h['hx0'], hx1=h['hx1'], first_x1=h['first_x1'],
                   head=m, head_lat=a, head_poly=b, marks=marks, homograph=homo, status=status, support=support,
                   alts=alts, merge_notes=notes, label=la['label'], label_lat=ll['label'] if ll else None,
                   label_info=la, gloss_rest_lat=h['rest_lat'], gloss_rest_poly=h['rest_poly'],
                   gloss_lines=h['gloss_lines'], attest_raw=h['attest_raw'], latin_raw=h['latin_raw'])
        recs.append(rec)
        if status == 'review':
            review.append(len(recs) - 1)
    json.dump(recs, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump(review, open(review_path, 'w'))
    print(len(recs), 'records;', Counter(r['status'] for r in recs))


if __name__ == '__main__':
    main(*sys.argv[1:5])
