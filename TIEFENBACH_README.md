# Old Saxon Tools: switching to Tiefenbach's dictionary

The Declinator, the Conjugator and the Translator now read their data from
`old_saxon_tiefenbach.db`. This database was extracted from Heiko Tiefenbach, *Altsächsisches
Handwörterbuch / A Concise Old Saxon Dictionary* (De Gruyter, 2010). Köbler's database is kept
as `old_saxon_koebler.db`, and no code reads it.

## Installation

1. In `public/`, rename `old_saxon.db` to `old_saxon_koebler.db`. Nothing loads it any more.
2. Copy `public/old_saxon_tiefenbach.db` into `public/`.
3. Copy `public/translator/*.json` over the existing files. They hold the Heliand data, the
   synonyms and a new 12,000-pair translation memory, all rebuilt from the Tiefenbach database.
4. Copy the files in `src/` over the existing ones, keeping the same paths:
   - `src/lib/oldSaxonDb.js`
   - `src/lib/declensionEngine.js`
   - `src/lib/conjugationEngine.js`
   - `src/lib/oldSaxonVerbs.js`
   - `src/lib/translator/*.js`
   - `src/pages/About.js`, `Declinator.js`, `Conjugator.js`, `Translator.js`
5. Replace `translator_pipeline/` with the copy in this package. It now reads
   `../public/old_saxon_tiefenbach.db`; run it with `python run_pipeline.py` as before.

The database is 1.9 MB, so the browser download stays as small as before.

## What changed in the app

| Area | Change |
|---|---|
| `oldSaxonDb.js` | Loads `old_saxon_tiefenbach.db`. Maps Tiefenbach's word classes (pronouns, articles, numerals) to the engines' categories. |
| Spelling | Tiefenbach writes plain *e* where Köbler wrote *ė* (*hebbian*, *seggian*, *endi*). The engines now print *e*, and print *ė* only for a lemma that contains it. Tiefenbach writes *v*, not *ƀ* (*gevan*, *havda*). |
| `oldSaxonVerbs.js`, `conjugationEngine.js` | Lookups of irregular verbs accept both spellings, so *hebbian / hėbbian* and *seggian / sėggian* resolve. |
| Declinator / Conjugator | The examples use Tiefenbach's headwords (*geva*, *thesa*, *gevan*, *salvon*, *hebbian*, …). Every example resolves and inflects. |
| Translator | Uses Tiefenbach's English glosses. It accepts the spelling variants of the normalised Heliand editions (*iungron* = *jungron*, *jungarun* = *jungrun*). A word typed with length marks prefers the lemma with the same marks (*gōdo* → *gōd* 'good', not *god* 'God'). Numerals agree with their noun (*one man* → *ên mann*). |
| About | Names Tiefenbach (2010) as the lexical source and notes that Köbler's dictionary was the source of earlier versions. |

Engine coverage on the new database:

| | Köbler (old) | Tiefenbach (new) |
|---|---|---|
| Entries | 8,591 | 6,663 |
| Nouns and adjectives declinable | 5,412 / 5,424 | 4,538 / 4,552 |
| Verbs conjugable | 1,687 / 1,723 | 1,526 / 1,564 |
| Heliand tokens linked to the dictionary | 99.2 % | 97.0 % |

Tiefenbach has fewer entries because it does not repeat every spelling variant as its own
headword; variants are kept in `variant_spellings` and in the `forms` table instead. Most
unlinked Heliand tokens are proper names: Tiefenbach lists names in a separate section, which was
not imported.

Translator evaluation on 1,000 held-out pairs (`translator_pipeline/results/evaluation.txt`):

- Old Saxon → English: 68.3 % exact, word F1 0.94.
- English → Old Saxon: word F1 0.71.

## Database structure

The `entries` table keeps all the columns the app already used: `lemma`, `pos_code`, `gender`,
`stem_class`, `modern_english`, `modern_german`, `frequency`, and so on. The Tiefenbach-specific
columns are:

| Column | Content |
|---|---|
| `grammatical_notes` | Tiefenbach's original label: `m-a`, `f-ō`, `v-3`, `v-II`, `adj-ja/jō`, `ptps`, … |
| `homograph` | Superscript number (gōd¹ adjective, gōd² noun). |
| `is_reconstructed` | 1 for non-bold headwords, which are not attested in Old Saxon (normalised or reconstructed). |
| `loanword_source` | `OE` or `OHG` for Tiefenbach's # and + headwords. |
| `notes` | Idioms. ◊ separates German from English, as in the printed book. |
| `attestations`, `latin` | The • attestation section and the Latin equivalents. |
| `tiefenbach_page` | Page in the printed dictionary. |

Two further tables:

- `forms` holds the 2,616 cross-references (form → headword).
- `meta` records the source.

## How the extraction was done, and how far to trust it

**OCR.** The PDF's own text layer (PolyOCR) and Tesseract 5 with the `script/Latin` model were
merged word by word. Each one fixes the other's typical errors:

- PolyOCR collapses doubled letters (*gram* for *gramm*).
- Tesseract drops or duplicates macrons and circumflexes.

**Headword checks.** Every headword was checked against Tiefenbach's reverse index and the
cross-reference targets, which give two independent printings of the same word.

- I read 304 disagreements visually from the page images and corrected them by hand. The
  corrections are in `tiefenbach_extraction/review/`.
- A random sample of 30 accepted headwords, checked against the scans, was 30/30 correct.

**Structural details.**

- Bold vs. non-bold headwords were told apart by measuring stroke width. This drives
  `is_reconstructed`.
- Word classes follow the infinitive where the OCR confused v-1 / v-I / v-II. For example, every
  verb in *-on* is weak class II, so *minnion* is weak II.
- i-stems are split by shape: *wini* is a short i-stem; *gast* and *liud* are long i-stems
  (→ *gesti*, *liudi*).

**Glosses.** The German and English glosses were cleaned in a second pass.

- The Latin OCR model has no umlauts and reads some letters as stray glyphs (đ ł ħ í Å). Each
  repaired word was checked against German and English word lists: *Ubeltat* → *Übeltat*,
  *ħereit* → *bereit*, *Machi* → *Macht*.
- The ◊ between German and English was often read as junk (`{Ô`, `$0`, `%9`, `Ñ`). It is now
  recognised, so German and English sit in their own fields.

**Known limits.**

- About 150 headwords of the reverse index are missing. They are mostly lines the OCR destroyed
  and Medieval Latin (*mlat*) words.
- The names section (pp. 531–543) is not included.
- Some glosses still contain OCR noise. This is rare in the headwords, which were checked
  twice, and commoner in long German glosses and in the attestation and Latin fields, which were
  not proof-read.
- Some glosses keep Tiefenbach's grammatical abbreviations (*adv*, *conj*, *+ d*).

## Something I noticed but did not change

In `declensionEngine.js` (and in `declension_engine.py`), the feminine singular of the article
*thē* gives:

- accusative *thiu, thie, thea*
- dative *themu, themo, them*

The handbooks give accusative *thia / thea* and dative *theru / thero*. This came with the
engine, so I left it alone. The Translator inherits it ("Hē las thiu bōk"). If you want it
fixed, change the `F.S.Acc` and `F.S.Dat` lines of `DEM_THE`.

## Extraction scripts

`tiefenbach_extraction/` contains the scripts that built the database, for reference:

1. `ocr_all.py`
2. `parse_lex.py`
3. `build_heads.py`
4. `index_sets.py`
5. `build_records.py`
6. `stroke.py`
7. `build_db.py`, which uses `cleanup.py`

`labels.py` and `merge.py` are helpers. The scripts need Tesseract with the `tessdata_best`
Latin model, PyMuPDF and `pyspellchecker`. You do not need to run them; the finished database is
in `public/`.
