#!/usr/bin/env python3
"""
Extract a probabilistic, feature-annotated Old Saxon grammar from HeliPaD.

    python3 extract_grammar.py heliand.psd old_saxon_tiefenbach.db OUTDIR

Outputs (in OUTDIR):
  grammar_full.json     every production with counts (after cleaning)
  grammar_core.json     pruned grammar (rules covering 95% of each category's mass,
                        and seen at least twice), with probabilities
  old_saxon_core.fcfg   the same core grammar as an NLTK FeatureGrammar
                        (case/number agreement inside NPs, case by function)
  verb_frames.json      argument frames per verb lemma (object cases, clausal complements)
  prepositions.json     case government per preposition
  case_by_function.json case of NPs per grammatical function
  word_order.json       position of the finite verb in main/subordinate clauses
  lexicon.json          HeliPaD lemma → tags, attested forms, linked dictionary entry
  clause_templates.json clause skeletons (verbs + arguments) with adjunct placement
  coverage.json         held-out coverage of the grammar (90/10 split)

Source: Walkden, George. 2015. HeliPaD: the Heliand Parsed Database (CC BY 4.0).
"""
import collections
import json
import random
import re
import sqlite3
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from psd import Tree, read_trees  # noqa: E402

# ─────────────────────────────────────────────────────────────────
# Label normalisation
# ─────────────────────────────────────────────────────────────────

KEEP_FLAGS = {
    'MAT', 'SUB', 'INF', 'SMC', 'THT', 'REL', 'ADV', 'QUE', 'CMP', 'SBJ', 'OB1', 'OB2',
    'PRD', 'POS', 'ADT', 'VOC', 'TMP', 'LOC', 'DIR', 'RFL', 'MSR',
}
PUNCT = {',', '.', "'", '"', ':', ';', '!', '?', '-', '(', ')'}
CASES = {'N': 'nom', 'A': 'acc', 'G': 'gen', 'D': 'dat', 'I': 'ins'}
NUMS = {'SG': 'sg', 'PL': 'pl', 'DU': 'du'}
VERB_RE = re.compile(r'^(VB|MD|BE|HV|RD|UTP)(PI|PS|DI|DS|I|N|NI|G|GI|AG)?$')


def phrase_label(label):
    """'NP-OB1-PRN-2' → ('NP-OB1', {'PRN'}); 'IP-SUB-SPE=0' → ('IP-SUB', {'SPE'})."""
    parts = [p for p in re.split(r'[-=]', label) if p and not p.isdigit()]
    base, flags = parts[0], set(parts[1:])
    kept = [f for f in parts[1:] if f in KEEP_FLAGS]
    if base in ('IPX', 'CPX'):
        base = base[:-1]
        flags.add('X')
    if kept and kept[0] == 'RFL':
        kept = ['OB2']
    if base == 'IP' and not kept:
        kept = ['MAT']
    return (base + ('-' + kept[0] if kept else '')), flags


def pos_features(tag):
    """'GE+VBDI^3^SG' → ('VBDI', {'person': '3', 'num': 'sg', 'gi': True})."""
    feats = {}
    if tag.startswith('GE+'):
        feats['gi'] = True
        tag = tag[3:]
    parts = tag.split('^')
    base = parts[0]
    for f in parts[1:]:
        if f == '3PL':
            feats['person'], feats['num'] = '3', 'pl'
        elif f in CASES:
            feats['case'] = CASES[f]
        elif f in NUMS:
            feats['num'] = NUMS[f]
        elif f in ('1', '2', '3'):
            feats['person'] = f
    m = VERB_RE.match(base)
    if m:
        feats['vclass'] = {'VB': 'lex', 'MD': 'modal', 'BE': 'wesan', 'HV': 'hebbian', 'RD': 'werthan', 'UTP': 'wita'}[m.group(1)]
        form = m.group(2) or ''
        feats['vform'] = {
            'PI': 'pres.ind', 'PS': 'pres.subj', 'DI': 'pret.ind', 'DS': 'pret.subj', 'I': 'imp',
            '': 'inf', 'N': 'ptcp.pret', 'NI': 'ptcp.pret.infl', 'G': 'ptcp.pres', 'GI': 'ptcp.pres.infl', 'AG': 'ptcp.pres',
        }[form]
        feats['finite'] = form in ('PI', 'PS', 'DI', 'DS', 'I')
    return base, feats


def split_word(word):
    """'uuord-word' → ('uuord', 'word'); handles forms containing '-'."""
    if '-' in word:
        form, lemma = word.rsplit('-', 1)
        return form, lemma
    return word, word


# ─────────────────────────────────────────────────────────────────
# Cleaning: build a simplified tree
# ─────────────────────────────────────────────────────────────────

class Node:
    __slots__ = ('cat', 'flags', 'children', 'form', 'lemma', 'feats')

    def __init__(self, cat, flags=None, children=None, form=None, lemma=None, feats=None):
        self.cat, self.flags = cat, flags or set()
        self.children = children or []
        self.form, self.lemma, self.feats = form, lemma, feats or {}

    def is_word(self):
        return self.form is not None

    def walk(self):
        yield self
        for c in self.children:
            yield from c.walk()


def clean(t):
    """Return a list of Nodes (a word may split into two, e.g. NEG+BEPI)."""
    if t.is_leaf():
        if t.label in ('CODE', 'ID') or t.label in PUNCT or t.label.startswith('PUNC'):
            return []
        if t.word.startswith('*') or t.word == '0':
            return []                                    # empty categories, traces
        form, lemma = split_word(t.word)
        tag = t.label
        if tag.startswith('NEG+') and tag != 'NEG+CONJ':
            base, feats = pos_features(tag[4:])
            return [Node('NEG', form='ni', lemma='ne'), Node(base, form=form, lemma=lemma, feats=feats)]
        if tag == 'NEG+CONJ':
            tag = 'CONJ'
        base, feats = pos_features(tag)
        return [Node(base, form=form, lemma=lemma, feats=feats)]
    if t.label == '':                                    # wrapper ( (IP-MAT ...) (ID ...) )
        out = []
        for c in t.children:
            out.extend(clean(c))
        return out
    cat, flags = phrase_label(t.label)
    kids = []
    for c in t.children:
        kids.extend(clean(c))
    if not kids:
        return []
    return [Node(cat, flags, kids)]


# ─────────────────────────────────────────────────────────────────
# Head features of phrases (for agreement / case statistics)
# ─────────────────────────────────────────────────────────────────

NOMINAL_HEADS = ['N', 'NPR', 'PRO', 'MAN', 'Q', 'NUM', 'ADJ', 'ADJR', 'ADJS', 'D', 'WPRO', 'WD', 'WQ', 'WADJ']


def np_head(node):
    words = [c for c in node.children if c.is_word()]
    for h in NOMINAL_HEADS:
        for w in words:
            if w.cat == h:
                return w
    for c in node.children:                               # coordinated NPs etc.
        if not c.is_word() and c.cat.startswith('NP'):
            h = np_head(c)
            if h:
                return h
    return None


def np_features(node):
    h = np_head(node)
    if not h:
        return {}
    return {k: v for k, v in h.feats.items() if k in ('case', 'num', 'person')}


# ─────────────────────────────────────────────────────────────────
# Rule extraction
# ─────────────────────────────────────────────────────────────────

def rhs_symbol(c):
    """Category symbol used on the right-hand side of a rule."""
    if c.is_word():
        return c.cat
    return c.cat


def productions(root, skip_appositions=True):
    """Yield (lhs, rhs_tuple, node) for every phrasal node."""
    for n in root.walk():
        if n.is_word():
            continue
        kids = n.children
        if skip_appositions:
            kids = [c for c in kids if 'PRN' not in c.flags]
        if not kids:
            continue
        yield n.cat, tuple(rhs_symbol(c) for c in kids), n


def count_rules(trees):
    rules = collections.defaultdict(collections.Counter)
    for root in trees:
        for lhs, rhs, _ in productions(root):
            rules[lhs][rhs] += 1
    return rules


def prune(rules, mass=0.95, min_count=2):
    core = {}
    for lhs, ctr in rules.items():
        total = sum(ctr.values())
        kept, acc = [], 0
        for rhs, c in ctr.most_common():
            if c < min_count or acc / total >= mass:
                break
            kept.append((rhs, c))
            acc += c
        if kept:
            s = sum(c for _, c in kept)
            core[lhs] = [{'rhs': list(r), 'count': c, 'prob': round(c / s, 5)} for r, c in kept]
    return core


# ─────────────────────────────────────────────────────────────────
# Linguistic statistics
# ─────────────────────────────────────────────────────────────────

ARG_FUNCS = ('NP-SBJ', 'NP-OB1', 'NP-OB2', 'NP-PRD', 'ADJP-PRD')


def clause_frames(root, frames, finite_order):
    for n in root.walk():
        if n.is_word() or not n.cat.startswith('IP'):
            continue
        kids = [c for c in n.children if 'PRN' not in c.flags]
        verbs = [c for c in kids if c.is_word() and c.feats.get('vclass')]
        if not verbs:
            continue
        # main verb = lexical verb (infinitive/participle under modal/aux) or the finite verb
        lexical = [v for v in verbs if v.feats['vclass'] == 'lex']
        main = lexical[-1] if lexical else verbs[0]
        frame = []
        for c in kids:
            if c.is_word():
                continue
            if c.cat in ('NP-OB1', 'NP-OB2'):
                case = np_features(c).get('case', '?')
                frame.append(f'{c.cat[3:]}:{case}')
            elif c.cat in ('NP-PRD', 'ADJP-PRD'):
                frame.append('PRD')
            elif c.cat in ('CP-THT', 'CP-QUE', 'IP-INF', 'IP-SMC'):
                frame.append(c.cat)
        has_subj = any(c.cat == 'NP-SBJ' for c in kids if not c.is_word())
        key = ' '.join((['SBJ'] if has_subj else []) + sorted(f for f in frame if not f.endswith(':?')))
        frames[main.lemma][key or 'intransitive (no overt subject)'] += 1

        # finite verb position (count constituents, ignoring complementisers/conjunctions/negation)
        fin = [i for i, c in enumerate(kids) if c.is_word() and c.feats.get('finite')]
        if fin:
            seq = [c for c in kids if not (c.is_word() and c.cat in ('C', 'CONJ', 'NEG', 'INTJ'))]
            pos = next(i for i, c in enumerate(seq) if c.is_word() and c.feats.get('finite'))
            label = 'V1' if pos == 0 else 'V2' if pos == 1 else ('V-final' if pos == len(seq) - 1 else 'V3+')
            if pos == len(seq) - 1 and pos <= 1:
                label = 'V1' if pos == 0 else 'V2'
            finite_order[n.cat][label] += 1


def preposition_government(root, preps):
    for n in root.walk():
        if n.is_word() or n.cat != 'PP':
            continue
        p = next((c for c in n.children if c.is_word() and c.cat == 'P'), None)
        obj = next((c for c in n.children if not c.is_word() and c.cat.startswith('NP')), None)
        if p and obj:
            preps[p.lemma][np_features(obj).get('case', '?')] += 1


def case_by_function(root, ctr):
    for n in root.walk():
        if n.is_word() or not n.cat.startswith('NP'):
            continue
        ctr[n.cat][np_features(n).get('case', '?')] += 1


def np_agreement(root, stats):
    """How often determiners/adjectives agree with the head noun in case and number."""
    for n in root.walk():
        if n.is_word() or not n.cat.startswith('NP'):
            continue
        nouns = [c for c in n.children if c.is_word() and c.cat in ('N', 'NPR')]
        if not nouns:
            continue
        h = nouns[-1].feats
        for c in n.children:
            if c.is_word() and c.cat in ('D', 'ADJ', 'ADJR', 'ADJS', 'Q', 'PRO$', 'NUM'):
                for f in ('case', 'num'):
                    if f in c.feats and f in h:
                        stats[f]['agree' if c.feats[f] == h[f] else 'disagree'] += 1


# ─────────────────────────────────────────────────────────────────
# Clause templates: skeleton (verbs + arguments) + adjunct fields
# ─────────────────────────────────────────────────────────────────

ARGUMENTS = {'NP-SBJ', 'NP-OB1', 'NP-OB2', 'NP-PRD', 'ADJP-PRD', 'CP-THT', 'CP-QUE', 'IP-INF', 'IP-SMC', 'NEG', 'TO'}


def clause_symbol(c):
    """Abstract a clause daughter: verbs by form, arguments by function, rest = adjunct."""
    if c.is_word():
        f = c.feats
        if f.get('vclass'):
            if f.get('finite'):
                return 'VFIN'
            if f['vform'] == 'inf':
                return 'VINF'
            if f['vform'].startswith('ptcp'):
                return 'VPTCP'
        if c.cat in ('NEG', 'TO'):
            return c.cat
        if c.cat in ('C', 'CONJ'):
            return None                                  # clause-linking words: not part of the template
        return 'ADJUNCT'
    if c.cat in ARGUMENTS:
        return c.cat
    if c.cat == 'CONJP':
        return None
    return 'ADJUNCT'


def clause_template(n):
    syms = [clause_symbol(c) for c in n.children if 'PRN' not in c.flags]
    syms = [x for x in syms if x]
    skeleton = tuple(x for x in syms if x != 'ADJUNCT')
    # field of each adjunct relative to the finite verb / verb cluster
    fields = []
    fin = next((i for i, x in enumerate(syms) if x == 'VFIN'), None)
    verbs = [i for i, x in enumerate(syms) if x in ('VFIN', 'VINF', 'VPTCP')]
    for i, x in enumerate(syms):
        if x != 'ADJUNCT':
            continue
        if fin is None:
            fields.append('no-finite-verb')
        elif i < fin:
            fields.append('before finite verb')
        elif verbs and i > max(verbs):
            fields.append('after verb cluster')
        else:
            fields.append('middle field')
    return skeleton, fields


def template_stats(trees):
    skel = collections.defaultdict(collections.Counter)
    fields = collections.defaultdict(collections.Counter)
    adj_count = collections.defaultdict(collections.Counter)
    for root in trees:
        for n in root.walk():
            if n.is_word() or not n.cat.startswith('IP') or 'X' in n.flags:
                continue
            if any(c.cat.startswith('IP') for c in n.children if not c.is_word()) and \
               not any(c.is_word() and c.feats.get('vclass') for c in n.children):
                continue                                   # coordination shells (IP → IP CONJP)
            sk, fl = clause_template(n)
            if not sk:
                continue
            skel[n.cat][sk] += 1
            for f in fl:
                fields[n.cat][f] += 1
            adj_count[n.cat][min(len(fl), 4)] += 1
    return skel, fields, adj_count


# ─────────────────────────────────────────────────────────────────
# Lexicon and dictionary linkage
# ─────────────────────────────────────────────────────────────────

def link_key(s):
    s = (s or '').lower().replace('ƀ', 'v').replace('đ', 'th').replace('æ', 'ae')
    s = unicodedata.normalize('NFD', s)
    s = ''.join(ch for ch in s if not unicodedata.combining(ch))
    return s.replace('uu', 'w').replace('qu', 'kw').replace('c', 'k')


def loose_key(s):
    """link_key with doubled consonants collapsed (HeliPaD grim, giwit ~ Tiefenbach GRIMM, GIWITT)."""
    return re.sub(r'([b-df-hj-np-tv-z])\1', r'\1', link_key(s))


# HeliPaD lemma → dictionary headword where the two normalise differently (Tiefenbach's dictionary)
LEMMA_ALIASES = {
    'ne': 'ni', 'te': 'ti', 'these': 'thesa', 'gi': 'thū', 'it': 'hē', 'siu': 'hē', 'iru': 'hē', 'is': 'hē',
    'wit': 'ik', 'eo': 'io', 'filo': 'filu', 'bethia': 'bêthie', 'bethiu': 'bêthie', 'jungaro': 'jungro',
    'fiund': 'fīond', 'seo': 'sêu', 'liudi': 'liud', 'ferah': 'ferh', 'lovian': 'lovon', 'findan': 'fīthan',
    'up': 'upp', 'simbla': 'simla', 'newan': 'nevan', 'tesamna': 'tisamne', 'untat': 'unthat', 'ge': 'ja',
    'gihwe': 'gihwē', 'eowiht': 'iowiht', 'simnon': 'simla', 'kwethan': 'quethan', 'man': 'mann',
}


def headword(s):
    m = re.match(r'[^\W\d_]+', s or '')
    return m.group(0).lower() if m else ''


def load_dictionary(db_path):
    con = sqlite3.connect(db_path)
    index = collections.defaultdict(list)
    for eid, lemma_clean, pos, gender, stem, eng, cross in con.execute(
        'select id, lemma_clean, pos_code, gender, stem_class, modern_english, is_pure_crossref from entries'
    ):
        hw = headword(lemma_clean)
        if hw:
            e = {'id': eid, 'lemma': hw, 'pos': pos or '', 'gender': gender, 'class': stem,
                 'english': eng or '', 'crossref': bool(cross)}
            index[link_key(hw)].append(e)
            index['~' + loose_key(hw)].append(e)
    # headword variants (Tiefenbach: "hē, siu, it", "fi(u)war") link too, with lower priority
    try:
        for eid, variants in con.execute('select id, variant_spellings from entries'):
            for v in json.loads(variants or '[]'):
                for e in [x for xs in index.values() for x in xs if x['id'] == eid][:1]:
                    index['=' + link_key(headword(v))].append(e)
    except Exception:
        pass
    notes = {}
    for eid, gn in con.execute("select id, grammatical_notes from entries where grammatical_notes <> ''"):
        notes[eid] = gn
    return index, notes


POS_COMPAT = {
    'N': ('st. M.', 'st. N.', 'st. F.', 'sw. M.', 'sw. N.', 'sw. F.', 'Sb.'),
    'NPR': ('st. M.', 'st. N.', 'st. F.', 'sw. M.', 'sw. N.', 'sw. F.', 'Sb.', ''),
    'ADJ': ('Adj.',), 'ADJR': ('Adj.',), 'ADJS': ('Adj.',),
    'P': ('Präp.',), 'ADV': ('Adv.',), 'CONJ': ('Konj.',), 'C': ('Konj.',),
}


def pick_entry(cands, base):
    if not cands:
        return None
    verb = VERB_RE.match(base) is not None
    def score(e):
        s = 0
        if verb and 'V.' in e['pos']:
            s += 5
        if base in POS_COMPAT and e['pos'] in POS_COMPAT[base]:
            s += 5
        if not e['crossref']:
            s += 2
        if e['english']:
            s += 1
        return s
    return max(cands, key=score)


# ─────────────────────────────────────────────────────────────────
# NLTK feature grammar export
# ─────────────────────────────────────────────────────────────────
#
# Terminals are abstract word slots such as  n.dat.sg  vfin.pl  p.dat
# (the same tokens produced by token_of() from the treebank), so the
# grammar can be tested by parsing HeliPaD tag sequences, and a generator
# can later replace each slot by a dictionary word inflected by the engines.

AGREEING = {'N', 'NPR', 'D', 'ADJ', 'ADJR', 'ADJS', 'Q', 'QR', 'QS', 'PRO', 'PRO$', 'NUM', 'MAN',
            'WPRO', 'WD', 'WQ', 'WADJ', 'VAG', 'VPTCP_A'}
FCFG_CASES = ['nom', 'acc', 'gen', 'dat', 'ins']
FCFG_NUMS = ['sg', 'pl', 'du']


def sym(cat):
    return cat.replace('$', 'POSS').replace('-', '_').replace('+', '_')


def token_of(n):
    """Abstract terminal for a treebank word."""
    f = n.feats
    if f.get('vclass'):
        if f.get('finite'):
            return f"vfin.{f.get('num', 'sg')}"
        return 'vinf' if f['vform'] == 'inf' else 'vptcp'
    if n.cat in AGREEING and 'case' in f:
        return f"{sym(n.cat).lower()}.{f['case']}.{f.get('num', 'sg')}"
    return sym(n.cat).lower()


def np_feat_head(cat):
    return f'{sym(cat)}[CASE=?c, NUM=?n]'


def rhs_item(r, inside_np, lhs=None):
    if r == 'CONJP':
        return 'CONJP[CASE=?c]' if inside_np else 'CONJP[CASE=?k2]'
    if inside_np and r == lhs:
        # coordination / apposition: same case as the mother, number free
        return f'{sym(r)}[CASE=?c, NUM=?w]'
    if r in AGREEING:
        return f'{sym(r)}[CASE=?c, NUM=?n]' if inside_np else f'{sym(r)}[CASE=?x, NUM=?y]'
    if r == 'NP-POS':
        return 'NP_POS[CASE=gen, NUM=?g]'
    if r.startswith('NP'):
        return f'{sym(r)}[CASE=?z, NUM=?w]'
    return sym(r)


def export_fcfg(core, templates, adjunct_cats, preps, path, case_dist=None):
    case_dist = case_dist or {}
    L = [
        '% Old Saxon core grammar, extracted from HeliPaD (Walkden 2015, CC BY 4.0)',
        '% Generated by extract_grammar.py. Comments give probability and count.',
        '% Clause rules = skeletons (verbs + arguments) with optional adjunct fields (AF).',
        '% Terminals are abstract slots: n.dat.sg, vfin.pl, p.dat … (see token_of()).',
        '% start IP_MAT',
        '',
        '## Clauses',
    ]
    clause_args = {
        'IP-MAT': {'NP-SBJ': 'NP_SBJ[CASE=nom, NUM=?n]', 'VFIN': 'VFIN[NUM=?n]'},
        'IP-SUB': {'NP-SBJ': 'NP_SBJ[CASE=nom, NUM=?n]', 'VFIN': 'VFIN[NUM=?n]'},
        'IP-INF': {'NP-SBJ': 'NP_SBJ[CASE=acc, NUM=?n]'},
    }
    clause_args['IP-SMC'] = {}
    for cat in ('IP-MAT', 'IP-SUB', 'IP-INF', 'IP-SMC'):
        for t in templates.get(cat, {'skeletons': []})['skeletons']:
            pat = t['pattern']
            if cat == 'IP-SMC' and set(pat) <= {'NP-SBJ'}:
                continue                                    # a small clause needs a predicate
            verbs = [i for i, x in enumerate(pat) if x in ('VFIN', 'VINF', 'VPTCP')]
            fin = pat.index('VFIN') if 'VFIN' in pat else None
            items = ['AF']
            for i, x in enumerate(pat):
                if x in clause_args[cat]:
                    items.append(clause_args[cat][x])
                elif x == 'NP-OB1':
                    items.append('NP_OB1[CASE=?o, NUM=?m]')
                elif x == 'NP-OB2':
                    items.append('NP_OB2[CASE=dat, NUM=?d]')
                elif x == 'NP-PRD':
                    items.append('NP_PRD[CASE=nom, NUM=?q]')
                elif x == 'NP-SBJ':
                    items.append('NP_SBJ[CASE=?s, NUM=?r]')
                else:
                    items.append(sym(x))
                if (fin is not None and i == fin) or (verbs and i == max(verbs) and i != fin):
                    items.append('AF')
            if not verbs:
                items.append('AF')
            rule = ' '.join(items)
            if 'NP_OB1[CASE=?o, NUM=?m]' in rule:          # direct objects: accusative or genitive
                for case in ('acc', 'gen'):
                    L.append(f"{sym(cat)} -> {rule.replace('NP_OB1[CASE=?o', f'NP_OB1[CASE={case}')}    % p={t['prob']} n={t['count']} (OB1 {case})")
            else:
                L.append(f"{sym(cat)} -> {rule}    % p={t['prob']} n={t['count']}")
    L += ['', '## Adjunct fields (zero or more adjuncts)', 'AF -> ', 'AF -> ADJUNCT AF']
    for c in adjunct_cats:
        if c.startswith('NP'):
            # clause-level NP adjuncts only in the cases they show in the treebank (>= 5% of tokens)
            dist = case_dist.get(c, {})
            total = sum(dist.values()) or 1
            for case, k in dist.items():
                if case in FCFG_CASES and k / total >= 0.05:
                    L.append(f'ADJUNCT -> {sym(c)}[CASE={case}, NUM=?b]')
        else:
            L.append(f'ADJUNCT -> {sym(c)}')
    L += ['', '## Phrases']
    for lhs, alts in sorted(core.items()):
        if lhs.startswith('IP') or lhs in ('ROOT',):
            continue
        inside = lhs.startswith('NP') or lhs.startswith('WNP')
        head = np_feat_head(lhs) if inside else sym(lhs)
        if lhs == 'CONJP':
            head = 'CONJP[CASE=?c]'
        for a in alts:
            if len(a['rhs']) == 1 and a['rhs'][0] in ('CONJP', lhs):
                continue                                   # unary coordination/self chains
            if lhs == 'CONJP' and a['rhs'][0] != 'CONJ' and any(r.startswith('NP') for r in a['rhs']):
                continue                                   # rare asyndetic NP conjuncts: overgenerate
            if lhs == 'CONJP':
                # the case of a coordinated NP is shared by both conjuncts
                rhs = ' '.join(f'{sym(r)}[CASE=?c, NUM=?w]' if (r.startswith('NP') or r in AGREEING) else sym(r)
                               for r in a['rhs'])
                L.append(f'{head} -> {rhs}    % p={a["prob"]} n={a["count"]}')
                continue
            rhs = ' '.join(rhs_item(r, inside, lhs) for r in a['rhs'])
            if lhs == 'PP' and a['rhs'][:2] == ['P', 'NP']:
                rhs = 'P[GOV=?k] NP[CASE=?k, NUM=?w]' + (' ' + ' '.join(rhs_item(r, False) for r in a['rhs'][2:]) if len(a['rhs']) > 2 else '')
            L.append(f'{head} -> {rhs}    % p={a["prob"]} n={a["count"]}')
    L += ['', '## Word slots']
    L += [f"VFIN[NUM={n}] -> 'vfin.{n}'" for n in FCFG_NUMS]
    L += ["VINF -> 'vinf'", "VPTCP -> 'vptcp'"]
    for c in sorted(AGREEING):
        for case in FCFG_CASES:
            for n in FCFG_NUMS:
                L.append(f"{sym(c)}[CASE={case}, NUM={n}] -> '{sym(c).lower()}.{case}.{n}'")
    # prepositions: lexically specified case government
    for case in FCFG_CASES:
        L.append(f"P[GOV={case}] -> 'p.{case}'")
    L.append("P[GOV=?k] -> 'p'")
    used = set()
    for lhs, alts in core.items():
        for a in alts:
            used.update(a['rhs'])
    defined = {l.split(' ->')[0].split('[')[0] for l in L if ' -> ' in l}
    for u in sorted(used):
        s_ = sym(u)
        if s_ not in defined and u not in AGREEING and not u.startswith(('NP', 'IP', 'CP', 'PP', 'ADJP', 'ADVP', 'QP', 'CONJP',
                                                                         'WNP', 'WADVP', 'WADJP', 'WPP', 'PTP', 'INTJP', 'NUMP', 'FRAG', 'NX')):
            L.append(f"{s_} -> '{s_.lower()}'")
            defined.add(s_)
    for x in ('NEG', 'TO'):
        if x not in defined:
            L.append(f"{x} -> '{x.lower()}'")
    # categories used on right-hand sides but without rules of their own: drop those rules
    lines, changed = L, True
    while changed:
        defined = {l.split(' ->')[0].split('[')[0] for l in lines if ' -> ' in l}
        keep = []
        changed = False
        for l in lines:
            if ' -> ' not in l or l.startswith('%') or l.startswith('#'):
                keep.append(l)
                continue
            rhs = l.split(' -> ', 1)[1].split('%')[0]
            rhs_wo_q = re.sub(r"'[^']*'", '', rhs)
            syms_ = [w.split('[')[0] for w in re.findall(r"[A-Z][A-Za-z0-9_]*(?:\[[^\]]*\])?", rhs_wo_q)]
            if all(w in defined for w in syms_):
                keep.append(l)
            else:
                changed = True
        lines = keep
    final = []
    for l in lines:
        if l.startswith('% start'):
            final.append(l)
        elif l.startswith('%') or l.startswith('## '):
            final.append('# ' + l.lstrip('%# ').rstrip())
        elif '    % ' in l:
            rule, comment = l.split('    % ', 1)
            final.append(f'# {comment}')
            final.append(rule.rstrip())
        else:
            final.append(l.rstrip())
    Path(path).write_text('\n'.join(final) + '\n', encoding='utf-8')


# ─────────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────────

def main(psd_path, db_path, outdir):
    out = Path(outdir)
    out.mkdir(parents=True, exist_ok=True)
    raw = read_trees(psd_path)
    trees = []
    for t in raw:
        nodes = clean(t)
        if nodes:
            trees.append(nodes[0] if len(nodes) == 1 else Node('ROOT', children=nodes))

    # 1. grammar
    rules = count_rules(trees)
    full = {lhs: [{'rhs': list(r), 'count': c} for r, c in ctr.most_common()] for lhs, ctr in rules.items()}
    core = prune(rules)
    (out / 'grammar_full.json').write_text(json.dumps(full, ensure_ascii=False, indent=1), encoding='utf-8')
    (out / 'grammar_core.json').write_text(json.dumps(core, ensure_ascii=False, indent=1), encoding='utf-8')

    # 2. statistics
    frames = collections.defaultdict(collections.Counter)
    order = collections.defaultdict(collections.Counter)
    preps = collections.defaultdict(collections.Counter)
    casef = collections.defaultdict(collections.Counter)
    agree = collections.defaultdict(collections.Counter)
    for root in trees:
        clause_frames(root, frames, order)
        preposition_government(root, preps)
        case_by_function(root, casef)
        np_agreement(root, agree)

    # 3. lexicon + dictionary linkage
    index, notes = load_dictionary(db_path)
    lex = collections.defaultdict(lambda: {'tags': collections.Counter(), 'forms': collections.Counter()})
    for root in trees:
        for n in root.walk():
            if n.is_word():
                feat = '.'.join(f'{k}={v}' for k, v in sorted(n.feats.items()) if k not in ('finite',))
                lex[n.lemma]['tags'][n.cat] += 1
                lex[n.lemma]['forms'][f'{n.form}|{n.cat}|{feat}'] += 1
    lexicon, linked_tokens, total_tokens = {}, 0, 0
    for lemma, d in lex.items():
        base = d['tags'].most_common(1)[0][0]
        key = link_key(LEMMA_ALIASES.get(lemma, lemma))
        cands = index.get(key) or index.get('=' + key) or index.get('~' + loose_key(LEMMA_ALIASES.get(lemma, lemma)), [])
        entry = pick_entry(cands, base)
        n = sum(d['tags'].values())
        total_tokens += n
        if entry:
            linked_tokens += n
        lexicon[lemma] = {
            'count': n, 'tags': dict(d['tags']),
            'forms': [{'form': k.split('|')[0], 'tag': k.split('|')[1], 'feats': k.split('|')[2], 'count': c}
                      for k, c in d['forms'].most_common()],
            'dictionary': entry,
        }

    verb_frames = {}
    for lemma, ctr in sorted(frames.items(), key=lambda kv: -sum(kv[1].values())):
        entry = lexicon.get(lemma, {}).get('dictionary')
        verb_frames[lemma] = {
            'count': sum(ctr.values()),
            'frames': dict(ctr.most_common()),
            'dictionary': entry,
            'dictionary_notes': notes.get(entry['id']) if entry else None,
        }

    (out / 'verb_frames.json').write_text(json.dumps(verb_frames, ensure_ascii=False, indent=1), encoding='utf-8')
    (out / 'prepositions.json').write_text(json.dumps(
        {p: dict(c.most_common()) for p, c in sorted(preps.items(), key=lambda kv: -sum(kv[1].values()))},
        ensure_ascii=False, indent=1), encoding='utf-8')
    (out / 'case_by_function.json').write_text(json.dumps(
        {f: dict(c.most_common()) for f, c in sorted(casef.items(), key=lambda kv: -sum(kv[1].values()))},
        ensure_ascii=False, indent=1), encoding='utf-8')
    (out / 'word_order.json').write_text(json.dumps(
        {k: dict(v.most_common()) for k, v in order.items()}, ensure_ascii=False, indent=1), encoding='utf-8')
    (out / 'lexicon.json').write_text(json.dumps(lexicon, ensure_ascii=False, indent=1), encoding='utf-8')

    # 4. held-out coverage (90/10 split by sentence)
    rng = random.Random(42)
    idx = list(range(len(trees)))
    rng.shuffle(idx)
    cut = int(len(idx) * 0.9)
    train = [trees[i] for i in idx[:cut]]
    test = [trees[i] for i in idx[cut:]]
    train_core = prune(count_rules(train))
    core_sets = {lhs: {tuple(a['rhs']) for a in alts} for lhs, alts in train_core.items()}
    full_sets = {lhs: set(ctr) for lhs, ctr in count_rules(train).items()}
    cov = collections.defaultdict(lambda: collections.Counter())
    for root in test:
        for lhs, rhs, _ in productions(root):
            fam = lhs.split('-')[0]
            cov[fam]['total'] += 1
            cov[fam]['in_full'] += rhs in full_sets.get(lhs, ())
            cov[fam]['in_core'] += rhs in core_sets.get(lhs, ())
    coverage = {fam: {'productions': c['total'],
                      'seen_in_training_%': round(100 * c['in_full'] / c['total'], 1),
                      'in_pruned_core_%': round(100 * c['in_core'] / c['total'], 1)}
                for fam, c in sorted(cov.items(), key=lambda kv: -kv[1]['total'])}
    # clause-level: skeleton coverage (verbs + arguments, adjuncts factored out)
    tr_skel, _, _ = template_stats(train)
    te_skel, _, _ = template_stats(test)
    for cat in ('IP-MAT', 'IP-SUB', 'IP-INF'):
        total = sum(te_skel[cat].values())
        seen = sum(c for sk, c in te_skel[cat].items() if tr_skel[cat][sk] >= 1)
        seen2 = sum(c for sk, c in te_skel[cat].items() if tr_skel[cat][sk] >= 2)
        coverage[f'{cat} skeletons'] = {'clauses': total, 'seen_in_training_%': round(100 * seen / total, 1),
                                        'in_pruned_core_%': round(100 * seen2 / total, 1)}
    (out / 'coverage.json').write_text(json.dumps(coverage, ensure_ascii=False, indent=1), encoding='utf-8')

    skel, fields, adj_count = template_stats(trees)
    templates = {}
    for cat in sorted(skel):
        total = sum(skel[cat].values())
        templates[cat] = {
            'skeletons': [{'pattern': list(k), 'count': c, 'prob': round(c / total, 5)}
                          for k, c in skel[cat].most_common() if c >= 2],
            'adjunct_fields': dict(fields[cat].most_common()),
            'adjuncts_per_clause': {str(k): v for k, v in sorted(adj_count[cat].items())},
        }
    (out / 'clause_templates.json').write_text(json.dumps(templates, ensure_ascii=False, indent=1), encoding='utf-8')

    adjunct_cats = collections.Counter()
    for root in trees:
        for n in root.walk():
            if not n.is_word() and n.cat.startswith('IP'):
                for c in n.children:
                    if not c.is_word() and 'PRN' not in c.flags and clause_symbol(c) == 'ADJUNCT':
                        adjunct_cats[c.cat] += 1
    clause_np_cases = collections.defaultdict(collections.Counter)
    for root in trees:
        for n in root.walk():
            if not n.is_word() and n.cat.startswith('IP'):
                for c in n.children:
                    if not c.is_word() and c.cat.startswith('NP') and clause_symbol(c) == 'ADJUNCT':
                        clause_np_cases[c.cat][np_features(c).get('case', '?')] += 1
    export_fcfg(core, templates, [c for c, k in adjunct_cats.most_common() if k >= 20], preps,
                out / 'old_saxon_core.fcfg', {k: dict(v) for k, v in clause_np_cases.items()})

    summary = {
        'sentences': len(trees),
        'tokens': total_tokens,
        'categories': len(rules),
        'productions_full': sum(len(c) for c in rules.values()),
        'productions_core': sum(len(a) for a in core.values()),
        'lemmas': len(lexicon),
        'lemma_tokens_linked_to_dictionary_%': round(100 * linked_tokens / total_tokens, 1),
        'lemma_types_linked_%': round(100 * sum(1 for v in lexicon.values() if v['dictionary']) / len(lexicon), 1),
        'np_agreement': {k: dict(v) for k, v in agree.items()},
    }
    (out / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding='utf-8')
    return summary


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    print(json.dumps(main(*sys.argv[1:]), ensure_ascii=False, indent=1))
