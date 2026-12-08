"""Sanity checks of the exported NLTK grammar on short inputs.
Each test asks whether ANY parse contains a given structure, so that legitimate
alternative readings (Old Saxon allows null subjects, pronominal demonstratives …)
do not mask agreement errors."""
from nltk.grammar import FeatureGrammar
from nltk.parse.featurechart import FeatureChartParser
from nltk.featstruct import TYPE
from nltk.grammar import FeatStructNonterminal

g = FeatureGrammar.fromstring(open('out/old_saxon_core.fcfg', encoding='utf-8').read())
print('grammar loaded:', len(g.productions()), 'productions')
p = FeatureChartParser(g)

def cat(t):
    return t.label()[TYPE]

def has(tree, parent, leaves):
    """Is there a node of category `parent` whose leaves are exactly `leaves`?"""
    for st in tree.subtrees():
        if cat(st) == parent and st.leaves() == leaves:
            return True
    return False

def any_parse(toks, parent=None, leaves=None):
    for t in p.parse(toks):
        if parent is None or has(t, parent, leaves):
            return True
    return False

tests = [
    ('V1 main clause  (quam he)',             ['vfin.sg', 'pro.nom.sg'], 'NP_SBJ', ['pro.nom.sg'], True),
    ('V2 main clause  (he quam)',             ['pro.nom.sg', 'vfin.sg'], 'NP_SBJ', ['pro.nom.sg'], True),
    ('plural agreement (quāmun sia)',         ['vfin.pl', 'pro.nom.pl'], 'NP_SBJ', ['pro.nom.pl'], True),
    ('number mismatch as subject',            ['vfin.sg', 'pro.nom.pl'], 'NP_SBJ', ['pro.nom.pl'], False),
    ('accusative cannot be subject',          ['vfin.sg', 'pro.acc.sg'], 'NP_SBJ', ['pro.acc.sg'], False),
    ('…but can be object (null subject)',     ['vfin.sg', 'pro.acc.sg'], 'NP_OB1', ['pro.acc.sg'], True),
    ('dative object = OB2',                   ['vfin.sg', 'pro.nom.sg', 'pro.dat.sg'], 'NP_OB2', ['pro.dat.sg'], True),
    ('NP agreement d.nom + n.nom',            ['d.nom.sg', 'n.nom.sg', 'vfin.sg'], 'NP_SBJ', ['d.nom.sg', 'n.nom.sg'], True),
    ('NP case clash d.acc + n.nom',           ['d.acc.sg', 'n.nom.sg', 'vfin.sg'], 'NP_SBJ', ['d.acc.sg', 'n.nom.sg'], False),
    ('NP number clash d.nom.pl + n.nom.sg',   ['d.nom.pl', 'n.nom.sg', 'vfin.sg'], 'NP_SBJ', ['d.nom.pl', 'n.nom.sg'], False),
    ('preposition governs dative',            ['vfin.sg', 'pro.nom.sg', 'p.dat', 'n.dat.sg'], 'PP', ['p.dat', 'n.dat.sg'], True),
    ('dative preposition + accusative noun',  ['vfin.sg', 'pro.nom.sg', 'p.dat', 'n.acc.sg'], 'PP', ['p.dat', 'n.acc.sg'], False),
    ('subordinate clause, verb-final',        ['c', 'pro.nom.sg', 'pro.acc.sg', 'vfin.sg'], 'IP_SUB', ['pro.nom.sg', 'pro.acc.sg', 'vfin.sg'], True),
]
passed = 0
for name, toks, parent, leaves, expected in tests:
    try:
        if parent == 'IP_SUB':
            sub = FeatureChartParser(FeatureGrammar(FeatStructNonterminal('CP_THT'), g.productions()))
            r = any(has(t, 'IP_SUB', leaves) for t in sub.parse(toks))
        else:
            r = any_parse(toks, parent, leaves)
    except TimeoutError:
        r = 'timeout'
    ok = r == expected
    passed += ok
    print(f"{'PASS' if ok else 'FAIL'}  {name:40} {'structure found' if r is True else 'not found' if r is False else r}")
print(f'{passed}/{len(tests)} checks passed')
