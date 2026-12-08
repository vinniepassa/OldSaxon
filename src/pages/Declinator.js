import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, X, Copy, Check, Trash2, RotateCcw, BookOpen, PenLine, AlertCircle, Loader2, Info, ArrowRight,
} from 'lucide-react';
import { decline } from '../lib/declensionEngine';
import {
  loadDictionary, searchDictionary, fold,
  nounAnalysis, adjectiveAnalysis, adjectiveStrongClass, pronounAnalysis, determinerAnalysis, numeralAnalysis,
  nounShapeError, NOUN_CLASS_LABELS, NOUN_CLASS_GENDERS, STRONG_NOUN_CLASSES,
} from '../lib/oldSaxonDb';

// ─────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────

const CASES = [
  ['N', 'Nominative'], ['A', 'Accusative'], ['G', 'Genitive'],
  ['D', 'Dative'], ['I', 'Instrumental'], ['V', 'Vocative'],
];
const CASE_SHORT = { N: 'Nom.', A: 'Acc.', G: 'Gen.', D: 'Dat.', I: 'Instr.', V: 'Voc.' };

function CaseLabel({ code, label }) {
  return (
    <>
      <span className="sm:hidden">{CASE_SHORT[code]}</span>
      <span className="hidden sm:inline">{label}</span>
    </>
  );
}
const NUMBERS = [['s', 'Singular'], ['d', 'Dual'], ['p', 'Plural']];
const GENDERS = [['m', 'Masculine'], ['n', 'Neuter'], ['f', 'Feminine'], ['-', '']];
const GENDER_STYLE = {
  m: 'bg-red-500/30 text-red-50',
  n: 'bg-emerald-500/25 text-emerald-50',
  f: 'bg-amber-400/25 text-amber-50',
  '-': 'bg-white/10 text-white',
};
const GENDER_LETTER = { M: 'Masculine', N: 'Neuter', F: 'Feminine' };

const EXAMPLES = [
  'dag', 'word', 'geƀa', 'gumo', 'tunga', 'sunu', 'hand', 'fadar', 'friund',
  'hêlag', 'gōd', 'māri', 'ik', 'thū', 'mīn', 'these', 'thria',
];

const EMPTY_CUSTOM = {
  word: '', meaning: '', category: 'noun', nounType: 'strong', cls: 'a', gender: 'M',
  adjClass: 'auto', person: '1st', detType: 'poss', numeral: 'ên',
};

const inputClass = 'w-full px-4 py-3 bg-white/20 border border-white/30 rounded-lg text-white placeholder-red-200 '
  + 'focus:outline-none focus:ring-2 focus:ring-red-400 focus:border-transparent';
const selectClass = 'w-full px-3 py-2.5 bg-slate-800/80 border border-white/30 rounded-lg text-white '
  + 'focus:outline-none focus:ring-2 focus:ring-red-400';
const cardClass = 'bg-white/10 backdrop-blur-lg rounded-2xl shadow-2xl border border-white/20';

// ─────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────

/** Run the engine for every table of an analysis. */
function computeTables(analysis) {
  return analysis.tables.map(({ label, entry }) => {
    try {
      return { label, paradigm: decline(entry) };
    } catch (err) {
      return { label, error: err.message };
    }
  });
}

/** Work out the grid layout of a paradigm. */
function layoutOf(paradigm) {
  const tags = Object.keys(paradigm);
  const genders = GENDERS.filter(([g]) => tags.some((t) => t[1] === g));
  const numbers = NUMBERS.filter(([n]) => tags.some((t) => t[2] === n));
  const cases = CASES.filter(([c]) => tags.some((t) => t[0] === c));
  return { genders, numbers, cases };
}

/** Plain-text version of the tables, for the clipboard. */
function tablesToText(result) {
  const lines = [`${result.word}${result.english ? ` — ${result.english}` : ''}`, result.description, ''];
  for (const t of result.tables) {
    if (t.error) continue;
    if (t.label) lines.push(t.label);
    const { genders, numbers, cases } = layoutOf(t.paradigm);
    for (const [n, nLabel] of numbers) {
      for (const [g, gLabel] of genders) {
        const header = [gLabel, nLabel].filter(Boolean).join(' ');
        const rows = cases
          .map(([c, cLabel]) => [cLabel, t.paradigm[c + g + n]])
          .filter(([, forms]) => forms);
        if (!rows.length) continue;
        lines.push(`  ${header}`);
        rows.forEach(([cLabel, forms]) => lines.push(`    ${cLabel.padEnd(13)}${forms.join(', ')}`));
      }
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

function resultFromRow(row) {
  const a = row.analysis;
  return {
    key: `db-${row.id}`,
    source: 'dictionary',
    word: row.word,
    homograph: row.homograph,
    english: row.english,
    german: row.german,
    description: a.ok ? a.description : (row.pos_full || 'word'),
    analysis: a,
    notes: a.ok ? a.notes : [],
    flags: {
      reconstructed: !!row.is_reconstructed,
      uncertain: !!row.is_uncertain,
      variantOf: row.target ? row.target.word : null,
      loanword: row.loanword_source || null,
      frequency: row.frequency,
    },
    tables: a.ok ? computeTables(a) : [],
  };
}

/** Validate the custom form and turn it into a result (or an error string). */
function resultFromCustom(f) {
  const word = f.word.trim().toLowerCase().normalize('NFC');
  const needsWord = f.category === 'noun' || f.category === 'adjective'
    || (f.category === 'determiner' && f.detType === 'poss');
  if (needsWord) {
    if (!word) return { error: 'Please type the word to decline.' };
    if (!/^[\p{L}]+$/u.test(word)) return { error: 'Use letters only (diacritics like ê, ā, ė, ƀ are fine).' };
  }

  let analysis;
  let shown = word;
  if (f.category === 'noun') {
    const cls = f.nounType === 'weak' ? 'n' : f.cls;
    const shapeError = nounShapeError(word, cls);
    if (shapeError) return { error: shapeError };
    analysis = nounAnalysis(word, cls, f.gender, { weak: f.nounType === 'weak' });
  } else if (f.category === 'adjective') {
    const cls = f.adjClass === 'auto' ? adjectiveStrongClass(word) : f.adjClass;
    if (cls === 'str-jao' && !word.endsWith('i')) return { error: 'ja-/jō-stem adjectives end in -i (e.g. māri).' };
    if (cls === 'str-wao' && !/[uo]$/.test(word)) return { error: 'wa-/wō-stem adjectives end in -u or -o (e.g. garu).' };
    analysis = adjectiveAnalysis(word, cls);
  } else if (f.category === 'pronoun') {
    analysis = pronounAnalysis(f.person);
    shown = { '1st': 'ik', '2nd': 'thū', '3rd': 'hē, it, siu', int: 'hwē, hwat' }[f.person];
  } else if (f.category === 'determiner') {
    analysis = determinerAnalysis(f.detType, f.detType === 'poss' ? word : '-');
    if (f.detType === 'dem-thē') shown = 'thē, that, thiu';
    if (f.detType === 'dem-these') shown = 'these, thit, thius';
  } else {
    analysis = numeralAnalysis(f.numeral);
    shown = f.numeral;
  }
  const tables = computeTables(analysis);
  const failed = tables.find((t) => t.error);
  if (failed) return { error: failed.error };

  return {
    result: {
      key: `custom-${f.category}-${shown}-${analysis.tables.map((t) => t.entry.join('|')).join('/')}`,
      source: 'custom',
      word: shown,
      english: f.meaning.trim(),
      german: '',
      description: analysis.description,
      analysis,
      notes: analysis.notes,
      flags: {},
      tables,
    },
  };
}

// ─────────────────────────────────────────────────────────────────
// Presentational components
// ─────────────────────────────────────────────────────────────────

function Forms({ forms }) {
  if (!forms || !forms.length) return <span className="text-red-300/50">–</span>;
  return (
    <span>
      {forms.map((form, i) => (
        <React.Fragment key={form}>
          {i > 0 && <span className="text-red-300/70">, </span>}
          <span className={i === 0 ? 'text-white font-medium' : 'text-red-50'}>{form}</span>
        </React.Fragment>
      ))}
    </span>
  );
}

function ParadigmTable({ paradigm }) {
  const { genders, numbers, cases } = layoutOf(paradigm);
  const headCell = 'px-3 sm:px-4 py-2.5 text-sm font-semibold text-left';
  const caseCell = 'px-3 sm:px-4 py-2.5 text-red-200 text-sm font-medium whitespace-nowrap';
  const formCell = 'px-3 sm:px-4 py-2.5 text-base sm:text-lg';

  // One gender (nouns, 1st/2nd person pronouns): cases × numbers.
  if (genders.length === 1) {
    const g = genders[0][0];
    return (
      <div className="overflow-x-auto rounded-lg border border-white/10">
        <table className="w-full border-collapse sm:table-fixed">
          <thead>
            <tr className="bg-white/10">
              <th className={`${headCell} text-red-200 w-20 sm:w-36`}>Case</th>
              {numbers.map(([n, label]) => (
                <th key={n} className={`${headCell} ${GENDER_STYLE[g]}`}>
                  {genders[0][1] ? `${genders[0][1]} · ${label}` : label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cases.map(([c, label]) => (
              <tr key={c} className="border-t border-white/10 even:bg-white/5">
                <td className={caseCell}><CaseLabel code={c} label={label} /></td>
                {numbers.map(([n]) => (
                  <td key={n} className={formCell}><Forms forms={paradigm[c + g + n]} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // Several genders: one table per number, genders as columns.
  return (
    <div className="space-y-4">
      {numbers.map(([n, nLabel]) => {
        const rows = cases.filter(([c]) => genders.some(([g]) => paradigm[c + g + n]));
        return (
          <div key={n} className="overflow-x-auto rounded-lg border border-white/10">
            <table className="w-full border-collapse sm:table-fixed">
              <thead>
                <tr className="bg-white/10">
                  <th className={`${headCell} text-white w-20 sm:w-36`}>{nLabel}</th>
                  {genders.map(([g, gLabel]) => (
                    <th key={g} className={`${headCell} ${GENDER_STYLE[g]}`}>{gLabel}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(([c, label]) => (
                  <tr key={c} className="border-t border-white/10 even:bg-white/5">
                    <td className={caseCell}><CaseLabel code={c} label={label} /></td>
                    {genders.map(([g]) => (
                      <td key={g} className={formCell}><Forms forms={paradigm[c + g + n]} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

function Badge({ children, tone = 'default' }) {
  const tones = {
    default: 'bg-white/10 text-red-100 border-white/20',
    accent: 'bg-red-500/30 text-white border-red-400/40',
    warn: 'bg-amber-400/20 text-amber-100 border-amber-300/30',
  };
  return <span className={`px-2.5 py-1 rounded-full text-xs font-medium border ${tones[tone]}`}>{children}</span>;
}

function Segmented({ options, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            value === v ? 'bg-red-500/40 text-white border border-red-400/50' : 'bg-white/10 text-red-100 hover:bg-white/20 border border-white/10'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="block text-red-100 font-medium mb-2 text-sm">{label}</span>
      {children}
      {hint && <span className="block text-xs text-red-200/80 mt-1">{hint}</span>}
    </label>
  );
}

function CustomForm({ form, setForm, onSubmit, error }) {
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const nounGenders = form.nounType === 'weak' ? ['M', 'N', 'F'] : NOUN_CLASS_GENDERS[form.cls];

  const setClass = (cls) => {
    const allowed = NOUN_CLASS_GENDERS[cls];
    set({ cls, gender: allowed.includes(form.gender) ? form.gender : allowed[0] });
  };

  const needsWord = form.category === 'noun' || form.category === 'adjective'
    || (form.category === 'determiner' && form.detType === 'poss');
  const detected = form.category === 'adjective' && form.word.trim()
    ? adjectiveStrongClass(form.word.trim().toLowerCase()) : null;
  const detectedLabel = { 'str-ao': 'a-/ō-stem', 'str-jao': 'ja-/jō-stem', 'str-wao': 'wa-/wō-stem', 'str-u': 'u-stem' }[detected];

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => { e.preventDefault(); onSubmit(); }}
    >
      <Field label="Word class">
        <Segmented
          value={form.category}
          onChange={(category) => set({ category })}
          options={[['noun', 'Noun'], ['adjective', 'Adjective'], ['pronoun', 'Pronoun'], ['determiner', 'Determiner'], ['numeral', 'Numeral']]}
        />
      </Field>

      {needsWord && (
        <div className="grid sm:grid-cols-2 gap-4">
          <Field
            label={form.category === 'adjective' ? 'Word (masculine nominative singular)'
              : form.category === 'determiner' ? 'Possessive (masculine nominative singular)'
                : 'Word (nominative singular)'}
          >
            <input
              type="text"
              value={form.word}
              onChange={(e) => set({ word: e.target.value })}
              placeholder={form.category === 'determiner' ? 'e.g. mīn' : form.category === 'adjective' ? 'e.g. blind' : 'e.g. stên'}
              className={inputClass}
            />
          </Field>
          <Field label="English meaning (optional)">
            <input
              type="text"
              value={form.meaning}
              onChange={(e) => set({ meaning: e.target.value })}
              placeholder="e.g. stone"
              className={inputClass}
            />
          </Field>
        </div>
      )}

      {form.category === 'noun' && (
        <>
          <Field label="Declension">
            <Segmented
              value={form.nounType}
              onChange={(nounType) => set({ nounType, gender: nounType === 'strong' && !NOUN_CLASS_GENDERS[form.cls].includes(form.gender) ? NOUN_CLASS_GENDERS[form.cls][0] : form.gender })}
              options={[['strong', 'Strong (vocalic stems)'], ['weak', 'Weak (n-stem)']]}
            />
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            {form.nounType === 'strong' && (
              <Field label="Stem class">
                <select value={form.cls} onChange={(e) => setClass(e.target.value)} className={selectClass}>
                  {STRONG_NOUN_CLASSES.map((c) => (
                    <option key={c} value={c}>{NOUN_CLASS_LABELS[c]}</option>
                  ))}
                </select>
              </Field>
            )}
            <Field
              label="Gender"
              hint={nounGenders.length === 1 ? 'This class has a fixed gender.' : null}
            >
              <select
                value={form.gender}
                onChange={(e) => set({ gender: e.target.value })}
                className={selectClass}
                disabled={nounGenders.length === 1}
              >
                {nounGenders.map((g) => <option key={g} value={g}>{GENDER_LETTER[g]}</option>)}
              </select>
            </Field>
          </div>
        </>
      )}

      {form.category === 'adjective' && (
        <Field label="Strong stem class" hint="Both strong and weak tables are generated.">
          <select value={form.adjClass} onChange={(e) => set({ adjClass: e.target.value })} className={selectClass}>
            <option value="auto">Detect from ending{detectedLabel ? ` (${detectedLabel})` : ''}</option>
            <option value="str-ao">a-/ō-stem (blind, hêlag)</option>
            <option value="str-jao">ja-/jō-stem (māri, rīki)</option>
            <option value="str-wao">wa-/wō-stem (garu)</option>
            <option value="str-u">u-stem (filu)</option>
          </select>
        </Field>
      )}

      {form.category === 'pronoun' && (
        <Field label="Pronoun">
          <select value={form.person} onChange={(e) => set({ person: e.target.value })} className={selectClass}>
            <option value="1st">1st person — ik, wit, wī</option>
            <option value="2nd">2nd person — thū, git, gī</option>
            <option value="3rd">3rd person — hē, it, siu</option>
            <option value="int">Interrogative — hwē, hwat</option>
          </select>
        </Field>
      )}

      {form.category === 'determiner' && (
        <Field label="Determiner">
          <select value={form.detType} onChange={(e) => set({ detType: e.target.value })} className={selectClass}>
            <option value="poss">Possessive (mīn, thīn, sīn, ūser, iuwar …)</option>
            <option value="dem-thē">Demonstrative / article — thē, that, thiu</option>
            <option value="dem-these">Demonstrative — these, thit, thius</option>
          </select>
        </Field>
      )}

      {form.category === 'numeral' && (
        <Field label="Numeral">
          <select value={form.numeral} onChange={(e) => set({ numeral: e.target.value })} className={selectClass}>
            <option value="ên">ên — one</option>
            <option value="twêne">twêne — two</option>
            <option value="thrīa">thrīa — three</option>
          </select>
        </Field>
      )}

      {error && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-400/15 border border-amber-300/30 text-amber-100 text-sm">
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <button
        type="submit"
        className="w-full py-3 bg-gradient-to-r from-red-500 to-pink-500 text-white font-semibold rounded-lg hover:from-red-600 hover:to-pink-600 transition-all shadow-lg hover:shadow-xl"
      >
        Generate declension table
      </button>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────

export default function NounDeclinator() {
  const [mode, setMode] = useState('dictionary');
  const [dict, setDict] = useState({ status: 'loading', rows: [], error: null });
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [selectedRow, setSelectedRow] = useState(null);
  const [result, setResult] = useState(null);
  const [customForm, setCustomForm] = useState(EMPTY_CUSTOM);
  const [customError, setCustomError] = useState(null);
  const [history, setHistory] = useState([]);
  const [copied, setCopied] = useState(false);
  const resultRef = useRef(null);

  const retryLoad = () => {
    setDict({ status: 'loading', rows: [], error: null });
    loadDictionary()
      .then((rows) => setDict({ status: 'ready', rows, error: null }))
      .catch((err) => setDict({ status: 'error', rows: [], error: err.message }));
  };

  useEffect(() => {
    let alive = true;
    loadDictionary()
      .then((rows) => { if (alive) setDict({ status: 'ready', rows, error: null }); })
      .catch((err) => { if (alive) setDict({ status: 'error', rows: [], error: err.message }); });
    return () => { alive = false; };
  }, []);

  const suggestions = useMemo(
    () => (dict.status === 'ready' ? searchDictionary(dict.rows, query, 12) : []),
    [dict, query],
  );

  const showResult = (r) => {
    setResult(r);
    setCopied(false);
    setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const selectRow = (row) => {
    setSelectedRow(row);
    setQuery(row.word);
    setOpen(false);
    showResult(resultFromRow(row));
  };

  const lookUp = (word) => {
    if (dict.status !== 'ready') { setQuery(word); return; }
    const exact = dict.rows.filter((r) => r.key === fold(word));
    const best = exact.find((r) => r.analysis.ok && !r.is_pure_crossref) || exact.find((r) => r.analysis.ok)
      || searchDictionary(dict.rows, word, 1)[0];
    if (best) selectRow(best);
  };

  const onKeyDown = (e) => {
    if (!open || !suggestions.length) {
      if (e.key === 'Enter' && suggestions.length) selectRow(suggestions[0]);
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, suggestions.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); selectRow(suggestions[active] || suggestions[0]); }
    if (e.key === 'Escape') setOpen(false);
  };

  const clearAll = () => {
    setQuery('');
    setSelectedRow(null);
    setResult(null);
    setOpen(false);
    setCustomForm(EMPTY_CUSTOM);
    setCustomError(null);
  };

  const submitCustom = () => {
    const { result: r, error } = resultFromCustom(customForm);
    setCustomError(error || null);
    if (r) showResult(r);
  };

  const openInCustom = (prefill) => {
    setMode('custom');
    setCustomError(null);
    const p = prefill || {};
    setCustomForm({
      ...EMPTY_CUSTOM,
      word: p.word || '',
      meaning: selectedRow?.english || '',
      category: p.category || 'noun',
      cls: p.cls || 'a',
      gender: p.gender || 'M',
    });
    setResult(null);
  };

  const addToHistory = () => {
    if (!result || !result.tables.length) return;
    setHistory((prev) => [result, ...prev.filter((h) => h.key !== result.key)].slice(0, 10));
  };

  const handleCopy = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(tablesToText(result));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const inHistory = result && history.some((h) => h.key === result.key);

  return (
    <div className="p-4 sm:p-8">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl sm:text-5xl font-bold text-white mb-2">Old Saxon Declinator</h1>
          <p className="text-red-200 text-lg">
            Generate full declension tables for Old Saxon declinable parts of speech
          </p>
        </div>

        {/* Main card (relative z-10 keeps the suggestion list above the result card) */}
        <div className={`${cardClass} relative z-10 p-6 sm:p-8 mb-6`}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <Segmented
              value={mode}
              onChange={(m) => { setMode(m); setCustomError(null); }}
              options={[['dictionary', <span key="d" className="flex items-center gap-2"><BookOpen size={16} />Dictionary word</span>],
                ['custom', <span key="c" className="flex items-center gap-2"><PenLine size={16} />Custom word</span>]]}
            />
            <button
              type="button"
              onClick={clearAll}
              className="flex items-center gap-2 px-3 py-2 text-sm text-red-100 hover:bg-white/10 rounded-lg transition-colors"
              title="Reset"
            >
              <RotateCcw size={16} /> Reset
            </button>
          </div>

          {mode === 'dictionary' ? (
            <div>
              <label htmlFor="declinator-search" className="block text-red-100 font-medium mb-2 text-sm">
                Search the dictionary (Old Saxon or English)
              </label>
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-red-200" size={20} />
                <input
                  id="declinator-search"
                  type="text"
                  value={query}
                  autoComplete="off"
                  onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
                  onFocus={() => setOpen(true)}
                  onBlur={() => setTimeout(() => setOpen(false), 150)}
                  onKeyDown={onKeyDown}
                  placeholder={dict.status === 'ready' ? 'e.g. dag, hêlag, gumo, or “son”' : 'Loading dictionary…'}
                  className={`${inputClass} pl-12 pr-12 text-lg`}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => { setQuery(''); setOpen(false); }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 hover:bg-white/10 rounded-lg transition-colors"
                    title="Clear input"
                  >
                    <X className="text-red-200" size={20} />
                  </button>
                )}

                {open && query.trim() && dict.status === 'ready' && (
                  <ul className="absolute z-20 mt-2 w-full max-h-96 overflow-y-auto rounded-lg border border-white/20 bg-slate-900/95 backdrop-blur-lg shadow-2xl">
                    {suggestions.length === 0 && (
                      <li className="px-4 py-3 text-red-200 text-sm">
                        No match. You can still decline it as a custom word.
                      </li>
                    )}
                    {suggestions.map((row, i) => (
                      <li key={row.id}>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setActive(i)}
                          onClick={() => selectRow(row)}
                          className={`w-full text-left px-4 py-2.5 flex items-baseline gap-3 transition-colors ${
                            i === active ? 'bg-red-500/30' : 'hover:bg-white/10'
                          } ${row.analysis.ok ? '' : 'opacity-60'}`}
                        >
                          <span className="text-white font-semibold">
                            {row.word}
                            {row.homograph ? <sup className="text-red-300 ml-0.5">{row.homograph}</sup> : null}
                          </span>
                          <span className="text-xs text-red-300 whitespace-nowrap">
                            {row.analysis.ok ? row.analysis.description : (row.pos_full || 'no part of speech')}
                          </span>
                          <span className="text-sm text-red-100 truncate ml-auto">{row.english}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-2 text-xs text-red-200 min-h-[1rem]">
                {dict.status === 'loading' && (
                  <span className="flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Loading the dictionary (first visit only)…</span>
                )}
                {dict.status === 'ready' && `${dict.rows.length.toLocaleString()} dictionary entries · accents optional (helag = hêlag)`}
                {dict.status === 'error' && (
                  <span className="text-amber-200">
                    {dict.error}{' '}
                    <button type="button" onClick={retryLoad} className="underline">Retry</button>
                  </span>
                )}
              </div>
            </div>
          ) : (
            <CustomForm form={customForm} setForm={setCustomForm} onSubmit={submitCustom} error={customError} />
          )}
        </div>

        {/* Result */}
        {result && (
          <div ref={resultRef} className={`${cardClass} p-6 sm:p-8 mb-6 scroll-mt-24`}>
            <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
              <div>
                <h2 className="text-3xl sm:text-4xl font-bold text-white">
                  {result.word}
                  {result.homograph ? <sup className="text-red-300 text-lg ml-1">{result.homograph}</sup> : null}
                </h2>
                {result.english && <p className="text-xl text-red-100 mt-1">{result.english}</p>}
                {result.german && <p className="text-sm text-red-200/80 mt-1">German: {result.german}</p>}
              </div>
              {result.tables.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="p-2 hover:bg-white/10 rounded-lg transition-colors"
                    title="Copy table as text"
                  >
                    {copied ? <Check className="text-green-300" size={20} /> : <Copy className="text-red-200" size={20} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setResult(null)}
                    className="p-2 hover:bg-white/10 rounded-lg transition-colors"
                    title="Close"
                  >
                    <X className="text-red-200" size={20} />
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 mb-5">
              <Badge tone="accent">{result.description}</Badge>
              <Badge>{result.source === 'dictionary' ? 'from dictionary' : 'custom word'}</Badge>
              {result.flags.variantOf && <Badge>variant of {result.flags.variantOf}</Badge>}
              {result.flags.reconstructed && <Badge tone="warn">reconstructed / sparsely attested</Badge>}
              {result.flags.uncertain && <Badge tone="warn">uncertain entry</Badge>}
              {result.flags.loanword && <Badge>{result.flags.loanword}</Badge>}
              {result.flags.frequency ? <Badge>frequency {result.flags.frequency}</Badge> : null}
            </div>

            {result.notes.map((n) => (
              <div key={n} className="flex items-start gap-2 mb-3 text-sm text-amber-100">
                <Info size={16} className="shrink-0 mt-0.5 text-amber-300" />
                <span>{n}</span>
              </div>
            ))}

            {!result.analysis.ok ? (
              <div className="p-4 rounded-lg bg-white/5 border border-white/10">
                <p className="text-red-100 mb-3">
                  <AlertCircle className="inline mr-2 text-amber-300" size={18} />
                  {result.analysis.reason}
                </p>
                {result.analysis.prefill && (
                  <button
                    type="button"
                    onClick={() => openInCustom(result.analysis.prefill)}
                    className="flex items-center gap-2 px-4 py-2 bg-red-500/30 hover:bg-red-500/40 text-white rounded-lg text-sm font-medium transition-colors"
                  >
                    Decline it as a custom word <ArrowRight size={16} />
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {result.tables.map((t) => (
                  <div key={t.label || 'table'}>
                    {t.label && <h3 className="text-lg font-semibold text-white mb-3">{t.label}</h3>}
                    {t.error
                      ? <p className="text-amber-200 text-sm">{t.error}</p>
                      : <ParadigmTable paradigm={t.paradigm} />}
                  </div>
                ))}
              </div>
            )}

            {result.tables.length > 0 && (
              <button
                type="button"
                onClick={addToHistory}
                disabled={inHistory}
                className="mt-6 w-full py-3 bg-gradient-to-r from-red-500 to-pink-500 text-white font-semibold rounded-lg hover:from-red-600 hover:to-pink-600 disabled:from-gray-500 disabled:to-gray-600 disabled:cursor-not-allowed transition-all shadow-lg hover:shadow-xl"
              >
                {inHistory ? 'In History' : 'Add to History'}
              </button>
            )}
          </div>
        )}

        {/* Examples */}
        <div className={`${cardClass} p-6 mb-6`}>
          <h2 className="text-xl font-semibold text-white mb-4">Examples</h2>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((w) => (
              <button
                key={w}
                type="button"
                disabled={dict.status !== 'ready'}
                onClick={() => { setMode('dictionary'); lookUp(w); }}
                className="px-4 py-2 bg-white/20 hover:bg-white/30 text-red-100 rounded-lg transition-colors text-sm disabled:opacity-50 disabled:cursor-wait"
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        {/* History */}
        {history.length > 0 && (
          <div className={`${cardClass} p-6`}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-semibold text-white">Declension History</h2>
              <button
                type="button"
                onClick={() => setHistory([])}
                className="p-2 hover:bg-white/10 rounded-lg transition-colors"
                title="Clear history"
              >
                <Trash2 className="text-red-200" size={20} />
              </button>
            </div>
            <div className="space-y-3">
              {history.map((h) => (
                <button
                  key={h.key}
                  type="button"
                  onClick={() => showResult(h)}
                  className="w-full flex items-center justify-between p-4 bg-white/5 hover:bg-white/10 rounded-lg border border-white/10 text-left transition-colors"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <span className="text-white font-semibold text-lg">{h.word}</span>
                    <ArrowRight className="text-red-400 shrink-0" size={18} />
                    <span className="text-red-200 text-sm truncate">
                      {h.description}{h.english ? ` · ${h.english}` : ''}
                    </span>
                  </div>
                  <span className="text-xs text-red-300 ml-4 shrink-0">{h.source === 'custom' ? 'custom' : 'dictionary'}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
