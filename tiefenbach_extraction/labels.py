"""Grammar labels of Tiefenbach's headwords: OCR text → canonical label → app categories."""
import re

GENDERS = {'m': 'M', 'f': 'F', 'nt': 'N'}
KNOWN_CLASSES = {'a', 'ja', 'wa', 'i', 'u', 'ō', 'jō', 'wō', 'ī', 'r', 'nd', 'cons', 'n', 'j-n', 'jōn', 'z', 'iz', 'es',
                 'a/i', 'ja/i', 'ō/n', 'jō/n', 'i/a', 'u/i', 'ȳ', 'ja-n', 'n/ō', 'wa/wō', 'jō(n)', 'ō(n)', 'a/n', 'i/ō'}


def norm_tokens(s):
    """Fix the usual OCR confusions inside a label string."""
    s = s.strip()
    s = re.sub(r'^(\(\?\)|\?\)|\+|\(\+|†)\s*', '', s)
    s = re.sub(r'^vptps', 'ptps', s)
    s = re.sub(r'^[vV]-3(5)\b', r'v-\1', s)
    s = re.sub(r'^miat\b', 'mlat', s)
    s = re.sub(r'^s\S?\s?v\s*-?\s*([1-7])\b', r'v-\1', s)          # 'stv 5' = st. v-5 (OCR)
    s = re.sub(r'^\((?:n[1Ųl1tıĮ|]+|7n?\d?|ni|n1|72)\)', '(nt)', s)
    s = re.sub(r'^-(cons|r|nd)\b', r'm-\1', s)                       # gender letter lost by the OCR
    s = re.sub(r'^/-3/n', 'f-ō/n', s)
    s = re.sub(r'^(?:z/|/7f|v#/|7#/)-', 'nt-', s)
    s = re.sub(r'^(adj)/pcpt', r'\1', s)
    s = re.sub(r'^\((m|f|nt|n)-\)', r'(\1)-', s)            # (nt-)a → (nt)-a
    s = re.sub(r'^\((m|f|nt|m/nt)\?\)', r'(\1)', s)
    s = re.sub(r'^/\(', 'f(', s)
    s = re.sub(r'^/\(\+m\?\)', 'f', s)
    s = re.sub(r'(?<=-)[0öÖoO](?=$|[/\s(n)])', 'ō', s)      # f-0/n, /-ö
    s = s.replace('—', '-').replace('–', '-').replace('←', '-').replace('ō', 'ō')
    s = re.sub(r'^\(\?\)\s*', '', s)
    # verbs: v-/ = v-I, v-// v-/I v-/] v-I/ = v-II, v-/// v-ZII v-I/I = v-III
    s = re.sub(r'\b[vV]v?-\s*(?:///|/II|ZII|I/I|II/|IIl|Ill|lII|III|/I/|//I)', 'v-III', s)
    s = re.sub(r'\b[vV]v?-\s*(?://|/I|/\]|I/|\]\]|Il|lI|II|I\]|/l|l/|U|H)(?![IVX/])', 'v-II', s)
    s = re.sub(r'\b[vV]v?-\s*(?:/|\]|I|l|J|1(?![0-9])|\||!)(?![IVX/\]])', 'v-I', s)
    s = re.sub(r'\b[vV]v?-\s*([1-7])\b', r'v-\1', s)
    s = re.sub(r'^v[îi]\b', 'v-I', s)
    # nouns: 7nt, 721, 72f, nf, ni, n1t, 7f, #% ... → nt ;  /- (7- before vowel classes) → f-
    s = re.sub(r'(?<![a-z])(?:7n1t|7nt|vn1|721|72f|7f|77|ni|n1|nf|#%|n|7n|Tnt|ηt|nî|nl|ńt)-', 'nt-', s)
    s = re.sub(r'(?<![a-z])(?:/|7|t|£|fî|f£)-', 'f-', s)
    s = re.sub(r'^fn\b', 'f-n', s); s = re.sub(r'^fi\b', 'f-i', s); s = re.sub(r'^\(fn\)', '(f-n)', s)
    s = re.sub(r'^\(7i\)', '(f-i)', s)
    s = s.replace('ađj', 'adj').replace('ad;', 'adj').replace('adį', 'adj').replace('aďj', 'adj')
    s = s.replace('zum', 'num') if s.startswith('zum') else s
    return s


LABEL_RE = re.compile(
    r"^\(?(?P<g>m/nt|nt/m|m/f|f/m|f/nt|nt/f|m|f|nt)\)?(?:\(\+nt\?\))?\(?-?(?P<c>[a-zāōīūj/\-+]+?(?:/[a-zāōīūj\-]+)*)?\)?"
    r"(?:\s*\+\s*(?:m|f|nt)-[a-zāōīūj]+)?(?=$|[\s,;])")


FEM_PREFIX = re.compile(r'^(?:\(?(?:f|/|£|7f|/f|f/|j/|`\s*f|`\s*£)\)?)(?=[-(]|[0-9ōöðoõò3jīi71;ı]|$|\s)')
CLASS_FUZZ = [
    (re.compile(r'^-?\(?j[-]?[öōð0oõò3]\)?(?:\(n\))?$'), 'jō'), (re.compile(r'^-?\(?[öōð0oõò3]\)?(?:/-?n[ı1]?)?$'), 'ō'),
    (re.compile(r'^-?\(?[7ī]\)?$'), 'ī?'), (re.compile(r'^-?\(?[1iı;]\)?$'), 'i'), (re.compile(r'^-?\(?n[ı1]?\)?$'), 'n'),
    (re.compile(r'^-?\(?j-?n\)?$'), 'n'), (re.compile(r'^-?w-?n$'), 'n'), (re.compile(r'^-?\(?w[öōð0]\)?$'), 'wō'),
]


def fuzzy_noun(s):
    """Last resort for italic gender/class labels the OCR mangled (feminine 'f' is often read as / 7 £)."""
    first = s.split()[0] if s.split() else ''
    m = FEM_PREFIX.match(first)
    g = None
    if m:
        g = 'f'; rest = first[m.end():]
    elif re.match(r'^(?:7nf|n1f|72f|721|7#1|#1f|7n|n1|nt|7if|72/|721f|71f|71)(?=[-(/]|$)', first):
        g = 'nt'; rest = re.sub(r'^(?:7nf|n1f|72f|721|7#1|#1f|7n|n1|nt|7if|72/|721f|71f|71)', '', first)
    elif re.match(r'^(?:772|7m|m|742)(?=[-(]|$)', first):
        g = 'm'; rest = re.sub(r'^(?:772|7m|m|742)', '', first)
    else:
        return None
    rest = rest.strip(',:;').replace('(-', '(')
    if re.match(r'^-?jan$', rest):
        rest = 'n'
    cls = None
    for rx, c in CLASS_FUZZ:
        if rx.match(rest):
            cls = c; break
    if rest in ('', '-', '(-)', '-ja', '-a', '-i', '-n', '-u') and cls is None:
        cls = rest.strip('-()') or None
    return dict(label=f"{g}-{cls.rstrip('?')}" if cls else g, kind='noun', gender=g, cls=cls.rstrip('?') if cls else None,
                uncertain=True, rest=s[len(first):], fuzzy=True, ibar=cls == 'ī?')


def parse_label(tokens_text):
    """→ dict(label, kind, gender, cls, uncertain, valence) or None.
    kind: noun | adj | adv | verb-strong | verb-weak | ptps | anom | praep | conj | num | pron | interj | art | partcl | other"""
    s = norm_tokens(tokens_text)
    if not s:
        return None
    first = s.split()[0]
    unc = first.startswith('(') or '(-' in first or '?' in first
    m = re.match(r'^\(?v-([1-7])\)?', s)
    if m:
        return dict(label=f'v-{m.group(1)}', kind='verb-strong', cls=m.group(1), uncertain=unc, rest=s[m.end():])
    m = re.match(r'^\(?v-(III|II|I)\)?', s)
    if m:
        return dict(label=f'v-{m.group(1)}', kind='verb-weak', cls={'I': '1', 'II': '2', 'III': '3'}[m.group(1)], uncertain=unc, rest=s[m.end():])
    s = re.sub(r'^(?:v\s?p[íi1r]ps|ƿtƿs|vpips|vprps)\b', 'ptps', s)
    s = re.sub(r'^(?:ariv|aniv|anv|ariv\.)\b', 'anv', s)
    s = re.sub(r'^(?:rum|zum|num\.)\b', 'num', s)
    s = re.sub(r'^(?:m[ilf]?/?[l/]at|milat|mflat|m/at|r/at|v/at|#2lat|72/at|vilat|7nlat|mat)\b', 'mlat', s)
    s = re.sub(r'^swv\b', 'v-II', s)
    m = re.match(r'^\(?(adj(?:-[a-zāō/\-]+)?|adv|praep|conj|num|pron|interj|art|partcl|ptps|anom|anv|v|mlat)\)?(?=$|[\s,;.+(/])', s)
    if m:
        w = m.group(1)
        kind = 'adj' if w.startswith('adj') else {'anv': 'anom', 'v': 'verb', 'mlat': 'mlat'}.get(w, w)
        return dict(label=w, kind=kind, cls=w[4:] if w.startswith('adj-') else None, uncertain=unc, rest=s[m.end():])
    m = re.match(r'^\(?(m|f|nt)\)?\(?\+?(?:m|f|nt)?\??\)?-\(?([a-zāōīūȳj]+(?:-[a-zāōīū]+)?)\??\)?', s)
    if m and m.group(2) in KNOWN_CLASSES:
        return dict(label=s.split()[0].rstrip(',;'), kind='noun', gender=m.group(1), cls=m.group(2),
                    uncertain=unc or '(' in s.split()[0] or '?' in s.split()[0], rest=s[m.end():])
    m = re.match(r'^\(?(m|f|nt)(?:/(?:m|f|nt))?\??\)?(?=$|[\s,;])', s)
    if m:
        return dict(label=m.group(0), kind='noun', gender=m.group(1), cls=None, uncertain=True, rest=s[m.end():])
    fz = fuzzy_noun(s)
    if fz:
        return fz
    if re.match(r'^nom\s+prop', s):
        return dict(label='nom prop', kind='name', cls=None, uncertain=False, rest=s[8:])
    m = LABEL_RE.match(s)
    if m and m.group('g') and (m.group('c') or '').strip('-').split('/')[0] in KNOWN_CLASSES:
        g = m.group('g')
        c = (m.group('c') or '').strip('-')
        lab = first.rstrip(',;')
        return dict(label=lab, kind='noun', gender=g, cls=c or None, uncertain=unc, rest=s[m.end():])
    return None


# Tiefenbach noun class → (app stem_class, weak?)
CLASS_MAP = {
    'a': ('a', False), 'ja': ('ja', False), 'wa': ('wa', False), 'i': ('i', False), 'u': ('u', False),
    'ō': ('ō', False), 'jō': ('jō', False), 'wō': ('wō', False), 'ī': ('ī', False), 'r': ('er', False),
    'nd': ('nd', False), 'cons': ('athem.', False), 'n': ('n', True), 'j-n': ('n', True), 'jōn': ('n', True),
    'z': ('a', False), 'iz': ('a', False), 'es': ('a', False),     # -iz/-az stems decline like a-stems in Old Saxon (plural -ir)
}


def app_categories(lab):
    """→ (pos_code, pos_full, gender, stem_class) in the conventions the app's engines use."""
    if lab is None or not lab.get('kind'):
        return '', '', None, None
    k = lab['kind']
    if k == 'name':
        return 'Eigenname', 'proper name', None, None
    if k == 'mlat':
        return 'Sb.', 'Medieval Latin word', None, None
    q = '?' if lab.get('uncertain') else ''
    if k == 'noun':
        g = lab['gender']
        gender = GENDERS.get(g.split('/')[0], None)
        raw = (lab.get('cls') or '').split('/')[0].split('+')[0].strip('-')
        cls, weak = CLASS_MAP.get(raw, (None, False))
        if raw.startswith('j') and raw.endswith('n'):
            cls, weak = 'n', True
        if cls is None and raw:
            cls = raw
        gname = {'M': 'masculine', 'F': 'feminine', 'N': 'neuter'}.get(gender, '')
        pos = f"{'sw' if weak else 'st'}. {gender}." if gender else 'Sb.'
        full = f"{'weak' if weak else 'strong'} {gname} noun ({lab['label']})"
        return pos, full, gender, (cls + q) if cls else None
    if k == 'adj':
        return 'Adj.', f"adjective ({lab['label']})", None, None
    if k == 'verb-strong':
        return 'st. V.', f"strong verb, class {lab['cls']}", None, lab['cls'] + q
    if k == 'verb-weak':
        return 'sw. V.', f"weak verb, class {lab['cls']}", None, lab['cls'] + q
    if k == 'ptps':
        return 'Prät.-Präs. V.', 'preterite-present verb', None, None
    if k in ('anom', 'verb'):
        return 'anom. V.', 'anomalous verb', None, None
    simple = {'adv': ('Adv.', 'adverb'), 'praep': ('Präp.', 'preposition'), 'conj': ('Konj.', 'conjunction'),
              'num': ('Num.', 'numeral'), 'pron': ('Pron.', 'pronoun'), 'interj': ('Interj.', 'interjection'),
              'art': ('Pron.', 'article'), 'partcl': ('Partikel', 'particle')}
    if k in simple:
        return simple[k][0], simple[k][1], None, None
    return '', lab.get('label', ''), None, None


if __name__ == '__main__':
    for t in ['f-ō Herrlichkeit', 'v-// preisen', 'v-/ in den', '7nt-a Teufel', '721-ja Abgrund', '(m-a) Emmer', 'f(-n) Eber',
              'adj-ja/jō verd', 'm/nt-a xx', '/-i Zorn', 'fn Äbt', '(7i) Jäh', 'v-3 + g', 'm-j-n x', 'f-ō + f-n Achsel',
              'v-ZII alt', 'v-/I achten', 'ptps', 'praep + d von', 'm(+nt?)-a Befehl', 'nt-z x', 'f-ō/n xx', 'zum beide']:
        lab = parse_label(t)
        print(f'{t!r:22} → {lab and lab["label"]!r:12} {app_categories(lab)}')
