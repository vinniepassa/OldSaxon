# Old Saxon grammar (step 1 of the Translator generator)

This folder builds a probabilistic, feature-annotated grammar of Old Saxon from the
**Heliand Parsed Database** (HeliPaD; Walkden 2015, CC BY 4.0) and links every lemma to
`old_saxon_tiefenbach.db`. It is the first stage of this pipeline:

CFG → generate candidates → gloss with the dictionary → score English coherence → filter → parallel pairs

## Running it

```
pip install nltk
python3 extract_grammar.py heliand.psd old_saxon_tiefenbach.db out/   # build the grammar (about 20 s)
python3 test_fcfg.py                                        # 13 structural checks with NLTK
python3 generate.py out/ 20 7                               # demo: 20 clauses, random seed 7
```

## How the grammar is built

1. **Cleaning.** The script reads the Penn-style trees and removes IDs, punctuation and empty
   categories (`*pro*`, `*T*`, `*ICH*`, `*con*`, `0`). It splits NEG+verb fusions. Each tag is
   broken into a category plus features, for example `N^D^PL` becomes N with case dat and num pl.
   Verbs also carry tense, mood, person, number and the gi- prefix.
2. **Phrase rules.** Rules are counted from the cleaned trees. Each category keeps the rules
   that make up 95% of its probability mass and occur at least twice. This is `grammar_core.json`.
3. **Clauses use a topological-field model.** HeliPaD has no VP, so a clause is a flat string.
   The grammar does not memorise whole strings. It treats a clause as a **skeleton** (finite
   verb, non-finite verbs and arguments, in attested order) plus three **adjunct fields**:
   prefield, middle field and postfield. Each field holds zero or more adverbials, PPs and
   oblique NPs. This raised clause coverage from 39% to over 90%.
4. **Features.** The FCFG export adds these constraints:
   - subject is nominative and agrees in number with the finite verb
   - direct object is accusative or genitive
   - indirect object is dative
   - subject of an accusative-with-infinitive clause is accusative
   - determiner, adjective and noun share case and number inside an NP
   - each preposition governs the cases it governs in the corpus (`prepositions.json`)
   - both conjuncts of a coordinated NP share case
5. **Verb frames.** Every verb lemma gets its attested argument frames with counts, for example
   *sehan*: `SBJ OB1:acc` ×37 and `SBJ IP-INF` ×30. These are the selectional skeletons that
   the generator draws from.

## Results

| Measure | Value |
|---|---|
| Corpus | 3,549 sentences, 46,259 tokens |
| NP rules covered (held-out 10%) | 94.0% |
| PP rules covered | 96.6% |
| CP rules covered | 93.5% |
| Main-clause skeletons covered | 92.3% |
| Subordinate-clause skeletons covered | 86.4% |
| Lemma tokens linked to `old_saxon_tiefenbach.db` | 96.7% (most of the rest are proper names, which Tiefenbach lists separately) |
| NP-internal case/number agreement in the corpus | 99.9% |
| NLTK structural checks | 13/13 |

Word order in the corpus:

- Main clauses: V2 1,567, V1 1,507, V3+ 456, verb-final 116.
- Subordinate clauses are mostly verb-late.

The grammar reproduces this distribution through the skeleton probabilities.

## Files in `out/`

| File | Contents |
|---|---|
| `old_saxon_core.fcfg` | NLTK FeatureGrammar, about 1,400 rules. Terminals are slots (`n.dat.sg`, `vfin.pl`, `p.dat`) that the generator fills with real words. |
| `grammar_core.json` / `grammar_full.json` | Pruned and full PCFG with counts and probabilities |
| `clause_templates.json` | Clause skeletons per clause type, with probabilities |
| `verb_frames.json` | Argument frames per verb, with dictionary linkage |
| `prepositions.json` | Case government per preposition |
| `case_by_function.json` | Case distribution per grammatical function |
| `word_order.json` | Verb-position statistics |
| `lexicon.json` | Every attested form, with features, counts and its dictionary entry |
| `coverage.json`, `summary.json` | Evaluation figures |
| `sample_sentences.json` | Output of `generate.py` |

## Notes for the next stage

- **Generation should not use NLTK.** The empty adjunct fields make the grammar very ambiguous,
  so NLTK's chart parsers are slow on clauses longer than a few words. That doesn't affect
  generation. `generate.py` samples top-down: verb, then frame, then skeleton, then NP fillers,
  which is linear time. The `.fcfg` is still useful for checking and documenting constraints.
- **Gender is missing from HeliPaD.** Article and adjective agreement in gender comes from the
  dictionary's gender column. The article table is in `generate.py`; for adjectives, use the
  app's declension engine.
- **The demo uses only attested forms.** Forms the corpus lacks can come from the
  Declinator and Conjugator engines (`declensionEngine.js`, `conjugationEngine.js`).
- **Semantic oddities are expected at this stage.** Output such as *gifrumida thia cumi hie*
  ('he promoted the arrivals') is grammatical but odd. Filtering it is the job of the
  VerbNet, WordNet and PMI scorer that comes next. The interlinear gloss is that scorer's input.

Data: HeliPaD, George Walkden (2015), *The HeliPaD: a parsed corpus of Old Saxon*,
International Journal of Corpus Linguistics 21(4), CC BY 4.0.
