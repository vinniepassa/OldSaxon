import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight, ArrowRight, Check, Copy, Info, Loader2, RotateCcw, Trash2, X, Languages, Database, Cpu, ChevronDown,
} from 'lucide-react';
import { loadDictionary } from '../lib/oldSaxonDb';
import { createTranslator } from '../lib/translator';

// ─────────────────────────────────────────────────────────────────
// Data loading (dictionary + Translator data files in /public/translator)
// ─────────────────────────────────────────────────────────────────

const DATA_URL = `${process.env.PUBLIC_URL || ''}/translator`;

async function fetchJson(name, optional = false) {
  const res = await fetch(`${DATA_URL}/${name}`);
  if (!res.ok) {
    if (optional) return null;
    throw new Error(`Could not download ${name} (${res.status}). Is it in public/translator/?`);
  }
  return res.json();
}

// Show the "Similar sentences" panel (lines of the Heliand that share words with the input)
const SHOW_SIMILAR = true;

let translatorPromise = null;
function loadTranslator() {
  if (!translatorPromise) {
    translatorPromise = (async () => {
      const [rows, heliand, memory, synonyms, senses] = await Promise.all([
        loadDictionary(), fetchJson('heliand.json'), fetchJson('memory.json', true), fetchJson('synonyms.json', true),
        fetchJson('senses.json', true),
      ]);
      // let the browser paint the loading message before the ~1 s lexicon build
      await new Promise((r) => setTimeout(r, 30));
      return createTranslator({ rows, heliand, memory: memory || [], synonyms, senses });
    })().catch((err) => {
      translatorPromise = null;
      throw err;
    });
  }
  return translatorPromise;
}

// ─────────────────────────────────────────────────────────────────
// Constants and small components
// ─────────────────────────────────────────────────────────────────

const EXAMPLES = {
  os: [
    'Thō sprak thē godes sunu te sīnun jungarun.',
    'Thar was ên gumo.',
    'Thea jungaron wārun an themu skipe endi thē wind was strang.',
    'Ik seggiu iu that thū sālig bist.',
    'Hē ni welda thea liudi farlātan, ak hē lērda sia.',
    'Thō gengun thea liudi te themu hūse thes kuninges.',
    'Hwē quam?',
    'Thiu thiorna gibar ēnan sunu.',
  ],
  en: [
    'The king saw the man.',
    'He gave the book to his son.',
    'Then the disciples went to the house.',
    'The good shepherd loves his sheep.',
    'Peter and John went to the sea.',
    'What did he say?',
    'The man did not come.',
    'The people were healed by the Saviour.',
  ],
};

const ROLE_STYLE = {
  SBJ: ['subject', 'bg-red-500/30 text-red-50 border-red-400/40'],
  V: ['verb', 'bg-pink-500/30 text-pink-50 border-pink-400/40'],
  OB1: ['object', 'bg-emerald-500/25 text-emerald-50 border-emerald-400/30'],
  OB1g: ['object (gen.)', 'bg-emerald-500/25 text-emerald-50 border-emerald-400/30'],
  OB2: ['indirect obj.', 'bg-amber-400/25 text-amber-50 border-amber-300/30'],
  PRD: ['predicate', 'bg-sky-500/25 text-sky-50 border-sky-400/30'],
  PP: ['prep. phrase', 'bg-violet-500/25 text-violet-50 border-violet-400/30'],
  'GEN+': ['possessor', 'bg-white/15 text-white border-white/20'],
  'GEN-': ['possessor', 'bg-white/15 text-white border-white/20'],
  GEN: ['possessor', 'bg-white/15 text-white border-white/20'],
  ADV: ['adverbial', 'bg-white/10 text-red-100 border-white/20'],
  VOC: ['address', 'bg-white/10 text-red-100 border-white/20'],
  conj: ['conjunction', 'bg-white/10 text-red-100 border-white/20'],
  sub: ['subordinator', 'bg-white/10 text-red-100 border-white/20'],
};

const textareaClass = 'w-full px-4 py-3 bg-white/20 border border-white/30 rounded-lg text-white placeholder-red-200 '
  + 'focus:outline-none focus:ring-2 focus:ring-red-400 focus:border-transparent text-lg resize-y min-h-[6rem]';
const cardClass = 'bg-white/10 backdrop-blur-lg rounded-2xl shadow-2xl border border-white/20';

function Badge({ children, tone = 'default' }) {
  const tones = {
    default: 'bg-white/10 text-red-100 border-white/20',
    accent: 'bg-red-500/30 text-white border-red-400/40',
    warn: 'bg-amber-400/20 text-amber-100 border-amber-300/30',
    ok: 'bg-emerald-500/20 text-emerald-50 border-emerald-400/30',
  };
  return <span className={`px-2.5 py-1 rounded-full text-xs font-medium border ${tones[tone]}`}>{children}</span>;
}

function RoleChip({ role }) {
  if (!role || !ROLE_STYLE[role]) return null;
  const [label, cls] = ROLE_STYLE[role];
  return <span className={`px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wide border ${cls}`}>{label}</span>;
}

/** Interlinear gloss: one column per word. */
function GlossLine({ gloss }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-3">
      {gloss.map((g, i) => (
        // eslint-disable-next-line react/no-array-index-key
        <div key={i} className="flex flex-col items-start min-w-0">
          <span className={`font-semibold ${g.known === false ? 'text-amber-200' : 'text-white'}`}>{g.form}</span>
          <span className="text-xs text-red-200 font-mono break-all">{g.gloss}</span>
          <span className="mt-1"><RoleChip role={g.role} /></span>
        </div>
      ))}
    </div>
  );
}

/** English → Old Saxon: constituents with their Old Saxon forms. */
function ConstituentTable({ gloss }) {
  if (!gloss.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <tbody>
          {gloss.map((g, i) => (
            // eslint-disable-next-line react/no-array-index-key
            <tr key={i} className="border-b border-white/10 last:border-0">
              <td className="py-2 pr-4 w-32"><RoleChip role={g.role} /></td>
              <td className="py-2 pr-4 text-white font-semibold">{g.form}</td>
              <td className="py-2 text-red-200">{g.gloss}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────

export default function Translator() {
  const [state, setState] = useState({ status: 'loading', translator: null, error: null });
  const [dir, setDir] = useState('os'); // source language: 'os' | 'en'
  const [input, setInput] = useState('');
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [copied, setCopied] = useState(false);
  const [showHow, setShowHow] = useState(false);
  const resultRef = useRef(null);

  useEffect(() => {
    let alive = true;
    loadTranslator()
      .then((t) => { if (alive) setState({ status: 'ready', translator: t, error: null }); })
      .catch((err) => { if (alive) setState({ status: 'error', translator: null, error: err.message }); });
    return () => { alive = false; };
  }, []);

  const retry = () => {
    setState({ status: 'loading', translator: null, error: null });
    loadTranslator()
      .then((t) => setState({ status: 'ready', translator: t, error: null }))
      .catch((err) => setState({ status: 'error', translator: null, error: err.message }));
  };

  const ready = state.status === 'ready';
  const memorySize = useMemo(() => (ready ? state.translator.memory.pairs.length : 0), [ready, state.translator]);

  const translate = (text = input, direction = dir) => {
    if (!ready || !text.trim()) return;
    const t = state.translator;
    const r = direction === 'os' ? t.osToEn(text) : t.enToOs(text);
    const res = { ...r, dir: direction, input: text.trim(), key: `${direction}:${text.trim()}` };
    setResult(res);
    setCopied(false);
    setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const swap = () => {
    const next = dir === 'os' ? 'en' : 'os';
    if (result && result.output) setInput(result.output);
    setDir(next);
    setResult(null);
  };

  const reset = () => {
    setInput('');
    setResult(null);
  };

  const handleCopy = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.output);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const addToHistory = () => {
    if (!result || !result.output) return;
    setHistory((prev) => [result, ...prev.filter((h) => h.key !== result.key)].slice(0, 15));
  };
  const inHistory = result && history.some((h) => h.key === result.key);

  const fromLabel = dir === 'os' ? 'Old Saxon' : 'English';
  const toLabel = dir === 'os' ? 'English' : 'Old Saxon';

  return (
    <div className="p-4 sm:p-8">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl sm:text-5xl font-bold text-white mb-2">Old Saxon Translator</h1>
          <p className="text-red-200 text-lg">
            Rule-based translation between Old Saxon and English, with word-by-word analysis
          </p>
        </div>

        {/* Input card */}
        <div className={`${cardClass} p-6 sm:p-8 mb-6`}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3">
              <span className="px-4 py-2 rounded-lg text-sm font-medium bg-red-500/40 text-white border border-red-400/50">{fromLabel}</span>
              <button
                type="button"
                onClick={swap}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/10 transition-colors"
                title="Swap languages"
              >
                <ArrowLeftRight className="text-red-100" size={18} />
              </button>
              <span className="px-4 py-2 rounded-lg text-sm font-medium bg-white/10 text-red-100 border border-white/10">{toLabel}</span>
            </div>
            <button
              type="button"
              onClick={reset}
              className="flex items-center gap-2 px-3 py-2 text-sm text-red-100 hover:bg-white/10 rounded-lg transition-colors"
              title="Reset"
            >
              <RotateCcw size={16} /> Reset
            </button>
          </div>

          <label htmlFor="translator-input" className="block text-red-100 font-medium mb-2 text-sm">
            {fromLabel} text
          </label>
          <div className="relative">
            <textarea
              id="translator-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); translate(); } }}
              placeholder={dir === 'os' ? 'e.g. Thō sprak thē godes sunu te sīnun jungarun.' : 'e.g. The king gave the people bread and water.'}
              className={`${textareaClass} pr-12`}
            />
            {input && (
              <button
                type="button"
                onClick={() => setInput('')}
                className="absolute right-2 top-2 p-2 hover:bg-white/10 rounded-lg transition-colors"
                title="Clear input"
              >
                <X className="text-red-200" size={20} />
              </button>
            )}
          </div>

          <div className="mt-2 text-xs text-red-200 min-h-[1rem]">
            {state.status === 'loading' && (
              <span className="flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Preparing the dictionary and the Heliand data (first visit only)…</span>
            )}
            {ready && `${dir === 'os' ? 'Accents optional (helag = hêlag) · ' : ''}Ctrl+Enter to translate · translation memory: ${memorySize.toLocaleString()} Heliand sentences`}
            {state.status === 'error' && (
              <span className="text-amber-200">{state.error} <button type="button" onClick={retry} className="underline">Retry</button></span>
            )}
          </div>

          <button
            type="button"
            onClick={() => translate()}
            disabled={!ready || !input.trim()}
            className="mt-5 w-full py-3 bg-gradient-to-r from-red-500 to-pink-500 text-white font-semibold rounded-lg hover:from-red-600 hover:to-pink-600 disabled:from-gray-500 disabled:to-gray-600 disabled:cursor-not-allowed transition-all shadow-lg hover:shadow-xl flex items-center justify-center gap-2"
          >
            <Languages size={20} /> Translate
          </button>
        </div>

        {/* Result */}
        {result && (
          <div ref={resultRef} className={`${cardClass} p-6 sm:p-8 mb-6 scroll-mt-24`}>
            <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
              <div className="min-w-0">
                <p className="text-sm text-red-200 mb-1">{toLabel}</p>
                <h2 className="text-2xl sm:text-3xl font-bold text-white break-words">{result.output || '—'}</h2>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={handleCopy} className="p-2 hover:bg-white/10 rounded-lg transition-colors" title="Copy translation">
                  {copied ? <Check className="text-green-300" size={20} /> : <Copy className="text-red-200" size={20} />}
                </button>
                <button type="button" onClick={() => setResult(null)} className="p-2 hover:bg-white/10 rounded-lg transition-colors" title="Close">
                  <X className="text-red-200" size={20} />
                </button>
              </div>
            </div>

            <div className="space-y-6">
              {result.sentences.map((s, i) => (
                // eslint-disable-next-line react/no-array-index-key
                <div key={i} className="p-4 rounded-lg bg-white/5 border border-white/10">
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    {s.source === 'memory'
                      ? <Badge tone="ok"><span className="inline-flex items-center gap-1"><Database size={12} />{s.reference || 'translation memory'}</span></Badge>
                      : <Badge tone="accent"><span className="inline-flex items-center gap-1"><Cpu size={12} />rule-based</span></Badge>}
                    {result.sentences.length > 1 && <span className="text-white font-medium">{s.output}</span>}
                  </div>
                  {result.dir === 'os' ? <GlossLine gloss={s.gloss} /> : <ConstituentTable gloss={s.gloss} />}
                  {s.notes.map((n) => (
                    <div key={n} className="flex items-start gap-2 mt-3 text-sm text-amber-100">
                      <Info size={16} className="shrink-0 mt-0.5 text-amber-300" />
                      <span>{n}</span>
                    </div>
                  ))}
                  {SHOW_SIMILAR && s.similar && s.similar.length > 0 && (
                    <div className="mt-4">
                      <p className="text-xs text-red-200 mb-2">Similar lines in the Heliand</p>
                      <div className="space-y-1">
                        {s.similar.map(([os, en, , , ref]) => (
                          <button
                            key={os}
                            type="button"
                            onClick={() => { const t = result.dir === 'os' ? os : en; setInput(t); translate(t, result.dir); }}
                            className="w-full text-left text-sm px-3 py-1.5 rounded hover:bg-white/10 transition-colors"
                          >
                            <span className="text-white">{os}</span>
                            <ArrowRight className="inline mx-2 text-red-400" size={14} />
                            <span className="text-red-200">{en}</span>
                            {ref && <span className="ml-2 text-xs text-red-300/70">{ref}</span>}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {result.output && (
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
            {EXAMPLES[dir].map((w) => (
              <button
                key={w}
                type="button"
                disabled={!ready}
                onClick={() => { setInput(w); translate(w, dir); }}
                className="px-4 py-2 bg-white/20 hover:bg-white/30 text-red-100 rounded-lg transition-colors text-sm disabled:opacity-50 disabled:cursor-wait text-left"
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        {/* How it works */}
        <div className={`${cardClass} p-6 mb-6`}>
          <button type="button" onClick={() => setShowHow((v) => !v)} className="w-full flex items-center justify-between text-left">
            <h2 className="text-xl font-semibold text-white">How it works</h2>
            <ChevronDown className={`text-red-200 transition-transform ${showHow ? 'rotate-180' : ''}`} size={20} />
          </button>
          {showHow && (
            <div className="mt-4 space-y-3 text-red-100 text-sm leading-relaxed">
              <p>
                The translator runs entirely in your browser; no AI model is involved. Old Saxon words are analysed
                with the Declinator and Conjugator engines and with every form attested in the Heliand. Because Old
                Saxon word order is free, grammatical roles are assigned by case, agreement with the verb and the
                argument patterns each verb shows in the Heliand.
              </p>
              <p>
                English input is parsed by position (subject, verb, objects), mapped to Old Saxon words through the
                dictionary, and inflected with the same engines. Word order follows the Old Saxon verb-second rule.
              </p>
              <p>
                The translation memory holds all 3,549 sentences of the Heliand with a literal English translation,
                aligned line by line (via Köne’s 1855 German translation). A Heliand sentence typed in the normalised
                spelling or in the manuscript spelling is answered from it and marked with its line numbers; other
                input shows the most similar Heliand lines.
              </p>
              <p>
                The same aligned text taught the translator which English word fits each Old Saxon word in the
                Heliand (e.g. waldand “ruler”, frōd “wise”), and supplies English for Heliand words the dictionary lacks.
              </p>
              <p className="text-red-200/80">
                Limits: short clauses work best; relative clauses, long poetic variation and idioms are only partly
                handled. Treebank data: HeliPaD (Walkden 2015), CC BY 4.0. Dictionary: Tiefenbach (2010).
              </p>
            </div>
          )}
        </div>

        {/* History */}
        {history.length > 0 && (
          <div className={`${cardClass} p-6`}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-semibold text-white">Translation History</h2>
              <button type="button" onClick={() => setHistory([])} className="p-2 hover:bg-white/10 rounded-lg transition-colors" title="Clear history">
                <Trash2 className="text-red-200" size={20} />
              </button>
            </div>
            <div className="space-y-3">
              {history.map((h) => (
                <button
                  key={h.key}
                  type="button"
                  onClick={() => { setDir(h.dir); setInput(h.input); setResult(h); }}
                  className="w-full flex items-center justify-between p-4 bg-white/5 hover:bg-white/10 rounded-lg border border-white/10 text-left transition-colors"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <span className="text-white font-semibold truncate">{h.input}</span>
                    <ArrowRight className="text-red-400 shrink-0" size={18} />
                    <span className="text-red-200 text-sm truncate">{h.output}</span>
                  </div>
                  <span className="text-xs text-red-300 ml-4 shrink-0">{h.dir === 'os' ? 'OS → EN' : 'EN → OS'}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
