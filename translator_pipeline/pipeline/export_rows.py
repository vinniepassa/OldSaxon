"""old_saxon_tiefenbach.db → data/rows.json (the `entries` columns the app reads), so Node scripts see what the browser sees."""
import json, sqlite3, sys

COLS = ('id, lemma, homograph, lemma_clean, variant_spellings, frequency, pos_code, pos_full, gender, stem_class, '
        'modern_german, modern_english, is_reconstructed, is_uncertain, is_pure_crossref, variant_of, loanword_source')

def main(db, out):
    con = sqlite3.connect(db)
    cur = con.execute(f'SELECT {COLS} FROM entries')
    names = [d[0] for d in cur.description]
    rows = [dict(zip(names, r)) for r in cur]
    json.dump(rows, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
    print(len(rows), 'rows')

if __name__ == '__main__':
    main(*sys.argv[1:3])
