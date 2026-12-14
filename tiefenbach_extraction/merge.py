"""Merge two OCR readings of an Old Saxon headword (Latin-model Tesseract vs PolyOCR text layer).

Known error profiles (measured on this book):
  * PolyOCR collapses doubled letters (ANAGIN for ANAGINN, BAN for BANN)   → trust Latin for doubling
  * Latin model drops or duplicates macron vowels (AKUMO for ĀKUMO, AĀMADREGERI, ARMLIĪIK)
                                                                          → trust PolyOCR for diacritics
merge(lat, poly) → (merged, uncertain: bool, notes)
"""
import re, unicodedata
from difflib import SequenceMatcher

VALID = set("ABCDEFGHIJKLMNOPQRSTUVWXYZĀĒĪŌŪÂÊÎÔÛÆÞÐǢȲŸ()-/, ")
MACRON = {'A': 'Ā', 'E': 'Ē', 'I': 'Ī', 'O': 'Ō', 'U': 'Ū', 'Y': 'Ȳ', 'Æ': 'Ǣ'}
CIRC = {'A': 'Â', 'E': 'Ê', 'I': 'Î', 'O': 'Ô', 'U': 'Û'}
# OCR glyph confusions → intended letter (only for clearly invalid characters)
FIX = {
    'Ö': 'Ō', 'Ä': 'Ā', 'Ü': 'Ū', 'Ë': 'Ē', 'Ï': 'Ī', 'Õ': 'Ō', 'Ã': 'Ā', 'Ũ': 'Ū', 'Ẽ': 'Ē', 'Ĩ': 'Ī',
    'Ǫ': 'Q', 'Ą': 'A', 'Ę': 'E', 'Į': 'I', 'Ų': 'U', 'Ł': 'L', 'Ś': 'S', 'Š': 'S', 'Ż': 'Z', 'Ž': 'Z',
    'Ý': 'Y', 'Ĝ': 'G', 'Ğ': 'G', 'Ĥ': 'H', 'Ħ': 'H', 'Ĵ': 'J', 'Ľ': 'L', 'Ŕ': 'R', 'Ř': 'R', 'Ț': 'T',
    'Ŋ': 'N', 'Ň': 'N', 'Ñ': 'N', 'Ŵ': 'W', 'Ÿ': 'Y', 'Ȝ': ')', '|': 'I', '1': 'I', '0': 'O', '5': 'S',
    'É': 'Ê', 'È': 'Ê', 'Á': 'Â', 'À': 'Â', 'Í': 'Î', 'Ì': 'Î', 'Ó': 'Ô', 'Ò': 'Ô', 'Ú': 'Û', 'Ù': 'Û',
    'Ă': 'A', 'Ĕ': 'E', 'Ĭ': 'I', 'Ŏ': 'O', 'Ŭ': 'U', 'Ō': 'Ō', '←': '-', '→': '-', '—': '-', '–': '-',
    'Ð': 'Ð', 'Þ': 'Þ', 'Ç': 'C', 'Ć': 'C', 'Č': 'C', 'Ŝ': 'S', 'Ş': 'S', 'Ṫ': 'T', 'Ḋ': 'D', 'Ė': 'E',
    'Ǣ': 'Ǣ', 'Ȳ': 'Ȳ', 'Ǭ': 'Ō', 'Ṁ': 'M', 'Ṅ': 'N', 'Ṙ': 'R', 'Ṡ': 'S', 'Ẇ': 'W', 'Ẋ': 'X', 'Ẏ': 'Y',
}
MARKS = '#*°+’\'"”“!?¹²³ˆ^`´'


def base(ch):
    d = unicodedata.normalize('NFD', ch)
    return d[0] if d else ch


def accent(ch):
    if ch in 'ĀĒĪŌŪȲǢ':
        return 'macron'
    if ch in 'ÂÊÎÔÛ':
        return 'circ'
    return None


def clean(s):
    """Uppercase headword text, OCR junk fixed, homograph/OE marks split off.
    Returns (text, marks)."""
    s = (s or '').strip()
    s = s.replace('ǣ', 'Ǣ').replace('æ', 'Æ').replace('þ', 'Þ').replace('ð', 'Ð')
    marks = ''.join(ch for ch in s if ch in MARKS)
    s = ''.join(ch for ch in s if ch not in MARKS)
    out = []
    for ch in s:
        c = ch.upper() if ch.islower() and ch not in 'ß' else ch
        c = FIX.get(c, c)
        out.append(c)
    s = ''.join(out)
    s = re.sub(r'\s*,\s*', ', ', s).strip(' ,')
    s = re.sub(r'\s+', ' ', s)
    return s, marks


def strip_acc(s):
    return ''.join(base(c) if accent(c) else c for c in s)


def merge(lat, poly):
    """Both already cleaned. Returns (merged, uncertain, notes)."""
    notes = []
    if not poly:
        return lat, any(c not in VALID for c in lat), ['poly missing']
    if not lat:
        return poly, True, ['latin missing']
    if lat == poly:
        return lat, any(c not in VALID for c in lat), []
    a, b = strip_acc(lat), strip_acc(poly)
    sm = SequenceMatcher(None, a, b, autojunk=False)
    out = []
    unc = False
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == 'equal':
            for k in range(i2 - i1):
                cl, cp = lat[i1 + k], poly[j1 + k]
                if cl == cp:
                    out.append(cl)
                elif accent(cp) and not accent(cl):
                    out.append(cp)                     # PolyOCR keeps macrons/circumflexes
                elif accent(cl) and not accent(cp):
                    out.append(cl); unc = True; notes.append(f'accent only in Latin: {cl}')
                else:
                    out.append(cp); unc = True; notes.append(f'accent differs {cl}/{cp}')
        elif op == 'delete':                            # extra chars in Latin
            seg = lat[i1:i2]
            prev = out[-1] if out else ''
            nxt = lat[i2] if i2 < len(lat) else ''
            if len(seg) == 1 and seg.isalpha() and (base(seg) == base(prev) or base(seg) == base(nxt)) and seg not in 'AEIOUĀĒĪŌŪ':
                out.append(seg)                         # doubled consonant, collapsed by PolyOCR
            elif all(base(c) in 'AEIOU' for c in seg) and (base(prev) in 'AEIOU' or base(nxt) in 'AEIOU'):
                notes.append(f'dropped Latin vowel noise {seg}')   # AĀ, IĪI
                # keep the accented one if Latin's neighbour carries an accent
            elif seg.strip() in ('', ',', '-'):
                out.append(seg)
            else:
                out.append(seg); unc = True; notes.append(f'extra in Latin: {seg}')
        elif op == 'insert':                            # extra chars in Poly
            seg = poly[j1:j2]
            if seg.strip() in ('', ',', '-'):
                continue
            out.append(seg); unc = True; notes.append(f'extra in Poly: {seg}')
        else:  # replace
            sl, sp = lat[i1:i2], poly[j1:j2]
            if all(c in VALID for c in sl) and not all(c in VALID for c in sp):
                out.append(sl)
            elif all(c in VALID for c in sp) and not all(c in VALID for c in sl):
                out.append(sp)
            else:
                out.append(sl); unc = True; notes.append(f'replace {sl}/{sp}')
    m = ''.join(out)
    # Latin noise: "ĀĀ", "AĀ", "IĪI"
    m = re.sub(r'([AEIOU])([ĀĒĪŌŪ])', lambda x: x.group(2) if base(x.group(2)) == x.group(1) else x.group(0), m)
    m = re.sub(r'([ĀĒĪŌŪ])([AEIOU])', lambda x: x.group(1) if base(x.group(1)) == x.group(2) else x.group(0), m)
    if any(c not in VALID for c in m):
        unc = True
    return m, unc, notes


if __name__ == '__main__':
    for a, b in [('ANAGINN', 'ANAGIN'), ('AKUMO', 'ĀKUMO'), ('AĀMADREGERI', 'ĀMADREGERI'), ('ARMLIĪIK', 'ARMLĪK'),
                 ('BAK(K)ĪSARN', 'BAK(K)ĪSARN'), ('ARVEDLŌN', 'ARVEDLŌN'), ('BAKAN/BAKKAN', 'BAKAN/BAKAN'), ('ÆFDYNE', 'EFDYNE')]:
        print(a, b, merge(clean(a)[0], clean(b)[0]))
