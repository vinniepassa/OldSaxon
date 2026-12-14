"""Second-pass clean-up of the German / English glosses and printed headwords.

The glosses come from the Tesseract 'Latin' model, which has no German umlauts and reads some
letters as stray diacritic glyphs (đ ł ľ ħ í Å Ū …); the ◊ separator between the German and the
English gloss is also read as many different junk tokens ({Ô, $0, %9, Ñ, (Q …).  This module
repairs both, checking every repaired word against German and English word lists.
"""
import re
from functools import lru_cache
from spellchecker import SpellChecker

_DE = SpellChecker(language='de')
_EN = SpellChecker(language='en')


def known(w, lang):
    w = w.strip('.,;:()[]?!\'"').lower()
    if not w:
        return False
    sc = _DE if lang == 'de' else _EN
    return w in sc


# glyph → candidate replacements, most likely first ('' = drop the glyph)
GLYPH = {
    'đ': ['', 'd'], 'Đ': ['', 'D'], 'ð': ['', 'd'],
    'ł': ['', 'l'], 'Ł': ['', 'L'], 'ľ': ['', 'l'], 'ļ': ['', 'l'],
    'ħ': ['', 'b', 'h'], 'Ħ': ['B', 'H'],
    'í': ['t', '', 'i'], 'Í': ['I', 'T'],
    'Å': ['Ä'], 'Ū': ['Ü'], 'Ō': ['Ö'], 'Ā': ['Ä'],
    'ņ': ['n', ''], 'ţ': ['t'], 'Ț': [''], 'Ţ': ['T'], 'ž': ['z'], 'ĝ': ['g'],
    '®': ['', 'ß'], '©': [''],
}
BAD = set(GLYPH)


@lru_cache(maxsize=None)
def fix_word(w, lang):
    """Repair one word containing OCR glyphs; prefer a dictionary word, else the first choice."""
    if not any(ch in BAD for ch in w):
        return w
    m = re.match(r'^([^\wÅŪĀŌĦÍĐŁŢȚ]*)(.*?)([^\w]*)$', w)
    pre, core, post = m.groups()
    # l/d glyphs carrying a stray mark: a duplicate of the neighbouring letter is dropped, otherwise kept
    keep = core
    for g, base in (('ł', 'l'), ('ľ', 'l'), ('ļ', 'l'), ('đ', 'd'), ('ð', 'd'), ('Đ', 'D'), ('Ł', 'L')):
        core = re.sub(base + g + '|' + g + base, base, core)
        core = core.replace(g, base)
        keep = keep.replace(g, base)
    if keep != core and not any(ch in BAD for ch in keep) and known(keep, lang) and not known(core, lang):
        return pre + keep + post
    core = re.sub(r'ħ(?=[bh])|(?<=[bh])ħ', '', core).replace('Ț', 'T')
    cands = ['']
    for ch in core:
        opts = GLYPH.get(ch, [ch])
        cands = [c + o for c in cands for o in opts][:256]
    extra = [re.sub(r'(.)\1', r'\1', c, count=1) for c in cands]
    for c in cands + extra:
        if known(c, lang) or known(c, 'de') or known(c, 'en'):
            return pre + c + post
    for c in cands:
        for k in range(len(c) - 4, 1, -1):
            if known(c[k:], lang) and len(c) - k >= 4 and (known(c[:k], lang) or k <= 3):
                return pre + c + post
    for c in extra:
        if any(known(c[k:], lang) and known(c[:k], lang) for k in range(3, len(c) - 3)):
            return pre + c + post
    return pre + cands[0] + post


def fix_text(s, lang):
    if not s:
        return s
    return ' '.join(fix_word(w, lang) for w in s.split(' '))


# ---------------------------------------------------------------- separator ◊
SEP_CHARS = set('{}$%§©®ÑĜÝ(QOo0969ÔÖÒÓÕØÅÀÄŐòóôöọŏ')


def is_sep_token(t):
    if t in ('(', 'o', 'O', '0', 'Q') or len(t) > 3:
        return t in ('Q', 'O', '0', '9', 'Ñ')
    return all(ch in SEP_CHARS for ch in t) and any(ch in '{}$%§©®ÑĜÝQOÔÖÒÓÕØÅ09ò' for ch in t)


def lang_score(tok):
    d, e = known(tok, 'de'), known(tok, 'en')
    if tok[:1].isupper() and d and not e:
        return 1.5      # capitalised German noun
    return (1 if d else 0) - (1 if e else 0)


def split_mixed(de):
    """'Barthaar Ñ facial hair' → ('Barthaar', 'facial hair').  Returns None if nothing to split."""
    toks = de.split()
    for i, t in enumerate(toks):
        if i > 0 and i < len(toks) - 1 and is_sep_token(t):
            right = toks[i + 1:]
            if sum(lang_score(x) for x in right) < 0 or right[0] == 'to':
                return re.sub(r'\s+[a-z]$', '', ' '.join(toks[:i])), ' '.join(right)
    # no separator token: find the best language boundary ('dazwischenkommen to interfere')
    if len(toks) >= 2:
        sc = [lang_score(t.strip('(),;')) for t in toks]
        best, bi = 0, None
        for i in range(1, len(toks)):
            v = sum(sc[:i]) - sum(sc[i:])
            if toks[i] == 'to':
                v += 2
            if v > best:
                best, bi = v, i
        if bi is not None and best >= 2 and sum(sc[bi:]) < 0:
            return re.sub(r'\s+[a-z]$', '', ' '.join(toks[:bi])), ' '.join(toks[bi:])
    return None


# ---------------------------------------------------------------- label remnants in the German gloss
LEAD_JUNK = re.compile(r"""^(?:
      \(?\+?\s*(?:m|f|nt|n)-[a-zāōīūj/\-]+\)?      # second gender/class 'f-ō', '(f-ō)'
    | \(?-?ja/-?jō\??\)?                            # adjective class
    | -?jō\??\)
    | v-(?:I{1,3}|[1-7])\b
    | indecl(?:/-i)?
    | \(\d?:?[fmn]t?-[a-z]+\)                       # '(7:f-a)'
    | \(fjö\)
    | (?:art|num|pron|adv|adj|conj|praep|partcl|p)(?:,\s*(?:art|num|pron|adv|adj|conj|praep|partcl))*\b
    | [\]\[|9706]
    )\s*""", re.X)


def strip_lead(s):
    prev = None
    while prev != s:
        prev, s = s, LEAD_JUNK.sub('', s, count=1)
    return s.strip(' ,;')


def clean_display(lemma):
    """Printed headword: drop unbalanced '(…' tails, empty '()', stray label letters."""
    s = lemma.replace('()', '')
    if s.startswith('(') and ')' not in s:
        s = s[1:]
    if s.count('(') > s.count(')'):
        s = re.sub(r'\s*\([^)]*$', '', s)
    s = re.sub(r'\s+(?:fi|f|m|nt|n)$', '', s, flags=re.I)
    s = re.sub(r'\s+', ' ', s).strip(' ,/')
    return s


def _sep_split(text):
    """Split 'German … SEP English …' at a separator token; None if there is none."""
    toks = text.split()
    for i, t in enumerate(toks):
        if 0 < i < len(toks) - 1 and is_sep_token(t):
            right = toks[i + 1:]
            head = [x for x in right[:6] if x not in ('—', '~')]
            if sum(lang_score(x.strip('(),;')) for x in head) < 0 or right[0] in ('to', '(+'):
                return ' '.join(toks[:i]), ' '.join(right)
    return None


VAL_TAIL = re.compile(r'^(?:[adg](?:/[adg])*(?:\s+(?:refl|pers|rei))*|refl|pers|rei)\)\s*')
JUNK_DE = re.compile(r'^(?:\+\s*-?[IV]+\s*)+$|^[\W\d_]*$')


def clean_glosses(de, en, idioms=''):
    """Return (german, english, idioms, crossref_target or None)."""
    de, en, idioms = de or '', en or '', idioms or ''
    m = re.match(r'^\s*(?:—>|->|>|→|©)\s*([A-ZĀĒĪŌŪÂÊÎÔÛÜ][A-ZĀĒĪŌŪÂÊÎÔÛÜ\-()]+)\s*$', de)
    if m and not en:
        return '', '', idioms, m.group(1).lower().replace('ü', 'ū')
    # the separator was missed and the whole German + English text sits in the German field
    sp = _sep_split(de)
    if sp:
        left, right = sp
        if ' — ' in right:
            right, more = right.split(' — ', 1)
            idioms = (more + ' ' + en).strip() if en else more
        elif en:
            idioms = (en + ' ' + idioms).strip()
        de, en = left, right
    # … or the German text went into the English field (valence brackets confuse the label parser)
    sp = _sep_split(en)
    if sp and sum(lang_score(x.strip('(),;')) for x in sp[0].split()[:8]) > 0:
        left = VAL_TAIL.sub('', sp[0])
        de = left if JUNK_DE.match(de) or not de else de + ', ' + left
        en = sp[1]
    if not en:
        sp = split_mixed(de)
        if sp:
            de, en = sp
        elif de and sum(lang_score(x.strip('(),;')) for x in de.split()) < 0:
            de, en = '', de                                   # an English-only gloss
    de = re.sub(r'^\{[^)]*\)\s*', '(jmdn) ', de) if de.startswith('{') else de
    de = re.sub(r'^[$%{}§Ý]+(?=\w)', '', de)
    de = re.sub(r'^(?:mlat|lat)\s+', '', de)
    de = strip_lead(fix_text(de, 'de'))
    if JUNK_DE.match(de):
        de = ''
    en = fix_text(en, 'en')
    en = re.sub(r'\s*(?:—>|->|>|→)\s*[A-ZĀĒĪŌŪÂÊÎÔÛ][A-ZĀĒĪŌŪÂÊÎÔÛ\-()]*\s*$', '', en)
    en = re.sub(r'^\s*[{}$%§©®ÑÝ90]+\s+', '', en)
    de = re.sub(r'\s+[{}$%§©®ÑÝ]+[ÔQ0-9]?$', '', de)
    # 'Seufzer Osigh': separator glued to the English word
    m = re.match(r'^(.*\S)\s+[OQÔ]([a-z]{3,})$', de)
    if m and not en and known(m.group(2), 'en') and not known(m.group(2), 'de'):
        de, en = m.group(1), m.group(2)
    return de.strip(' ,;'), en.strip(' ,;'), idioms.strip(), None


# ---------------------------------------------------------------- dictionary check of gloss words
SUBS = [('U', 'Ü'), ('A', 'Ä'), ('O', 'Ö'), ('u', 'ü'), ('a', 'ä'), ('o', 'ö'), ('i', 't'), ('t', 'i'), ('l', 'i'),
        ('i', 'l'), ('rn', 'm'), ('m', 'rn'), ('li', 'h'), ('c', 'e'), ('e', 'c'), ('ii', 'ü'), ('fs', 'ß'), ('B', 'ß'),
        ('1', 'l'), ('I', 'l'), ('l', 'I'), ('n', 'u'), ('u', 'n'), ('ss', 'ß'), ('ß', 'ss')]


def _ok(w, lang):
    if known(w, lang):
        return True
    if lang == 'de':     # compounds: two known parts (with optional linking -s-)
        lw = w.lower()
        for k in range(3, len(lw) - 2):
            a, b = lw[:k], lw[k:]
            if known(b, 'de') and (known(a, 'de') or a.endswith('s') and known(a[:-1], 'de')):
                return True
    return False


@lru_cache(maxsize=None)
def check_word(w, lang):
    m = re.match(r'^([^\w]*)([\w\-]+?)(\d?)([^\w]*)$', w)
    if not m:
        return w
    pre, core, digit, post = m.groups()
    if digit and len(core) >= 3 and _ok(core, lang):
        return pre + core + post                  # 'might1'
    if len(core) < 4 or '-' in core or _ok(core, lang) or (lang == 'de' and _ok(core, 'en')) or (lang == 'en' and _ok(core, 'de')):
        return w
    found = []
    if core[0] in 'UAO':
        found.append({'U': 'Ü', 'A': 'Ä', 'O': 'Ö'}[core[0]] + core[1:])      # lost capital umlaut
    if core.endswith('i'):
        found.append(core[:-1] + 't')                                        # final t read as i
        found.append(core[:-1] + 'l')
    found = [c for c in found if _ok(c, lang)]
    if len(found) == 1:
        return pre + found[0] + digit + post
    return w


def check_text(s, lang):
    if not s:
        return s
    s = re.sub(r',(?=[A-Za-zÄÖÜäöü])', ', ', s)
    return ' '.join(check_word(w, lang) for w in s.split(' '))
