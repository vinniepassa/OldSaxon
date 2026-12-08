"""Stage 3 of the pipeline: English-side semantic coherence scoring, calibration and filtering.

    python3 score.py data/candidates.jsonl data/heliand_roles.jsonl data/cooc.json data/scored

For every relation in a record (verb–subject, verb–object, verb–dative, adjective–noun,
possessed–possessor, preposition–noun) three signals are computed on the English glosses:

  vn    VerbNet selectional restrictions of the verb's thematic roles (+animate, +human,
        +concrete, …) checked against the noun's WordNet hypernyms        → +1 / 0 / −1
  wup   Wu-Palmer similarity between the noun and the head's prototypical arguments
        (the nouns it most often takes in the King James Bible + Brown corpus)   → 0 … 1
  pmi   pointwise mutual information of the (head, dependent) pair in the same corpus,
        from spaCy dependency parses (build_cooc.py)                        → scaled to ≈ −1 … 1

Calibration: a logistic regression learns how to weigh these signals by telling real Heliand
clauses (positives) from the same clauses with their arguments shuffled between clauses
(negatives). Its probability is the coherence score; the acceptance threshold is the score
that keeps 70% of real Heliand clauses (configurable).

Outputs in OUTDIR:
  scored.jsonl        every candidate with its features and coherence score
  accepted.jsonl      candidates above the threshold  ← the parallel corpus
  report.json         AUC, threshold, acceptance rate, feature weights
"""
import json, math, random, sys, os
from collections import defaultdict, Counter
from functools import lru_cache

import numpy as np
from nltk.corpus import wordnet as wn, verbnet as vn
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

RNG = random.Random(13)
KEEP_REAL = float(os.environ.get('KEEP_REAL', '0.70'))

PREP_EN = {'an': 'in', 'te': 'to', 'to': 'to', 'mid': 'with', 'fan': 'from', 'undar': 'among', 'thurh': 'through',
           'aftar': 'after', 'ovar': 'over', 'obar': 'over', 'for': 'before', 'fora': 'before', 'bi': 'by',
           'with': 'against', 'umbi': 'around', 'at': 'at', 'uppan': 'upon', 'binnan': 'within', 'ant': 'until'}
PRON_LEMMA = {'1sg': 'I', '2sg': 'you', '1pl': 'we', '2pl': 'you', '3sgm': 'he', '3sgf': 'she', '3sgn': 'it', '3pl': 'they',
              '1du': 'we', '2du': 'you'}
PRON_CLASS = {'1sg': 'person.n.01', '2sg': 'person.n.01', '1pl': 'person.n.01', '2pl': 'person.n.01',
              '3sgm': 'person.n.01', '3sgf': 'person.n.01', '1du': 'person.n.01', '2du': 'person.n.01'}

# VerbNet restriction → WordNet synsets that satisfy it
SELRESTR = {
    'animate': ['living_thing.n.01', 'organism.n.01', 'person.n.01', 'social_group.n.01', 'spiritual_being.n.01'],
    'human': ['person.n.01', 'people.n.01', 'social_group.n.01', 'spiritual_being.n.01'],
    'organization': ['organization.n.01', 'social_group.n.01'],
    'concrete': ['physical_entity.n.01'],
    'abstract': ['abstraction.n.06', 'psychological_feature.n.01'],
    'location': ['location.n.01', 'region.n.01', 'structure.n.01', 'body_of_water.n.01'],
    'region': ['location.n.01', 'region.n.01'],
    'place': ['location.n.01', 'structure.n.01'],
    'comestible': ['food.n.01', 'food.n.02', 'beverage.n.01'],
    'solid': ['solid.n.01', 'artifact.n.01', 'object.n.01'],
    'body_part': ['body_part.n.01'],
    'animal': ['animal.n.01'],
    'plant': ['plant.n.02'],
    'communication': ['communication.n.02', 'message.n.02', 'speech.n.01', 'text.n.01'],
    'garment': ['clothing.n.01'],
    'container': ['container.n.01'],
    'currency': ['money.n.01', 'currency.n.01'],
    'idea': ['idea.n.01', 'cognition.n.01'],
    'machine': ['machine.n.01', 'device.n.01'],
    'vehicle': ['vehicle.n.01', 'vessel.n.02'],
    'time': ['time_period.n.01', 'time.n.05'],
    'force': ['force.n.04', 'natural_phenomenon.n.01'],
    'substance': ['substance.n.01', 'substance.n.07', 'matter.n.03'],
    'sound': ['sound.n.01', 'sound.n.04'],
    'weapon': ['weapon.n.01'],
}
SUBJ_ROLES = {'Agent', 'Experiencer', 'Actor', 'Actor1', 'Cause', 'Pivot', 'Stimulus_subj', 'Theme1'}
OBJ_ROLES = {'Theme', 'Patient', 'Topic', 'Stimulus', 'Product', 'Patient1', 'Theme2', 'Attribute', 'Material'}
DAT_ROLES = {'Recipient', 'Beneficiary', 'Destination', 'Goal', 'Source', 'Co-Agent'}


def head_noun(s):
    if not s:
        return None
    s = s.split(' of ')[0].strip()
    return s.split(' ')[-1].lower()


def head_verb(s):
    return s.split(' ')[0].lower() if s else None


def head_adj(s):
    return s.split(' ')[-1].lower() if s else None


# ── corpus statistics ──────────────────────────────────────────────

class Cooc:
    def __init__(self, path):
        d = json.load(open(path))
        self.pairs, self.h, self.d, self.n, self.top = {}, {}, {}, {}, {}
        for rel in ('subj', 'obj', 'iobj', 'amod', 'poss'):
            pairs = {tuple(k.split('|')): c for k, c in d[rel].items()}
            self._index(rel, pairs)
        pp = Counter()
        for k, c in d['prep'].items():
            _, p, n = k.split('|')
            pp[(p, n)] += c
        self._index('pp', dict(pp))

    def _index(self, rel, pairs):
        h, dd, top = Counter(), Counter(), defaultdict(list)
        for (a, b), c in pairs.items():
            h[a] += c
            dd[b] += c
            top[a].append((c, b))
        self.pairs[rel], self.h[rel], self.d[rel], self.n[rel] = pairs, h, dd, sum(h.values())
        self.top[rel] = {a: [b for c, b in sorted(v, reverse=True)[:12] if c >= 2] for a, v in top.items()}

    def build_supersense(self):
        """P(supersense | head) per relation, for class-based selectional association."""
        self.ss_h, self.ss = {}, {}
        for rel, pairs in self.pairs.items():
            by_h, tot = defaultdict(Counter), Counter()
            for (a, b), c in pairs.items():
                ss = supersense(b)
                if ss:
                    by_h[a][ss] += c
                    tot[ss] += c
            self.ss_h[rel], self.ss[rel] = by_h, tot

    def selassoc(self, rel, a, b):
        ss = supersense(b)
        h = self.ss_h[rel].get(a)
        if not ss or not h or sum(h.values()) < 5:
            return None
        k = len(self.ss[rel]) or 1
        p_h = (h[ss] + 0.5) / (sum(h.values()) + 0.5 * k)
        p = (self.ss[rel][ss] + 0.5) / (sum(self.ss[rel].values()) + 0.5 * k)
        return max(-4.0, min(4.0, math.log2(p_h / p))) / 4.0

    def pmi(self, rel, a, b):
        ch, cd = self.h[rel].get(a, 0), self.d[rel].get(b, 0)
        if ch < 3 or cd < 3:
            return None
        c = self.pairs[rel].get((a, b), 0)
        v = math.log2((c + 0.5) * self.n[rel] / (ch * cd))
        return max(-6.0, min(8.0, v)) / 6.0

    def prototypes(self, rel, a):
        return self.top[rel].get(a, [])


PRON_SS = {'I': 'noun.person', 'you': 'noun.person', 'we': 'noun.person', 'he': 'noun.person', 'she': 'noun.person'}


@lru_cache(maxsize=None)
def supersense(w):
    if w in PRON_SS:
        return PRON_SS[w]
    syn = noun_synsets(w)
    return syn[0].lexname() if syn else None


@lru_cache(maxsize=None)
def noun_synsets(w):
    return tuple(wn.synsets(w, pos=wn.NOUN)[:2])


@lru_cache(maxsize=None)
def hyper_names(w):
    names = set()
    for s in noun_synsets(w):
        for path in s.hypernym_paths():
            names.update(x.name() for x in path)
    return frozenset(names)


@lru_cache(maxsize=2_000_000)
def wup_pair(a, b):
    best = 0.0
    for x in noun_synsets(a):
        for y in noun_synsets(b):
            s = x.wup_similarity(y) or 0.0
            if s > best:
                best = s
    return best


def wup_proto(cooc, rel, head, noun):
    protos = [p for p in cooc.prototypes(rel, head) if p != noun and noun_synsets(p)]
    if not protos or not noun_synsets(noun):
        return None
    return max(wup_pair(noun, p) for p in protos)


@lru_cache(maxsize=None)
def verb_restrictions(verb):
    """{'subj': [restr…], 'obj': […], 'dat': […]} — each restr is (value '+'/'-', type)."""
    out = defaultdict(list)
    try:
        ids = vn.classids(lemma=verb)
    except Exception:
        ids = []
    for cid in ids[:3]:
        try:
            cls = vn.vnclass(cid)
        except Exception:
            continue
        for role in cls.findall('THEMROLES/THEMROLE'):
            t = role.get('type')
            slot = 'subj' if t in SUBJ_ROLES else 'obj' if t in OBJ_ROLES else 'dat' if t in DAT_ROLES else None
            if not slot:
                continue
            rs = [(r.get('Value'), r.get('type')) for r in role.findall('SELRESTRS/SELRESTR')]
            rs = [r for r in rs if r[1] in SELRESTR]
            if rs and rs not in out[slot]:
                out[slot].append(rs)
    return dict(out)


def vn_check(verb, slot, noun_or_pron):
    rs_sets = verb_restrictions(verb).get(slot)
    if not rs_sets:
        return None
    if noun_or_pron.startswith('PRON:'):
        cls = PRON_CLASS.get(noun_or_pron[5:])
        if not cls:
            return None
        hyp = frozenset(x.name() for x in wn.synset(cls).hypernym_paths()[0]) | {cls}
    else:
        hyp = hyper_names(noun_or_pron)
        if not hyp:
            return None
    best = -1.0
    for rs in rs_sets:                         # any VerbNet class may license the argument
        ok = True
        for val, typ in rs:
            sat = any(s in hyp for s in SELRESTR[typ])
            if (val == '+' and not sat) or (val == '-' and sat):
                ok = False
        best = max(best, 1.0 if ok else -1.0)
    return best


# ── features ───────────────────────────────────────────────────────

def relations(rec):
    r = rec['roles']
    v = head_verb(r.get('verb'))
    out = []
    for role, rel, slot in (('sbj', 'subj', 'subj'), ('ob1', 'obj', 'obj'), ('ob2', 'iobj', 'dat')):
        x = r.get(role)
        if not x or not v:
            continue
        if x.startswith('PRON:'):
            out.append((rel, slot, v, x, PRON_LEMMA.get(x[5:])))
        else:
            n = head_noun(x)
            out.append((rel, slot, v, n, n))
    p = rec['pairs']
    for a, n in p.get('amod', []):
        out.append(('amod', None, head_adj(a), head_noun(n), head_noun(n)))
    for n, g in p.get('poss', []):
        if g and not g.startswith('PRON:'):
            out.append(('poss', None, head_noun(n), head_noun(g), head_noun(g)))
    for prep, n in p.get('pp', []):
        e = prep if rec.get('lang') == 'en' else PREP_EN.get(prep)
        if n and not n.startswith('PRON:') and e:
            out.append(('pp', None, e, head_noun(n), head_noun(n)))
    return out


FEATS = ['pmi_mean', 'pmi_min', 'wup_mean', 'wup_min', 'vn_mean', 'vn_min', 'sa_mean', 'sa_min',
         'n_pmi', 'n_wup', 'n_vn', 'n_rel']


def features(rec, cooc):
    pmis, wups, vns, sas, detail = [], [], [], [], []
    for rel, slot, h, dep, dep_lemma in relations(rec):
        pm = cooc.pmi(rel, h, dep_lemma) if dep_lemma else None
        wu = wup_proto(cooc, rel, h, dep) if dep and not dep.startswith('PRON:') else None
        vc = vn_check(h, slot, dep) if slot and dep else None
        sa = cooc.selassoc(rel, h, dep_lemma) if dep_lemma else None
        if sa is not None:
            sas.append(sa)
        if pm is not None:
            pmis.append(pm)
        if wu is not None:
            wups.append(wu)
        if vc is not None:
            vns.append(vc)
        detail.append({'rel': rel, 'head': h, 'dep': dep, 'pmi': None if pm is None else round(pm, 3),
                       'wup': None if wu is None else round(wu, 3), 'vn': vc,
                       'sa': None if sa is None else round(sa, 3)})
    f = {
        'pmi_mean': float(np.mean(pmis)) if pmis else 0.0, 'pmi_min': min(pmis) if pmis else 0.0,
        'wup_mean': float(np.mean(wups)) if wups else 0.5, 'wup_min': min(wups) if wups else 0.5,
        'vn_mean': float(np.mean(vns)) if vns else 0.0, 'vn_min': min(vns) if vns else 0.0,
        'sa_mean': float(np.mean(sas)) if sas else 0.0, 'sa_min': min(sas) if sas else 0.0,
        'n_pmi': len(pmis), 'n_wup': len(wups), 'n_vn': len(vns), 'n_rel': len(detail),
    }
    return f, detail


def shuffled(records):
    """Negative examples: real clauses whose arguments are swapped between clauses."""
    pools = defaultdict(list)
    for r in records:
        for k in ('sbj', 'ob1', 'ob2'):
            if r['roles'].get(k) and not r['roles'][k].startswith('PRON:'):
                pools[k].append(r['roles'][k])
        for k in ('amod', 'poss', 'pp'):
            pools[k].extend(r['pairs'].get(k, []))
    out = []
    for r in records:
        roles = dict(r['roles'])
        for k in ('sbj', 'ob1', 'ob2'):
            if roles.get(k) and not roles[k].startswith('PRON:'):
                roles[k] = RNG.choice(pools[k])
        pairs = {}
        for k in ('amod', 'poss', 'pp'):
            pairs[k] = [[a, RNG.choice(pools[k])[1]] for a, _ in r['pairs'].get(k, [])]
        out.append({'roles': roles, 'pairs': pairs, 'lang': r.get('lang')})
    return out


def informative(r):
    return any(d and not d.startswith('PRON:') for _, _, _, d, _ in relations(r))


def main(cand_path, real_path, cooc_path, outdir, heldout_path='data/heldout_clauses.jsonl'):
    os.makedirs(outdir, exist_ok=True)
    cooc = Cooc(cooc_path)
    cooc.build_supersense()
    # calibration set: natural English clauses held out from the co-occurrence counts.
    # Only clauses with at least one nominal (non-pronoun) relation say anything about coherence.
    real = [json.loads(l) for l in open(heldout_path, encoding='utf-8')]
    real = [r for r in real if informative(r)]
    RNG.shuffle(real)
    real = real[:6000]
    heliand = [r for r in (json.loads(l) for l in open(real_path, encoding='utf-8')) if informative(r)]
    cands = [json.loads(l) for l in open(cand_path, encoding='utf-8')]
    print(f'{len(real)} calibration clauses, {len(heliand)} Heliand clauses, {len(cands)} candidates', file=sys.stderr)

    vec = lambda f: [f[k] for k in FEATS]
    neg = shuffled(real)
    X = np.array([vec(features(r, cooc)[0]) for r in real] + [vec(features(r, cooc)[0]) for r in neg])
    y = np.array([1] * len(real) + [0] * len(neg))
    idx = np.arange(len(y))
    RNG.shuffle(idx)
    cut = int(len(idx) * 0.8)
    tr, te = idx[:cut], idx[cut:]
    model = LogisticRegression(max_iter=2000, C=1.0).fit(X[tr], y[tr])
    auc = roc_auc_score(y[te], model.predict_proba(X[te])[:, 1])
    model = LogisticRegression(max_iter=2000, C=1.0).fit(X, y)
    p_real = model.predict_proba(X[: len(real)])[:, 1]
    p_neg = model.predict_proba(X[len(real):])[:, 1]
    threshold = float(np.quantile(p_real, 1 - KEEP_REAL))
    hneg = shuffled(heliand)
    ph = model.predict_proba(np.array([vec(features(r, cooc)[0]) for r in heliand]))[:, 1]
    phn = model.predict_proba(np.array([vec(features(r, cooc)[0]) for r in hneg]))[:, 1]
    auc_h = roc_auc_score([1] * len(ph) + [0] * len(phn), list(ph) + list(phn))
    print(f'Heliand (dictionary-glossed) real vs shuffled AUC: {auc_h:.3f}; '
          f'{np.mean(ph >= threshold):.0%} of real Heliand clauses pass', file=sys.stderr)
    print(f'held-out AUC real vs shuffled: {auc:.3f}; threshold {threshold:.3f} '
          f'(keeps {KEEP_REAL:.0%} real, {np.mean(p_neg >= threshold):.0%} shuffled)', file=sys.stderr)

    scored = open(f'{outdir}/scored.jsonl', 'w', encoding='utf-8')
    acc = open(f'{outdir}/accepted.jsonl', 'w', encoding='utf-8')
    n_acc = 0
    scores = []
    for i, r in enumerate(cands):
        f, detail = features(r, cooc)
        p = float(model.predict_proba(np.array([vec(f)]))[0, 1])
        scores.append(p)
        r['coherence'] = round(p, 4)
        r['features'] = {k: round(v, 3) if isinstance(v, float) else v for k, v in f.items()}
        r['relations'] = detail
        line = json.dumps(r, ensure_ascii=False)
        scored.write(line + '\n')
        if p >= threshold:
            acc.write(line + '\n')
            n_acc += 1
        if i % 5000 == 0:
            print(f'  {i}/{len(cands)}', file=sys.stderr)
    report = {
        'calibration_clauses': len(real), 'heliand_clauses': len(heliand), 'candidates': len(cands), 'accepted': n_acc,
        'acceptance_rate': round(n_acc / max(1, len(cands)), 3),
        'calibration': 'natural English clauses held out from the KJV + Brown co-occurrence counts',
        'heldout_auc_real_vs_shuffled': round(auc, 3), 'threshold': round(threshold, 4),
        'heliand_glossed_auc_real_vs_shuffled': round(auc_h, 3),
        'heliand_glossed_pass_rate': round(float(np.mean(ph >= threshold)), 3),
        'keep_real': KEEP_REAL, 'shuffled_pass_rate': round(float(np.mean(p_neg >= threshold)), 3),
        'mean_score': {'real': round(float(p_real.mean()), 3), 'shuffled': round(float(p_neg.mean()), 3),
                       'candidates': round(float(np.mean(scores)), 3)},
        'weights': dict(zip(FEATS, [round(float(w), 3) for w in model.coef_[0]])),
        'intercept': round(float(model.intercept_[0]), 3),
    }
    json.dump(report, open(f'{outdir}/report.json', 'w'), indent=1)
    print(json.dumps(report, indent=1), file=sys.stderr)


if __name__ == '__main__':
    main(*sys.argv[1:5])
