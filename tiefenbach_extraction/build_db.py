"""Stage 4: records (+ visual corrections) → old_saxon_tiefenbach.db

The `entries` table keeps the column set of the Köbler database, so the app's loaders keep working;
pos_code / gender / stem_class are mapped to the conventions of the app's engines, and Tiefenbach's own
label is kept in `grammatical_notes`. Extra columns and tables hold what Tiefenbach adds.
"""
import glob, json, re, sqlite3, sys
from collections import Counter, defaultdict
from merge import clean, merge, strip_acc, VALID
from labels import parse_label, app_categories
from cleanup import clean_glosses, clean_display, fix_text, check_text, is_sep_token
from build_records import variants_of, tidy_english, tidy_german, join_lines, SEP

SUP = {'¹': 1, '²': 2, '³': 3, '⁴': 4}
LABEL_TOKEN = re.compile(r'^(V|VV|V\(|W\(|F|/|M|N|7|NT|M/NT)[-(/]|^VI$|^VÎ$|^V-?J$', re.I)


def load_corrections(R):
    """Visually checked headwords, keyed by position on the page → record index."""
    pos = json.load(open('review/corrections_pos.json', encoding='utf-8'))
    idx = defaultdict(list)
    for k, r in enumerate(R):
        idx[(r['page'], r['col'])].append((r['y0'], k))
    corr = {}
    for c in pos:
        cands = [(abs(y - c['y0']), k) for y, k in idx[(c['page'], c['col'])] if abs(y - c['y0']) < 25]
        if cands:
            corr[min(cands)[1]] = c['head']
    return corr


def parse_corrected(h):
    """'FULL³#' → ('FULL', 3, {'#'}) ; '[THESA], THIT, THIUS' → text with brackets kept."""
    homo = None
    flags = set()
    out = ''
    for ch in h:
        if ch in SUP:
            homo = homo or SUP[ch]
        elif ch in '#+':
            flags.add(ch)
        else:
            out += ch
    return out.strip(), homo, flags


def lemma_parts(head):
    """→ (display lemma, clean lemma, variants, bracketed)"""
    bracketed = '[' in head
    h = head.replace('[', '').replace(']', '')
    vs = variants_of(h)
    if not vs:
        vs = [h.lower()]
    display = re.sub(r'\s*,\s*', ', ', h.lower())
    return display, vs[0], vs[1:], bracketed


def frequency(attest):
    m = re.match(r'^\s*[oO0○◯°]\s?(\d{2,5})\b', attest or '')
    if m:
        return int(m.group(1))
    # number of quoted passages: verse numbers, page,line references
    return len(re.findall(r'\b\d{1,4}(?:,\d{1,3})?\b', attest or '')) or (1 if attest else 0)


SEP_EXTRA = {'Å', 'À', 'Ä', 'Ò', 'Ó', 'Ô', 'Ö', 'Õ', 'Ø', 'Q', 'O', 'o', '0', '9', '6', 'Ő', 'ò', 'ó', 'ô', 'ö', 'Ọ', 'Ŏ'}


def is_sep(t):
    return t in SEP or t in SEP_EXTRA or (len(t) <= 2 and not any(ch.isalnum() for ch in t)
                                           and t not in (',', '—', '-', '(', ')', ';', '+', '–', ':', '.', '/', '~', '[', ']'))


def strip_valence(s):
    s = re.sub(r'^\(?\+\s*(?:f|m|nt|n)[-]?[a-zāōīūj]*\)?\s+', '', s)        # "+ fn Lehre" (second gender/class)
    s = re.sub(r'^(?:m|f|nt)-[a-zāōīūj\-]+\s+', '', s)                       # repeated label
    # "+ m-a Freund", "(+ d refl) kommen", "+ v-I haben", "+ a/g"
    s = re.sub(r'^\(?\+\s*(?:(?:m|f|nt)-[a-zāō]+|v-[IV1-7]+|[adg](?:/[adg])*(?:\s+(?:pers|refl|rei))*(?:,\s*[adg](?:\s+(?:pers|refl|rei))*)*|refl)\)?\s*', '', s)
    s = re.sub(r'^(?:refl|pers)\)\s*', '', s)
    return s


def gloss_parts(rec, lab_rest_lat):
    toks = join_lines([strip_valence(lab_rest_lat.strip())] + rec['gloss_lines']).split()
    # PolyOCR ◊ position (first line only) helps to pick the separator token
    pt = rec['gloss_rest_poly'].split()
    lab_p = parse_label(rec['gloss_rest_poly'])
    if lab_p:
        pt = lab_p['rest'].split()
    cands = [i for i, t in enumerate(toks) if is_sep(t) and i > 0]
    if '◊' in pt and cands:
        i = min(cands, key=lambda c: abs(c - pt.index('◊')))
    elif cands:
        i = cands[0]
    else:
        return tidy_german(' '.join(toks)), '', ''
    de = tidy_german(strip_valence(' '.join(toks[:i])))
    en, idioms = tidy_english(' '.join(toks[i + 1:]))
    return de, en, idioms


# glosses the OCR got wrong beyond repair (German word or noise in the English column)
GLOSS_PATCHES = {
    ('sorga', 'st. F.'): 'sorrow, care, grief, anxiety',
    ('hildi', 'st. F.'): 'battle, fighting power',
    ('lôga', 'st. F.'): 'lye',
    ('fiuhtia', 'st. F.'): 'spruce, pine-tree',
}

def fix_ocr_words(s):
    s = re.sub(r'\b[1t][o0]\b', 'to', s)
    s = re.sub(r'^[§/|`\'"!]+\s*', '', s)
    s = re.sub(r'\bre[fę]l?!', 'refl', s).replace('ręfl', 'refl')
    s = s.replace('fß', 'ß').replace('ſ', 's').replace('ﬀ', 'ff')
    s = s.replace('ı', 'i').replace('ﬁ', 'fi').replace('ﬂ', 'fl').replace('’', "'")
    s = re.sub(r'\s+([,;.:)])', r'\1', s)
    s = s.replace('( ', '(')
    return s.strip()


def main(records_path, sets_path, entries_path, out_db):
    R = json.load(open(records_path, encoding='utf-8'))
    E = json.load(open(entries_path, encoding='utf-8'))
    stroke = json.load(open('stroke2.json'))
    corr = load_corrections(R)
    rows = []
    for i, r in enumerate(R):
        if i in corr:
            head, homo, flags = parse_corrected(corr[i])
        else:
            head, homo, flags = r['head'], r['homograph'], set()
            marks = r['marks'] or ''
            if '#' in marks:
                flags.add('#')
            elif ('”' in marks or '"' in marks) and '”' in (r['attest_raw'] or ''):
                flags.add('#')
            if '+' in marks:
                flags.add('+')
            head = head.rstrip(' .,•')
            head = re.sub(r'\s*•.*$', '', head)
            head = re.sub(r'[ŤŽ]$', '', head)
        # label: tokens absorbed into the headword by the OCR go back to the label
        extra_p = ' '.join(t for t in r['head_poly'].split() if LABEL_TOKEN.match(t)).lower()
        extra_l = ' '.join(t for t in r['head_lat'].split() if LABEL_TOKEN.match(t)).lower()
        lab = parse_label((extra_p + ' ' + r['gloss_rest_poly']).strip()) or parse_label((extra_l + ' ' + r['gloss_rest_lat']).strip())
        lab_l = parse_label((extra_l + ' ' + r['gloss_rest_lat']).strip())
        head = ' '.join(t for t in head.split() if not LABEL_TOKEN.match(t)).strip(' ,/')
        display, lemma, variants, bracketed = lemma_parts(clean_display(head))
        if not lemma or not re.search(r'[a-zāēīōūâêîôûæþðǣȳ]{2}', lemma):
            continue
        # strong class 1 vs weak class I: both print as "v-I/1"; weak class I verbs end in -ian/-jan
        if lab and lab['kind'] in ('verb-weak', 'verb-strong') and lab['cls'] in ('1', '2', '3'):
            # the verb class must fit the infinitive: weak I -ian, weak II -on, weak III -ēn/-en (habēn …);
            # 'v-1/I/II' are easily confused by the OCR
            if re.search(r'[oō]n$', lemma):
                lab = dict(lab, kind='verb-weak', cls='2', label='v-II')
            elif lab['kind'] == 'verb-weak' and lab['cls'] == '1' and not re.search(r'(i|e|j)an$', lemma):
                lab = dict(lab, kind='verb-strong', label='v-1')
            elif lab['kind'] == 'verb-weak' and lab['cls'] == '2' and re.search(r'(i|e|j)an$', lemma):
                lab = dict(lab, cls='1', label='v-I')
        pos_code, pos_full, gender, stem = app_categories(lab)
        if lab and lab.get('fuzzy') and gender == 'F' and stem:
            # the OCR confuses ō / ī / i in italic labels: check against the shape of the word
            q = '?' if stem.endswith('?') else ''
            st = stem.rstrip('?')
            if re.search(r'(ar|er)$', lemma) and st in ('ī', 'i', 'ō'):
                st = 'er'                                   # dohtar, mōdar, swestar: italic r read as 7
            elif lemma.endswith('i') and st in ('ō', 'i'):
                st = 'ī'
            elif lemma.endswith('a') and st in ('ī', 'i'):
                st = 'ō'
            elif not lemma.endswith(('i', 'a')) and st == 'ī':
                st = 'i'
            stem = st + q
        # the engine's 'i' is the short i-stem (nom.sg. in -i: wini, diupi), its 'ī' the long one (gast → gesti);
        # Tiefenbach's i-stem labels cover both, so the shape of the lemma decides
        if stem and stem.rstrip('?') in ('i', 'ī') and pos_code.startswith('st.'):
            q = '?' if stem.endswith('?') else ''
            stem = ('i' if lemma.endswith('i') else 'ī') + q
            if stem.startswith('ī') and gender == 'N':
                stem = 'a' + q                              # no neuter long i-stems: they inflect like a-stems
        lab_rest_lat = lab_l['rest'] if lab_l else ' '.join(r['gloss_rest_lat'].split()[1:])
        de, en, idioms = gloss_parts(r, lab_rest_lat)
        bold = stroke[i] >= 7.75
        de, en, idioms, xref = clean_glosses(fix_ocr_words(de), fix_ocr_words(en), idioms)
        display = clean_display(display)
        de, en = check_text(de, 'de'), check_text(en, 'en')
        idioms = ' '.join('◊' if is_sep_token(t) else t for t in (idioms or '').split())
        if pos_code and pos_code.endswith('V.') and pos_code != 'Adv.':
            # 'to' misread at the start of a verb sense: 'fo see', 'fto miss', 'toO grasp'
            en = re.sub(r'(^|[,;]\s*)(?:fto|fo|toO|tO|t0)\s', r'\1to ', en)
        en = GLOSS_PATCHES.get((lemma, pos_code), en)
        rows.append(dict(
            rec=i, page=r['page'] - 47 + 1, lemma=display, lemma_clean=lemma, variants=variants, homograph=homo,
            pos_code=pos_code, pos_full=pos_full, gender=gender, stem_class=stem,
            label=(lab or {}).get('label', ''), german=de, english=en, xref=xref,
            idioms=fix_text(fix_ocr_words(idioms), 'de'), attest=fix_ocr_words(r['attest_raw']), latin=fix_ocr_words(r['latin_raw']),
            frequency=frequency(r['attest_raw']),
            reconstructed=bracketed or not bold, oe='#' in flags and not bold, ohg='+' in flags and not bold,
            uncertain=bool(lab and lab.get('uncertain')) or r['status'] == 'review' and i not in corr,
        ))
    # homograph numbers: identical lemmas next to each other
    groups = defaultdict(list)
    for k, row in enumerate(rows):
        groups[row['lemma_clean']].append(k)
    for lem, ks in groups.items():
        if len(ks) > 1:
            # number by order of appearance; keep explicit numbers when consistent
            for n, k in enumerate(ks, 1):
                rows[k]['homograph'] = rows[k]['homograph'] or n
            seen = Counter(rows[k]['homograph'] for k in ks)
            if any(v > 1 for v in seen.values()):
                for n, k in enumerate(ks, 1):
                    rows[k]['homograph'] = n
        else:
            rows[ks[0]]['homograph'] = None

    con = sqlite3.connect(out_db)
    cur = con.cursor()
    cur.executescript("""
    DROP TABLE IF EXISTS entries; DROP TABLE IF EXISTS forms; DROP TABLE IF EXISTS meta;
    CREATE TABLE entries (
        id INTEGER PRIMARY KEY,
        lemma TEXT NOT NULL,            -- headword as printed (lowercase), e.g. 'diur(i)tha', 'adik, aduk'
        homograph INTEGER,
        lemma_clean TEXT,               -- main normalised form, e.g. 'diuritha'
        variant_spellings TEXT,         -- JSON list of further headword forms
        frequency INTEGER,              -- tokens (○ count) or number of quoted passages
        pos_code TEXT,                  -- app conventions: 'st. M.', 'sw. F.', 'Adj.', 'st. V.', 'sw. V.' …
        pos_full TEXT,
        gender TEXT,                    -- M | F | N
        stem_class TEXT,                -- app/engine stem class: a, ja, ō, i, n … ; verbs: 1–7 / 1–3
        modern_german TEXT,
        modern_english TEXT,
        is_reconstructed INTEGER DEFAULT 0,   -- headword not in bold (no Old Saxon form) or [bracketed]
        is_uncertain INTEGER DEFAULT 0,       -- label in parentheses / OCR not fully verified
        is_pure_crossref INTEGER DEFAULT 0,
        variant_of INTEGER,
        loanword_source TEXT,                 -- 'OE' (# Old English form) | 'OHG' (+ Old High German form)
        grammatical_notes TEXT,               -- Tiefenbach's label, e.g. 'f-ō', 'v-II', 'adj-ja/jō'
        notes TEXT,                           -- idioms / phrases
        attestations TEXT,                    -- the corpus section (forms, sources, references), OCR text
        latin TEXT,                           -- Latin equivalents with sources
        tiefenbach_page INTEGER               -- page in the printed dictionary
    );
    CREATE INDEX idx_entries_lemma ON entries(lemma);
    CREATE INDEX idx_entries_lemma_clean ON entries(lemma_clean);
    CREATE TABLE forms (
        id INTEGER PRIMARY KEY,
        form TEXT NOT NULL,             -- spelling as attested (cross-reference entry), e.g. 'diurde'
        target TEXT,                    -- headword referred to (normalised, lowercase)
        entry_id INTEGER                -- entries.id of the target (first homograph when ambiguous)
    );
    CREATE INDEX idx_forms_form ON forms(form);
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    """)
    for k, row in enumerate(rows, 1):
        row['id'] = k
        cur.execute("""INSERT INTO entries (id, lemma, homograph, lemma_clean, variant_spellings, frequency, pos_code, pos_full,
                       gender, stem_class, modern_german, modern_english, is_reconstructed, is_uncertain, is_pure_crossref,
                       variant_of, loanword_source, grammatical_notes, notes, attestations, latin, tiefenbach_page)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,?,?,?,?,?,?)""",
                    (k, row['lemma'], row['homograph'], row['lemma_clean'], json.dumps(row['variants'], ensure_ascii=False),
                     row['frequency'], row['pos_code'], row['pos_full'], row['gender'], row['stem_class'], row['german'],
                     row['english'], int(row['reconstructed']), int(row['uncertain']), int(bool(row['xref'])),
                     'OE' if row['oe'] else 'OHG' if row['ohg'] else None, row['label'], row['idioms'] or None,
                     row['attest'] or None, row['latin'] or None, row['page']))
    # cross references → forms
    by_key = defaultdict(list)
    for row in rows:
        for v in [row['lemma_clean']] + row['variants']:
            by_key[strip_acc(v.upper())].append(row['id'])
    for row in rows:
        if row['xref']:
            ids = by_key.get(strip_acc(row['xref'].upper()), [])
            cur.execute('UPDATE entries SET variant_of=? WHERE id=?', (ids[0] if ids else None, row['id']))
    S = json.load(open(sets_path, encoding='utf-8'))
    n = 0
    for x in S['xref']:
        form = re.sub(r'[#+°*’\'"”!?\d]+$', '', x['src'].strip()).strip(' ,')
        form = re.sub(r'\s+', ' ', form)
        if not form or not re.search(r'[a-zæþð]', form):
            continue
        tgt = x['h']
        ids = by_key.get(strip_acc(re.sub(r'[()\[\]]', '', tgt)), [])
        cur.execute('INSERT INTO forms (form, target, entry_id) VALUES (?,?,?)', (form.lower(), tgt.lower(), ids[0] if ids else None))
        n += 1
    meta = {
        'source': 'Heinrich Tiefenbach, Altsächsisches Handwörterbuch / A Concise Old Saxon Dictionary, Berlin/New York: De Gruyter 2010',
        'extraction': 'OCR of the printed dictionary (two independent OCR readings merged, checked against the reverse index, '
                      'cross-references, and a visual check of disagreements)',
        'entries': str(len(rows)), 'forms': str(n),
    }
    cur.executemany('INSERT INTO meta VALUES (?,?)', meta.items())
    con.commit()
    con.execute('VACUUM')
    con.close()
    c = Counter(r['pos_code'] for r in rows)
    print(len(rows), 'entries,', n, 'cross-reference forms')
    print(c.most_common())


if __name__ == '__main__':
    main(*sys.argv[1:5])
