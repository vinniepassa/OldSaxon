import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, BookOpen, Globe, FileText, GitBranch, Table, Type, Repeat, Languages,
} from 'lucide-react';

// ═════════════════════════════════════════════════════════════════
// Time-scaled tree of the Germanic languages
// ═════════════════════════════════════════════════════════════════
//
// Dates are approximate and follow the usual handbook datings
// (Proto-Germanic c. 500 BCE; Northwest Germanic dissolving by c. 500 CE;
// conventional "Old" periods of the attested languages).
//
// node fields
//   start  – when the branch becomes distinct (dot)
//   split  – when it diverges into its children (vertical connector)
//   y      – row (manual, for legibility)
//   dashed – contested grouping (areal / wave-model interpretations)
// leaf fields
//   bar    – [from, to] conventional "Old" period of the attested language
//   later  – dotted continuation to the present, with modern descendants
//   extinct, faint (fragmentary attestation), highlight (Old Saxon)

const TREE = {
  id: 'pgmc', label: 'Proto-Germanic', date: 'c. 500 BCE', start: -500, split: -100, y: 2.0,
  note: 'Defined by Grimm’s and Verner’s laws; usually placed in the Jastorf culture and southern Scandinavia, c. 500 BCE.',
  children: [
    {
      id: 'egmc', label: 'East Germanic', date: 'c. 1st c. BCE', start: -100, split: 100, y: 0.5,
      note: 'Branch of the peoples who migrated to the Vistula and beyond; entirely extinct.',
      children: [
        {
          id: 'gothic', label: 'Gothic', start: 100, bar: [350, 600], y: 0,
          later: { to: 1560, text: '† extinct (Crimean Gothic, c. 1560)' }, extinct: true,
          note: 'Wulfila’s Bible translation, c. 350 CE: the earliest extensive Germanic text.',
        },
        {
          id: 'vandalic', label: 'Vandalic, Burgundian …', start: 100, bar: [400, 550], y: 1,
          later: { text: '† extinct' }, extinct: true, faint: true,
          note: 'Known only from names and a few words.',
        },
      ],
    },
    {
      id: 'nwgmc', label: 'Northwest Germanic', date: 'c. 1st c. BCE', start: -100, split: 200, y: 4.85,
      note: 'Common ancestor of all living Germanic languages; seen in the older runic inscriptions (from c. 200 CE).',
      children: [
        {
          id: 'norse', label: 'Proto-Norse', date: 'c. 200 CE', start: 200, split: 800, y: 2.7,
          note: 'Attested in Elder Futhark runic inscriptions, c. 200–800 CE.',
          children: [
            {
              id: 'own', label: 'Old West Norse', start: 800, bar: [1000, 1350], y: 2.2,
              later: { text: 'Icelandic, Faroese, Norwegian' },
              note: 'Old Icelandic and Old Norwegian; manuscripts from c. 1150.',
            },
            {
              id: 'oen', label: 'Old East Norse', start: 800, bar: [1000, 1350], y: 3.2,
              later: { text: 'Danish, Swedish' },
              note: 'Old Danish and Old Swedish (runic, then manuscripts from c. 1250).',
            },
          ],
        },
        {
          id: 'pwgmc', label: 'Proto-West Germanic', date: 'c. 200 CE', start: 200, split: 350, y: 7.0, labelBelow: true,
          note: 'Now widely accepted as a real proto-language (e.g. Ringe & Taylor 2014).',
          children: [
            {
              id: 'nsg', label: 'North Sea Gmc. (Ingvaeonic)', date: 'c. 350 CE', start: 350, split: 400, y: 5.75, dashed: true, labelBelow: true,
              note: 'Contested: a genetic node, or a zone of shared (areal) innovations?',
              children: [
                {
                  id: 'af', label: 'Anglo-Frisian', date: 'c. 400 CE', start: 400, split: 450, y: 4.9, dashed: true, labelBelow: true,
                  note: 'Contested: shared Anglo-Frisian features may be partly later contact across the North Sea.',
                  children: [
                    {
                      id: 'oe', label: 'Old English', start: 450, bar: [450, 1150], y: 4.4,
                      later: { text: 'English, Scots' },
                      note: 'Settlement of Britain from the 5th c.; texts from c. 700.',
                    },
                    {
                      id: 'ofris', label: 'Old Frisian', start: 450, bar: [1200, 1550], y: 5.4,
                      later: { text: 'West, North & Saterland Frisian' },
                      note: 'Runic Frisian earlier; legal manuscripts from the 13th c.',
                    },
                  ],
                },
                {
                  id: 'os', label: 'Old Saxon', start: 400, bar: [800, 1150], y: 6.6, highlight: true,
                  later: { text: 'Low German (Low Saxon)' },
                  note: 'Heliand, first half of the 9th c.; becomes Middle Low German in the 12th c.',
                },
              ],
            },
            {
              id: 'wr', label: 'Weser–Rhine (Istvaeonic)', date: 'c. 350 CE', start: 350, split: 450, y: 7.8, dashed: true, labelBelow: true,
              note: 'Franconian dialects; grouping based on Maurer’s classification.',
              children: [
                {
                  id: 'odu', label: 'Old Dutch (Old Low Franconian)', start: 450, bar: [500, 1150], y: 7.8,
                  later: { text: 'Dutch, Afrikaans' },
                  note: 'Sparse records (e.g. Wachtendonck Psalms, 10th c.).',
                },
              ],
            },
            {
              id: 'elbe', label: 'Elbe Germanic (Irminonic)', date: 'c. 350 CE', start: 350, split: 450, y: 9.5, dashed: true,
              note: 'Grouping based on Maurer’s classification.',
              children: [
                {
                  id: 'ohg', label: 'Old High German', start: 450, bar: [750, 1050], y: 9.0,
                  later: { text: 'German, Luxembourgish, Yiddish' },
                  note: 'Defined by the Second (High German) Consonant Shift.',
                },
                {
                  id: 'lango', label: 'Langobardic', start: 450, bar: [568, 1000], y: 10.0,
                  later: { text: '† extinct' }, extinct: true, faint: true,
                  note: 'Known from names and legal terms in Latin texts from Lombard Italy.',
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

// Piecewise-linear time axis: 1–600 CE is stretched for legibility.
const AXIS = [[-600, 0], [1, 150], [600, 480], [2050, 880]];
const PAD_L = 24;
const ROW = 56;
const TOP = 40;
const LABEL_X = PAD_L + 892;
const WIDTH = LABEL_X + 236;
const HEIGHT = TOP + 10 * ROW + 70;

function x(year) {
  for (let i = 1; i < AXIS.length; i++) {
    const [y0, p0] = AXIS[i - 1];
    const [y1, p1] = AXIS[i];
    if (year <= y1) return PAD_L + p0 + ((year - y0) / (y1 - y0)) * (p1 - p0);
  }
  return PAD_L + AXIS[AXIS.length - 1][1];
}
const y = (row) => TOP + row * ROW;

const COLORS = {
  line: 'rgba(254, 202, 202, 0.75)',
  node: '#f87171',
  bar: '#f87171',
  extinct: '#94a3b8',
  highlight: '#fcd34d',
  text: '#fee2e2',
  muted: 'rgba(254, 202, 202, 0.7)',
  halo: '#2b1620',
};

// Dark outline behind text so labels stay readable where they cross lines.
const HALO = { stroke: COLORS.halo, strokeWidth: 4, paintOrder: 'stroke', strokeLinejoin: 'round' };

const yearLabel = (yr) => (yr < 0 ? `${-yr} BCE` : `${yr} CE`);

function TreeNode({ node, parentSplit }) {
  const ny = y(node.y);
  const dash = node.dashed ? '6 4' : undefined;
  const isLeaf = !node.children;
  const color = node.highlight ? COLORS.highlight : node.extinct ? COLORS.extinct : COLORS.bar;
  const elements = [];

  // branch from the parent's split to this node's start
  if (parentSplit != null) {
    elements.push(
      <line key="in" x1={x(parentSplit)} y1={ny} x2={x(node.start)} y2={ny}
        stroke={node.highlight ? COLORS.highlight : COLORS.line} strokeWidth={node.highlight ? 2.5 : 1.5} strokeDasharray={dash} />,
    );
  }

  if (!isLeaf) {
    const ys = node.children.map((c) => y(c.y));
    elements.push(
      <line key="stem" x1={x(node.start)} y1={ny} x2={x(node.split)} y2={ny} stroke={COLORS.line} strokeWidth={1.5} strokeDasharray={dash} />,
      <line key="conn" x1={x(node.split)} y1={Math.min(...ys, ny)} x2={x(node.split)} y2={Math.max(...ys, ny)} stroke={COLORS.line} strokeWidth={1.5} strokeDasharray={dash} />,
      <circle key="dot" cx={x(node.start)} cy={ny} r={5} fill={node.dashed ? '#1e293b' : COLORS.node} stroke={COLORS.node} strokeWidth={2}>
        <title>{`${node.label} (${node.date}). ${node.note}`}</title>
      </circle>,
      <text key="lbl" x={x(node.start) + 8} y={node.labelBelow ? ny + 18 : ny - 9} fill={COLORS.text} fontSize="12" fontWeight="600" style={HALO}>
        {node.label}
        <tspan fill={COLORS.muted} fontWeight="400">{` · ${node.date}`}</tspan>
      </text>,
    );
    node.children.forEach((c) => elements.push(<TreeNode key={c.id} node={c} parentSplit={node.split} />));
    return <g>{elements}</g>;
  }

  // leaf: pre-attestation line, "Old" period bar, later stages
  const [b0, b1] = node.bar;
  elements.push(
    <line key="pre" x1={x(node.start)} y1={ny} x2={x(b0)} y2={ny}
      stroke={node.highlight ? COLORS.highlight : COLORS.line} strokeWidth={node.highlight ? 2.5 : 1.5} />,
  );
  if (node.later) {
    const end = node.later.to || (node.extinct ? b1 : 2000);
    if (end > b1) {
      elements.push(
        <line key="post" x1={x(b1)} y1={ny} x2={x(end)} y2={ny} stroke={color} strokeWidth={2} strokeDasharray="2 4" opacity={0.8} />,
      );
    }
    elements.push(
      <text key="desc" x={LABEL_X} y={ny + 4} fill={node.highlight ? COLORS.highlight : COLORS.muted} fontSize="12"
        fontWeight={node.highlight ? 700 : 400}>
        {node.extinct ? node.later.text : `→ ${node.later.text}`}
      </text>,
    );
  }
  elements.push(
    <rect key="bar" x={x(b0)} y={ny - 6} width={Math.max(x(b1) - x(b0), 4)} height={12} rx={4}
      fill={color} opacity={node.faint ? 0.45 : 1}
      style={node.highlight ? { filter: 'drop-shadow(0 0 6px rgba(252, 211, 77, 0.8))' } : undefined}>
      <title>{`${node.label}, c. ${yearLabel(b0)}–${yearLabel(b1)}. ${node.note}`}</title>
    </rect>,
    <text key="lbl" x={x(b0)} y={ny - 11} style={HALO} fill={node.highlight ? COLORS.highlight : COLORS.text}
      fontSize={node.highlight ? 14 : 12.5} fontWeight={node.highlight ? 800 : 600}>
      {node.highlight ? '★ ' : ''}{node.label}
      <tspan fill={node.highlight ? COLORS.highlight : COLORS.muted} fontWeight="400" fontSize="11.5">
        {` c. ${b0}–${b1}`}
      </tspan>
    </text>,
  );
  return <g>{elements}</g>;
}

function GermanicTree() {
  const ticks = [-500, -250, 1, 200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000];
  const axisY = HEIGHT - 34;
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-white/10 bg-slate-900/40">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="min-w-[960px] w-full h-auto"
          role="img"
          aria-label="Time-scaled family tree of the Germanic languages, highlighting Old Saxon within North Sea Germanic"
        >
          {/* Old Saxon highlight band */}
          <rect x={0} y={y(6.6) - 28} width={WIDTH} height={40} fill="rgba(252, 211, 77, 0.08)" />

          {/* grid + axis */}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} y1={TOP - 20} x2={x(t)} y2={axisY} stroke="rgba(255,255,255,0.07)" />
              <text x={x(t)} y={axisY + 18} fill={COLORS.muted} fontSize="11" textAnchor="middle">{yearLabel(t)}</text>
            </g>
          ))}
          <line x1={x(-600)} y1={axisY} x2={x(2050)} y2={axisY} stroke={COLORS.muted} />
          <line x1={x(1)} y1={TOP - 20} x2={x(1)} y2={axisY} stroke="rgba(255,255,255,0.25)" strokeDasharray="3 3" />

          {/* Franconian / continental influence on Old Saxon */}
          <path
            d={`M ${x(1150) + 6} ${y(6.6)} C ${x(1150) + 60} ${y(6.6) + 10}, ${x(1150) + 60} ${y(7.8) - 10}, ${x(1150) + 6} ${y(7.8)}`}
            fill="none" stroke={COLORS.highlight} strokeWidth={1.5} strokeDasharray="4 3" opacity={0.85}
          />
          <text x={x(1150) + 52} y={y(7.2) + 4} fill={COLORS.highlight} fontSize="11" opacity={0.9} style={HALO}>
            continental (Franconian) features
          </text>

          <TreeNode node={TREE} parentSplit={null} />
        </svg>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-x-6 gap-y-2 mt-3 text-xs text-red-100">
        <span className="flex items-center gap-2">
          <svg width="28" height="10" aria-hidden="true"><line x1="0" y1="5" x2="28" y2="5" stroke={COLORS.line} strokeWidth="2" /></svg>
          generally accepted subgroup
        </span>
        <span className="flex items-center gap-2">
          <svg width="28" height="10" aria-hidden="true"><line x1="0" y1="5" x2="28" y2="5" stroke={COLORS.line} strokeWidth="2" strokeDasharray="6 4" /></svg>
          contested grouping (genetic node vs. areal convergence)
        </span>
        <span className="flex items-center gap-2">
          <svg width="28" height="10" aria-hidden="true"><rect x="0" y="0" width="28" height="10" rx="3" fill={COLORS.bar} /></svg>
          conventional “Old” period
        </span>
        <span className="flex items-center gap-2">
          <svg width="28" height="10" aria-hidden="true"><line x1="0" y1="5" x2="28" y2="5" stroke={COLORS.bar} strokeWidth="2" strokeDasharray="2 4" /></svg>
          later stages to the present
        </span>
        <span className="flex items-center gap-2">
          <svg width="28" height="10" aria-hidden="true"><rect x="0" y="0" width="28" height="10" rx="3" fill={COLORS.extinct} /></svg>
          extinct (pale = fragmentary)
        </span>
      </div>
      <p className="text-xs text-red-200/80 mt-3 leading-relaxed">
        Dates are approximate. Dots mark when a branch is usually thought to have become distinct, and vertical
        lines mark where it split. The time axis is stretched between 1 and 600 CE so the migration-period
        branchings stay legible. The subdivision of West Germanic into North Sea, Weser–Rhine and Elbe Germanic
        follows Maurer’s model; many scholars see these as dialect zones rather than clean branches.
        Hover over a dot or bar for details.
      </p>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════
// Page
// ═════════════════════════════════════════════════════════════════

const card = 'bg-white/10 backdrop-blur-lg rounded-2xl p-6 sm:p-8 shadow-2xl border border-white/20';
const inner = 'bg-white/5 rounded-lg p-4 border border-white/10';

function Feature({ title, children }) {
  return (
    <div className={inner}>
      <h3 className="text-lg font-semibold text-white mb-2">{title}</h3>
      <div className="text-red-100 text-sm leading-relaxed space-y-2">{children}</div>
    </div>
  );
}

const OS = ({ children }) => <em className="text-white not-italic font-medium">{children}</em>;

function ToolLink({ to, icon: Icon, title, text }) {
  return (
    <Link to={to} className="block">
      <div className="bg-white/5 hover:bg-white/10 rounded-lg p-6 border border-white/10 transition-all group">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <Icon className="text-red-400 shrink-0 mt-1" size={24} />
            <div>
              <h3 className="text-2xl font-semibold text-white mb-2">{title}</h3>
              <p className="text-red-100">{text}</p>
            </div>
          </div>
          <ArrowRight className="text-red-400 group-hover:translate-x-2 transition-transform shrink-0" size={24} />
        </div>
      </div>
    </Link>
  );
}

function ComingSoon({ icon: Icon, title, text }) {
  return (
    <div className="bg-white/5 rounded-lg p-6 border border-white/10 opacity-60">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <Icon className="text-red-400 shrink-0 mt-1" size={24} />
          <div>
            <h3 className="text-2xl font-semibold text-white mb-2">{title}</h3>
            <p className="text-red-100">{text}</p>
          </div>
        </div>
        <span className="text-red-300 text-sm font-medium shrink-0">Coming Soon</span>
      </div>
    </div>
  );
}

export default function About() {
  return (
    <div className="p-4 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Hero */}
        <div className={card}>
          <div className="flex items-center space-x-3 mb-4">
            <BookOpen className="text-red-400" size={40} />
            <h1 className="text-4xl sm:text-5xl font-bold text-white">Old Saxon Tools</h1>
          </div>
          <p className="text-red-100 text-lg leading-relaxed">
            A digital toolkit for studying Old Saxon (Old Low German). It offers phonetic transcription and full
            declension and conjugation tables, built on a lexical database of about 8,600 dictionary entries. A
            translation tool is in development.
          </p>
        </div>

        {/* Tools */}
        <div className={card}>
          <h2 className="text-3xl font-bold text-white mb-6">Available Tools</h2>
          <div className="space-y-4">
            <ToolLink
              to="/ipa-converter" icon={Type} title="IPA Converter"
              text="Convert Old Saxon orthography to an International Phonetic Alphabet transcription."
            />
            <ToolLink
              to="/noun-declinator" icon={Table} title="Declinator"
              text="Full declension tables for nouns, adjectives (strong and weak), pronouns, determiners and numerals, from the dictionary or for any word you enter."
            />
            <ToolLink
              to="/verb-conjugator" icon={Repeat} title="Conjugator"
              text="Full conjugation tables for strong (classes I–VII), weak, preterite-present and irregular verbs, from the dictionary or for any verb you enter."
            />
            <ComingSoon icon={Languages} title="Translator" text="Translate between Old Saxon and modern languages." />
          </div>
        </div>

        {/* The language */}
        <div className={card}>
          <h2 className="text-3xl font-bold text-white mb-4 flex items-center">
            <Globe className="mr-3 text-red-400" size={32} />
            Old Saxon in Brief
          </h2>
          <div className="space-y-4 text-red-100 leading-relaxed">
            <p>
              Old Saxon is the earliest recorded stage of Low German. It is a West Germanic language, written from
              the 9th century until the 12th, when it develops into Middle Low German. It was spoken by the
              Saxons between the Rhine/IJssel and the Elbe: present-day northern Germany, the eastern Netherlands
              and parts of southern Jutland. The Saxons traditionally fell into Westphalians, Angrians (Engern),
              Eastphalians and Nordalbingians. Their incorporation into the Frankish realm after Charlemagne’s
              Saxon Wars (772–804) and the Christian mission that followed explain why almost all surviving texts
              are religious, and why they were written in Latin script in monastic and canonical centres.
            </p>
            <p>
              Its place within West Germanic is a long-standing problem. Old Saxon shares many innovations with
              Old English and Old Frisian (the North Sea Germanic or “Ingvaeonic” features) but carries them out
              less consistently, and it also shares features with Franconian and Old High German. It therefore sits
              at the meeting point of North Sea Germanic and continental West Germanic.
            </p>
          </div>
        </div>

        {/* Family tree */}
        <div className={card}>
          <h2 className="text-3xl font-bold text-white mb-2 flex items-center">
            <GitBranch className="mr-3 text-red-400" size={32} />
            Old Saxon in the Germanic Family
          </h2>
          <p className="text-red-100 mb-5 leading-relaxed">
            A time-scaled tree from Proto-Germanic (c. 500 BCE) to the present. Old Saxon is highlighted: it
            descends from North Sea Germanic but shows strong continental influence, marked here by the dashed arc
            to Old Dutch.
          </p>
          <GermanicTree />
        </div>

        {/* Features */}
        <div className={card}>
          <h2 className="text-3xl font-bold text-white mb-4">Distinctive Linguistic Features</h2>
          <div className="grid md:grid-cols-2 gap-4">
            <Feature title="North Sea Germanic traits">
              <p>
                <strong className="text-white">Nasal spirant law</strong> (applied only partly): a nasal is lost
                before a fricative, with compensatory lengthening: <OS>ūs</OS> ‘us’, <OS>fīf</OS> ‘five’,{' '}
                <OS>ōthar</OS> ‘other’. Compare Old High German <em>uns, fimf, andar</em>.
              </p>
              <p>
                <strong className="text-white">Uniform verbal plural</strong>: one ending for all persons,{' '}
                <OS>wī / gī / sia helpad</OS>. Compare Old High German <em>helfemēs, helfet, helfant</em>.
              </p>
              <p>
                The pronoun <OS>hē</OS> ‘he’ (Old High German <em>er</em>) and a-stem plurals in <OS>-os/-as</OS>{' '}
                (<OS>dagos</OS> ‘days’; Old High German <em>taga</em>).
              </p>
            </Feature>
            <Feature title="Consonantism">
              <p>
                <strong className="text-white">No Second (High German) Consonant Shift</strong>:{' '}
                <OS>tehan, dag, watar, makōn</OS>. Compare Old High German <em>zehan, tag, wazzar, mahhōn</em>.
              </p>
              <p>
                <strong className="text-white">West Germanic gemination</strong> before <em>j</em>:{' '}
                <OS>biddian</OS> ‘ask’, <OS>sėttian</OS> ‘set’. Compare Gothic <em>bidjan, satjan</em>.
              </p>
              <p>
                The voiced bilabial fricative <OS>ƀ</OS> alternates with final <OS>f</OS>:{' '}
                <OS>hof</OS> ‘court’, genitive <OS>hoƀes</OS>. The Declinator applies this alternation automatically.
              </p>
            </Feature>
            <Feature title="Vocalism">
              <p>
                Proto-Germanic <em>*ai</em> and <em>*au</em> become long monophthongs, usually written{' '}
                <OS>ê</OS> and <OS>ô</OS> in normalised editions: <OS>stên</OS> ‘stone’, <OS>ôga</OS> ‘eye’,{' '}
                <OS>bôm</OS> ‘tree’. Compare Old High German <em>stein, ouga, boum</em>.
              </p>
              <p>
                The inherited long vowels <OS>ē</OS> and <OS>ō</OS> stay distinct from these (<OS>hē</OS> ‘he’,{' '}
                <OS>fōt</OS> ‘foot’). Umlaut is written mainly for short <em>a</em> (<OS>ė</OS>, as in <OS>hėbbian</OS>).
              </p>
            </Feature>
            <Feature title="Morphology">
              <p>
                Three genders and four main cases, plus an <strong className="text-white">instrumental</strong>{' '}
                surviving in the singular of a-stems and adjectives (<OS>dagu</OS>, <OS>hêlagu</OS>). A{' '}
                <strong className="text-white">dual</strong> survives in the 1st- and 2nd-person pronouns{' '}
                (<OS>wit, git, unk, ink</OS>).
              </p>
              <p>
                Strong and weak adjective declensions. Accusative singular masculine <OS>-na</OS> appears after a
                heavy root plus light suffix (<OS>hêlagna</OS>). Verbs fall into seven ablaut classes, three weak
                classes and the preterite-presents.
              </p>
            </Feature>
          </div>
        </div>

        {/* Corpus */}
        <div className={card}>
          <h2 className="text-3xl font-bold text-white mb-4 flex items-center">
            <FileText className="mr-3 text-red-400" size={32} />
            The Textual Record
          </h2>
          <div className="space-y-4 text-red-100 leading-relaxed">
            <p>
              <strong className="text-white">Hēliand</strong>: a Gospel harmony of about 6,000 alliterative long
              lines, composed in the first half of the 9th century and often linked to Fulda or Werden. It survives
              in two nearly complete manuscripts and four fragments:
            </p>
            <ul className="grid sm:grid-cols-2 gap-2 text-sm">
              {[
                ['M', 'Munich, Bayerische Staatsbibliothek, Cgm 25'],
                ['C', 'London, British Library, Cotton Caligula A VII'],
                ['P', 'Prague fragment (found 1881)'],
                ['V', 'Vatican, Pal. lat. 1447 (identified 1894)'],
                ['S', 'Straubing fragment (found in the late 1970s)'],
                ['L', 'Leipzig fragment (found 2006)'],
              ].map(([sig, text]) => (
                <li key={sig} className={`${inner} flex gap-3 py-2.5`}>
                  <span className="text-red-300 font-mono font-bold">{sig}</span>
                  <span>{text}</span>
                </li>
              ))}
            </ul>
            <p>
              <strong className="text-white">Genesis</strong>: three fragments of a biblical poem in the same
              Vatican manuscript (Pal. lat. 1447). The Old English <em>Genesis B</em> is a translation of a lost part
              of it, as Eduard Sievers deduced in 1875; the 1894 discovery of the Vatican fragments confirmed this.
            </p>
            <p>
              <strong className="text-white">Shorter texts</strong>: the Baptismal Vow (Pal. lat. 577, with mixed
              dialect features), the Old Saxon Confession, the Gernrode Psalm commentary, the Essen All Saints
              homily, the Freckenhorst rent roll (<em>Heberegister</em>), and many glosses, e.g. on Prudentius and
              Juvencus. Many of the later texts come from communities of secular canonesses such as Essen,
              Freckenhorst and Gernrode.
            </p>
          </div>
        </div>

        {/* Research questions */}
        <div className={card}>
          <h2 className="text-3xl font-bold text-white mb-4">Open Questions in Research</h2>
          <div className="grid md:grid-cols-3 gap-4">
            <Feature title="One node or a contact zone?">
              <p>
                It is debated whether North Sea Germanic was a proto-language or a set of innovations spread by
                contact. Old Saxon’s partial and uneven share of these features is central to that debate.
              </p>
            </Feature>
            <Feature title="Dialect geography">
              <p>
                North Sea Germanic features are unevenly spread across Old Saxon sources. The Straubing fragment
                is the most Ingvaeonic. One recent proposal links the distribution to communication along river
                basins.
              </p>
            </Feature>
            <Feature title="Written vs. spoken Old Saxon">
              <p>
                Middle Low German has fewer North Sea traits than Old Saxon. Some scholars explain this by later
                High German influence; others suggest written Old Saxon was partly an artificial scribal norm shaped
                by Old English and Franconian conventions.
              </p>
            </Feature>
          </div>
        </div>

        {/* References */}
        <div className={card}>
          <h2 className="text-2xl font-bold text-white mb-4">Further Reading</h2>
          <ul className="space-y-2 text-red-100 text-sm leading-relaxed">
            <li>Gallée, J. H. <em>Altsächsische Grammatik</em>. 3rd ed. by H. Tiefenbach. Tübingen: Niemeyer, 1993.</li>
            <li>Holthausen, F. <em>Altsächsisches Elementarbuch</em>. 2nd ed. Heidelberg: Winter, 1921.</li>
            <li>Cathey, J. E. <em>Old Saxon</em>. Languages of the World/Materials 252. Munich: Lincom, 2000.</li>
            <li>Tiefenbach, H. <em>Altsächsisches Handwörterbuch / A Concise Old Saxon Dictionary</em>. Berlin: De Gruyter, 2010.</li>
            <li>Köbler, G. <em>Altsächsisches Wörterbuch</em> (online edition).</li>
            <li>Behaghel, O. (ed.), rev. B. Taeger. <em>Heliand und Genesis</em>. 10th ed. Tübingen: Niemeyer, 1996.</li>
            <li>Ringe, D. &amp; A. Taylor. <em>The Development of Old English</em>. Oxford: OUP, 2014.</li>
            <li>Fulk, R. D. <em>A Comparative Grammar of the Early Germanic Languages</em>. Amsterdam: Benjamins, 2018.</li>
          </ul>
        </div>

        {/* Footer */}
        <div className="bg-white/10 backdrop-blur-lg rounded-2xl p-6 shadow-2xl border border-white/20 text-center">
          <p className="text-red-100 text-sm">
            An educational resource for students and scholars of Old Saxon and historical Germanic linguistics.
          </p>
        </div>
      </div>
    </div>
  );
}
