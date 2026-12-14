import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, X, Copy, Check, Trash2, RotateCcw, BookOpen, PenLine, AlertCircle, Loader2, Info, ArrowRight,
} from 'lucide-react';
import {
  conjugate, STRONG_CLASSES, PRETPRES_LEMMAS, ANOMALOUS_LEMMAS,
} from '../lib/conjugationEngine';
import { loadDictionary, searchDictionary, fold } from '../lib/oldSaxonDb';
import { annotateVerbs, guessStrongClass } from '../lib/oldSaxonVerbs';

// ─────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────

const PERSON_ROWS = [['1sg', '1st sg.'], ['2sg', '2nd sg.'], ['3sg', '3rd sg.'], ['pl', 'Plural (all persons)']];
const MOOD_STYLE = {
  ind: 'bg-red-500/30 text-red-50',
  subj: 'bg-emerald-500/25 text-emerald-50',
  imp: 'bg-amber-400/25 text-amber-50',
};
const PRINCIPAL_LABELS = ['Infinitive', '1st sg. present', '1st/3rd sg. preterite', 'Plural preterite', 'Past participle'];

const EXAMPLES = [
  'rīdan', 'biodan', 'bindan', 'helpan', 'beran', 'gevan', 'faran', 'hêtan', 'fallan', 'werthan',
  'hôrian', 'fremmian', 'salvon', 'sōkian', 'hebbian', 'witan', 'mugan', 'wesan', 'dōn', 'willian',
];

const CLASS_HINTS = {
  I: 'ī – ê – i – i (rīdan)',
  II: 'io/ū – ô – u – o (biodan, brūkan)',
  III: 'e/i + two consonants (bindan, helpan)',
  IV: 'e + liquid/nasal (beran, niman)',
  V: 'e + other consonant (gevan, sehan)',
  VI: 'a – ō – ō – a (faran)',
  VII: 'ê/ā/ô/ō or a + two consonants (hêtan, fallan)',
};
const PRETPRES_GLOSS = {
  witan: 'know', 'êgan': 'own', dugan: 'be useful', kunnan: 'can', unnan: 'grant', durran: 'dare',
  thurvan: 'need', 'thurƀan': 'need', munan: 'think', skulan: 'shall', mugan: 'may', 'mōtan': 'must',
};
const ANOM_GLOSS = { wesan: 'be', 'dōn': 'do', 'gān': 'go', 'stān': 'stand', willian: 'want' };

const EMPTY_CUSTOM = {
  word: '', meaning: '', type: 'strong', cls: 'auto', sub: 'auto', weakCls: '1', weight: 'auto',
  pretpres: 'witan', anom: 'wesan', noGi: false, pretSg: '', pretPl: '', pp: '', weakPret: '',
};

const inputClass = 'w-full px-4 py-3 bg-white/20 border border-white/30 rounded-lg text-white placeholder-red-200 '
  + 'focus:outline-none focus:ring-2 focus:ring-red-400 focus:border-transparent';
const selectClass = 'w-full px-3 py-2.5 bg-slate-800/80 border border-white/30 rounded-lg text-white '
  + 'focus:outline-none focus:ring-2 focus:ring-red-400';
const cardClass = 'bg-white/10 backdrop-blur-lg rounded-2xl shadow-2xl border border-white/20';

// ─────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────

const load = () => loadDictionary().then((rows) => annotateVerbs(rows));

function safeConjugate(spec) {
  try {
    return { conj: conjugate(spec) };
  } catch (err) {
    return { error: err.message };
  }
}

function resultFromRow(row) {
  const v = row.verb;
  const base = {
    key: `db-${row.id}`,
    source: 'dictionary',
    word: row.word,
    homograph: row.homograph,
    english: row.english,
    german: row.german,
    flags: {
      reconstructed: !!row.is_reconstructed,
      uncertain: !!row.is_uncertain,
      variantOf: row.target ? row.target.word : null,
      frequency: row.frequency,
    },
  };
  if (!v.ok) return { ...base, ok: false, reason: v.reason, prefill: v.prefill, label: row.pos_full || 'word' };
  const { conj, error } = safeConjugate(v.spec);
  if (error) return { ...base, ok: false, reason: error, prefill: { word: row.word }, label: 'verb' };
  return { ...base, ok: true, conj, label: conj.label, notes: [...v.notes, ...conj.notes] };
}

const list = (s) => s.split(/[,/]/).map((x) => x.trim().toLowerCase()).filter(Boolean);

function resultFromCustom(f) {
  const word = f.word.trim().toLowerCase().normalize('NFC');
  let spec;
  if (f.type === 'pretpres') spec = { type: 'pretpres', lemma: f.pretpres };
  else if (f.type === 'anomalous') spec = { type: 'anomalous', lemma: f.anom };
  else {
    if (!word) return { error: 'Please type the infinitive (e.g. bindan, hôrian, salƀon).' };
    if (!/^[\p{L}]+$/u.test(word)) return { error: 'Use letters only (diacritics like ê, ā, ė, ƀ are fine).' };
    if (f.type === 'strong') {
      const cls = f.cls === 'auto' ? guessStrongClass(word) : f.cls;
      if (!cls) return { error: 'Could not detect the class from the root vowel; please choose one.' };
      const overrides = {};
      if (f.pretSg.trim()) overrides.pretSg = list(f.pretSg);
      if (f.pretPl.trim()) overrides.pretPl = list(f.pretPl).map((x) => x.replace(/un$/, ''));
      if (f.pp.trim()) overrides.pp = list(f.pp);
      spec = {
        type: 'strong', lemma: word, cls, sub: f.sub === 'auto' ? undefined : f.sub, overrides,
        noGi: f.noGi || undefined,
      };
    } else {
      const overrides = {};
      if (f.weakPret.trim()) overrides.pret = list(f.weakPret);
      if (f.pp.trim()) overrides.pp = list(f.pp);
      spec = {
        type: 'weak', lemma: word, cls: Number(f.weakCls), weight: f.weight === 'auto' ? undefined : f.weight,
        overrides, noGi: f.noGi || undefined,
      };
    }
  }
  const { conj, error } = safeConjugate(spec);
  if (error) return { error };
  const shown = spec.type === 'strong' || spec.type === 'weak' ? word : spec.lemma;
  const gloss = f.meaning.trim()
    || (spec.type === 'pretpres' ? PRETPRES_GLOSS[spec.lemma] : spec.type === 'anomalous' ? ANOM_GLOSS[spec.lemma] : '');
  return {
    result: {
      key: `custom-${JSON.stringify(spec)}`,
      source: 'custom',
      word: shown,
      english: gloss,
      german: '',
      ok: true,
      conj,
      label: conj.label,
      notes: conj.notes,
      flags: {},
    },
  };
}

function resultToText(r) {
  const c = r.conj.cells;
  const cell = (k) => (c[k] ? c[k].join(', ') : '–');
  const lines = [`${r.word}${r.english ? ` — ${r.english}` : ''}`, r.label, `Principal parts: ${r.conj.principalParts.join(' – ')}`, ''];
  for (const [tense, moods] of [['Present', ['ind', 'subj', 'imp']], ['Preterite', ['ind', 'subj']]]) {
    lines.push(tense);
    const t = tense === 'Present' ? 'pres' : 'pret';
    for (const [p, pl] of PERSON_ROWS) {
      const parts = moods.map((m) => `${m}: ${cell(`${t}.${m}.${p}`)}`);
      lines.push(`  ${pl.padEnd(22)}${parts.join(' | ')}`);
    }
    lines.push('');
  }
  lines.push(`Infinitive: ${cell('inf')}`);
  if (c['ger.dat'] || c['ger.gen']) lines.push(`Inflected infinitive: gen. ${cell('ger.gen')}; dat. (te) ${cell('ger.dat')}`);
  lines.push(`Present participle: ${cell('part.pres')}`, `Past participle: ${cell('part.pret')}`);
  return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────────
// Presentational components
// ─────────────────────────────────────────────────────────────────

function Forms({ forms }) {
  if (!forms || !forms.length) return <span className="text-red-300/50">–</span>;
  return (
    <span>
      {forms.map((form, i) => {
        const star = form.startsWith('*');
        return (
          <React.Fragment key={form}>
            {i > 0 && <span className="text-red-300/70">, </span>}
            <span
              className={star ? 'text-red-200/70 italic' : i === 0 ? 'text-white font-medium' : 'text-red-50'}
              title={star ? 'Not attested; formed by analogy' : undefined}
            >
              {form}
            </span>
          </React.Fragment>
        );
      })}
    </span>
  );
}

function TenseTable({ title, tense, moods, cells }) {
  const head = 'px-3 sm:px-4 py-2.5 text-sm font-semibold text-left';
  const labels = { ind: 'Indicative', subj: 'Subjunctive', imp: 'Imperative' };
  const rows = PERSON_ROWS.filter(([p]) => moods.some((m) => cells[`${tense}.${m}.${p}`]));
  if (!rows.length) return null;
  return (
    <div>
      <h3 className="text-lg font-semibold text-white mb-3">{title}</h3>
      <div className="overflow-x-auto rounded-lg border border-white/10">
        <table className="w-full border-collapse sm:table-fixed">
          <thead>
            <tr className="bg-white/10">
              <th className={`${head} text-red-200 w-24 sm:w-44`}>Person</th>
              {moods.map((m) => <th key={m} className={`${head} ${MOOD_STYLE[m]}`}>{labels[m]}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(([p, label]) => (
              <tr key={p} className="border-t border-white/10 even:bg-white/5">
                <td className="px-3 sm:px-4 py-2.5 text-red-200 text-sm font-medium">
                  <span className="sm:hidden">{label.replace(' (all persons)', '')}</span>
                  <span className="hidden sm:inline">{label}</span>
                </td>
                {moods.map((m) => (
                  <td key={m} className="px-3 sm:px-4 py-2.5 text-base sm:text-lg">
                    {m === 'imp' && (p === '1sg' || p === '3sg')
                      ? <span className="text-red-300/30">·</span>
                      : <Forms forms={cells[`${tense}.${m}.${p}`]} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function NonFinite({ cells }) {
  const items = [
    ['Infinitive', cells.inf],
    ['Inflected infinitive, gen.', cells['ger.gen']],
    ['Inflected infinitive, dat. (te …)', cells['ger.dat']],
    ['Present participle', cells['part.pres']],
    ['Past participle', cells['part.pret']],
  ].filter(([, v]) => v && v.length);
  return (
    <div>
      <h3 className="text-lg font-semibold text-white mb-3">Non-finite forms</h3>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map(([label, forms]) => (
          <div key={label} className="bg-white/5 rounded-lg p-4 border border-white/10">
            <div className="text-xs text-red-200 mb-1">{label}</div>
            <div className="text-lg"><Forms forms={forms} /></div>
          </div>
        ))}
      </div>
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
  const typed = form.word.trim().toLowerCase();
  const detected = form.type === 'strong' && typed ? guessStrongClass(typed) : null;
  const needsWord = form.type === 'strong' || form.type === 'weak';

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <Field label="Verb type">
        <Segmented
          value={form.type}
          onChange={(type) => set({ type })}
          options={[['strong', 'Strong'], ['weak', 'Weak'], ['pretpres', 'Preterite-present'], ['anomalous', 'Irregular']]}
        />
      </Field>

      {needsWord && (
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Infinitive">
            <input
              type="text" value={form.word} onChange={(e) => set({ word: e.target.value })}
              placeholder={form.type === 'strong' ? 'e.g. bindan' : 'e.g. hôrian, salƀon'} className={inputClass}
            />
          </Field>
          <Field label="English meaning (optional)">
            <input
              type="text" value={form.meaning} onChange={(e) => set({ meaning: e.target.value })}
              placeholder="e.g. bind" className={inputClass}
            />
          </Field>
        </div>
      )}

      {form.type === 'strong' && (
        <>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Ablaut class" hint={form.cls !== 'auto' ? CLASS_HINTS[form.cls] : null}>
              <select value={form.cls} onChange={(e) => set({ cls: e.target.value })} className={selectClass}>
                <option value="auto">Detect from root vowel{detected ? ` (class ${detected})` : ''}</option>
                {STRONG_CLASSES.map((c) => <option key={c} value={c}>Class {c} — {CLASS_HINTS[c]}</option>)}
              </select>
            </Field>
            {(form.cls === 'III' || (form.cls === 'auto' && detected === 'III')) && (
              <Field label="Class III subtype">
                <select value={form.sub} onChange={(e) => set({ sub: e.target.value })} className={selectClass}>
                  <option value="auto">Detect from consonants</option>
                  <option value="a">IIIa: nasal + consonant (i – a – u – u)</option>
                  <option value="b">IIIb: liquid + consonant (e – a – u – o)</option>
                </select>
              </Field>
            )}
          </div>
          <details className="bg-white/5 rounded-lg border border-white/10 p-4">
            <summary className="cursor-pointer text-sm text-red-100 font-medium">Irregular principal parts (optional)</summary>
            <p className="text-xs text-red-200/80 mt-2 mb-3">Fill in only what differs from the regular pattern; separate variants with commas.</p>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="1st/3rd sg. preterite">
                <input type="text" value={form.pretSg} onChange={(e) => set({ pretSg: e.target.value })} placeholder="e.g. band" className={inputClass} />
              </Field>
              <Field label="Plural preterite">
                <input type="text" value={form.pretPl} onChange={(e) => set({ pretPl: e.target.value })} placeholder="e.g. bundun" className={inputClass} />
              </Field>
              <Field label="Past participle">
                <input type="text" value={form.pp} onChange={(e) => set({ pp: e.target.value })} placeholder="e.g. gibundan" className={inputClass} />
              </Field>
            </div>
          </details>
        </>
      )}

      {form.type === 'weak' && (
        <>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Weak class">
              <select value={form.weakCls} onChange={(e) => set({ weakCls: e.target.value })} className={selectClass}>
                <option value="1">Class 1 (-ian: hôrian, frėmmian)</option>
                <option value="2">Class 2 (-on: salƀon, makōn)</option>
                <option value="3">Class 3 (hėbbian, sėggian, libbian)</option>
              </select>
            </Field>
            {form.weakCls === '1' && (
              <Field label="Root syllable">
                <select value={form.weight} onChange={(e) => set({ weight: e.target.value })} className={selectClass}>
                  <option value="auto">Detect</option>
                  <option value="short">Short (frėmmian: frėmida)</option>
                  <option value="long">Long (hôrian: hôrda)</option>
                </select>
              </Field>
            )}
          </div>
          <details className="bg-white/5 rounded-lg border border-white/10 p-4">
            <summary className="cursor-pointer text-sm text-red-100 font-medium">Irregular preterite (optional)</summary>
            <div className="grid sm:grid-cols-2 gap-3 mt-3">
              <Field label="1st/3rd sg. preterite">
                <input type="text" value={form.weakPret} onChange={(e) => set({ weakPret: e.target.value })} placeholder="e.g. sōhta" className={inputClass} />
              </Field>
              <Field label="Past participle">
                <input type="text" value={form.pp} onChange={(e) => set({ pp: e.target.value })} placeholder="e.g. gisōht" className={inputClass} />
              </Field>
            </div>
          </details>
        </>
      )}

      {needsWord && (
        <label className="flex items-center gap-3 text-sm text-red-100 cursor-pointer">
          <input type="checkbox" checked={form.noGi} onChange={(e) => set({ noGi: e.target.checked })} className="w-4 h-4 accent-red-500" />
          Past participle without gi- (prefixed verbs like farlātan, or kuman, findan, werthan)
        </label>
      )}

      {form.type === 'pretpres' && (
        <Field label="Preterite-present verb">
          <select value={form.pretpres} onChange={(e) => set({ pretpres: e.target.value })} className={selectClass}>
            {PRETPRES_LEMMAS.map((l) => <option key={l} value={l}>{l} — {PRETPRES_GLOSS[l]}</option>)}
          </select>
        </Field>
      )}

      {form.type === 'anomalous' && (
        <Field label="Irregular verb">
          <select value={form.anom} onChange={(e) => set({ anom: e.target.value })} className={selectClass}>
            {ANOMALOUS_LEMMAS.map((l) => <option key={l} value={l}>{l} — {ANOM_GLOSS[l]}</option>)}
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
        Generate conjugation table
      </button>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────

export default function VerbConjugator() {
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
    load()
      .then((rows) => setDict({ status: 'ready', rows, error: null }))
      .catch((err) => setDict({ status: 'error', rows: [], error: err.message }));
  };

  useEffect(() => {
    let alive = true;
    load()
      .then((rows) => { if (alive) setDict({ status: 'ready', rows, error: null }); })
      .catch((err) => { if (alive) setDict({ status: 'error', rows: [], error: err.message }); });
    return () => { alive = false; };
  }, []);

  const suggestions = useMemo(
    () => (dict.status === 'ready' ? searchDictionary(dict.rows, query, 12, (r) => r.verb && r.verb.ok) : []),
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
    const exact = dict.rows
      .filter((r) => r.key === fold(word) && r.verb && r.verb.ok)
      .sort((a, b) => (a.is_pure_crossref - b.is_pure_crossref) || ((b.frequency || 0) - (a.frequency || 0)));
    const best = exact[0] || searchDictionary(dict.rows, word, 1, (r) => r.verb && r.verb.ok)[0];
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
    const p = prefill || {};
    setMode('custom');
    setCustomError(null);
    setCustomForm({
      ...EMPTY_CUSTOM,
      word: p.word || '',
      meaning: selectedRow?.english || '',
      type: p.type === 'weak' ? 'weak' : 'strong',
      cls: p.type === 'strong' && p.cls ? p.cls : 'auto',
      weakCls: p.type === 'weak' && p.cls ? String(p.cls) : '1',
    });
    setResult(null);
  };

  const addToHistory = () => {
    if (!result || !result.ok) return;
    setHistory((prev) => [result, ...prev.filter((h) => h.key !== result.key)].slice(0, 10));
  };

  const handleCopy = async () => {
    if (!result || !result.ok) return;
    await navigator.clipboard.writeText(resultToText(result));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const inHistory = result && history.some((h) => h.key === result.key);
  const cells = result && result.ok ? result.conj.cells : null;

  return (
    <div className="p-4 sm:p-8">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl sm:text-5xl font-bold text-white mb-2">Old Saxon Conjugator</h1>
          <p className="text-red-200 text-lg">Generate full conjugation tables for Old Saxon verbs</p>
        </div>

        {/* Main card (relative z-10 keeps the suggestion list above the result card) */}
        <div className={`${cardClass} relative z-10 p-6 sm:p-8 mb-6`}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <Segmented
              value={mode}
              onChange={(m) => { setMode(m); setCustomError(null); }}
              options={[['dictionary', <span key="d" className="flex items-center gap-2"><BookOpen size={16} />Dictionary verb</span>],
                ['custom', <span key="c" className="flex items-center gap-2"><PenLine size={16} />Custom verb</span>]]}
            />
            <button
              type="button" onClick={clearAll} title="Reset"
              className="flex items-center gap-2 px-3 py-2 text-sm text-red-100 hover:bg-white/10 rounded-lg transition-colors"
            >
              <RotateCcw size={16} /> Reset
            </button>
          </div>

          {mode === 'dictionary' ? (
            <div>
              <label htmlFor="conjugator-search" className="block text-red-100 font-medium mb-2 text-sm">
                Search the dictionary (Old Saxon infinitive or English)
              </label>
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-red-200" size={20} />
                <input
                  id="conjugator-search"
                  type="text"
                  value={query}
                  autoComplete="off"
                  onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
                  onFocus={() => setOpen(true)}
                  onBlur={() => setTimeout(() => setOpen(false), 150)}
                  onKeyDown={onKeyDown}
                  placeholder={dict.status === 'ready' ? 'e.g. bindan, hôrian, werthan, or “help”' : 'Loading dictionary…'}
                  className={`${inputClass} pl-12 pr-12 text-lg`}
                />
                {query && (
                  <button
                    type="button" onClick={() => { setQuery(''); setOpen(false); }} title="Clear input"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 hover:bg-white/10 rounded-lg transition-colors"
                  >
                    <X className="text-red-200" size={20} />
                  </button>
                )}

                {open && query.trim() && dict.status === 'ready' && (
                  <ul className="absolute z-20 mt-2 w-full max-h-96 overflow-y-auto rounded-lg border border-white/20 bg-slate-900/95 backdrop-blur-lg shadow-2xl">
                    {suggestions.length === 0 && (
                      <li className="px-4 py-3 text-red-200 text-sm">No match. You can still conjugate it as a custom verb.</li>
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
                          } ${row.verb.ok ? '' : 'opacity-60'}`}
                        >
                          <span className="text-white font-semibold">
                            {row.word}
                            {row.homograph ? <sup className="text-red-300 ml-0.5">{row.homograph}</sup> : null}
                          </span>
                          <span className="text-xs text-red-300 whitespace-nowrap">
                            {row.verb.ok ? specLabel(row.verb.spec) : (row.pos_full || 'no part of speech')}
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
                {dict.status === 'ready' && `${dict.rows.filter((r) => r.verb && r.verb.ok).length.toLocaleString()} verbs in the dictionary · accents optional (horian = hôrian)`}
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
              <div className="flex items-center gap-2">
                {result.ok && (
                  <button type="button" onClick={handleCopy} className="p-2 hover:bg-white/10 rounded-lg transition-colors" title="Copy tables as text">
                    {copied ? <Check className="text-green-300" size={20} /> : <Copy className="text-red-200" size={20} />}
                  </button>
                )}
                <button type="button" onClick={() => setResult(null)} className="p-2 hover:bg-white/10 rounded-lg transition-colors" title="Close">
                  <X className="text-red-200" size={20} />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mb-5">
              <Badge tone="accent">{result.label}</Badge>
              <Badge>{result.source === 'dictionary' ? 'from dictionary' : 'custom verb'}</Badge>
              {result.flags.variantOf && <Badge>variant of {result.flags.variantOf}</Badge>}
              {result.flags.reconstructed && <Badge tone="warn">reconstructed / sparsely attested</Badge>}
              {result.flags.uncertain && <Badge tone="warn">uncertain entry</Badge>}
              {result.flags.frequency ? <Badge>frequency {result.flags.frequency}</Badge> : null}
            </div>

            {!result.ok ? (
              <div className="p-4 rounded-lg bg-white/5 border border-white/10">
                <p className="text-red-100 mb-3">
                  <AlertCircle className="inline mr-2 text-amber-300" size={18} />
                  {result.reason}
                </p>
                {result.prefill && (
                  <button
                    type="button" onClick={() => openInCustom(result.prefill)}
                    className="flex items-center gap-2 px-4 py-2 bg-red-500/30 hover:bg-red-500/40 text-white rounded-lg text-sm font-medium transition-colors"
                  >
                    Conjugate it as a custom verb <ArrowRight size={16} />
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {/* Principal parts */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {result.conj.principalParts.map((f, i) => (
                    <div key={PRINCIPAL_LABELS[i]} className="bg-white/5 rounded-lg px-3 py-2.5 border border-white/10">
                      <div className="text-[11px] uppercase tracking-wide text-red-300">{PRINCIPAL_LABELS[i]}</div>
                      <div className="text-white font-semibold text-lg"><Forms forms={[f]} /></div>
                    </div>
                  ))}
                </div>

                <TenseTable title="Present" tense="pres" moods={['ind', 'subj', 'imp']} cells={cells} />
                <TenseTable title="Preterite" tense="pret" moods={['ind', 'subj']} cells={cells} />
                <NonFinite cells={cells} />

                {result.notes.length > 0 && (
                  <div className="space-y-2">
                    {result.notes.map((n) => (
                      <div key={n} className="flex items-start gap-2 text-sm text-amber-100">
                        <Info size={16} className="shrink-0 mt-0.5 text-amber-300" />
                        <span>{n}</span>
                      </div>
                    ))}
                  </div>
                )}

                <p className="text-xs text-red-200/70">
                  Forms are generated from the rules of the grammar; the first form in each cell is the usual one, the others are
                  attested or regular variants.
                </p>

                <button
                  type="button"
                  onClick={addToHistory}
                  disabled={inHistory}
                  className="w-full py-3 bg-gradient-to-r from-red-500 to-pink-500 text-white font-semibold rounded-lg hover:from-red-600 hover:to-pink-600 disabled:from-gray-500 disabled:to-gray-600 disabled:cursor-not-allowed transition-all shadow-lg hover:shadow-xl"
                >
                  {inHistory ? 'In History' : 'Add to History'}
                </button>
              </div>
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
              <h2 className="text-xl font-semibold text-white">Conjugation History</h2>
              <button type="button" onClick={() => setHistory([])} className="p-2 hover:bg-white/10 rounded-lg transition-colors" title="Clear history">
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
                      {h.conj.principalParts.join(' · ')}{h.english ? ` · ${h.english}` : ''}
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

function specLabel(spec) {
  if (spec.type === 'strong') return `strong, class ${spec.cls}`;
  if (spec.type === 'weak') return `weak, class ${spec.cls}`;
  if (spec.type === 'pretpres') return 'preterite-present';
  return 'irregular';
}
