import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useInventory } from '../hooks/useInventory';
import { useMapOverrides } from '../hooks/useMapOverrides';
import { Icon } from '../components/Icons';
import { HungryHippo, type HippoMood } from '../components/HungryHippo';
import { ownerOf, type Owner } from '../lib/configmap';
import { displayPath, editorLink, formatTokens, percentOf } from '../lib/format';
import type { FileData, Inventory } from '../lib/types';
import {
  BASIS_LABEL, blurb, compareRuns, defaultScenario, momentText, normalizeTouched, parseRunSummary, pathsToRead, pickSkill,
  sameScenario, simulate, skillsFor, summarize, type Clash, type Rider, type RunSummary, type Scenario, type ScorePart, type Simulation, type Stage,
} from '../lib/simulator';

const LAST_KEY = 'hippo-simulator-last';
const BASELINE_KEY = 'hippo-simulator-baseline';
const STAGE_AT_MS = [0, 2600, 3900, 6000, 7700];
const DONE = 5;
const MAX_VOICE_FILES = 4;

interface Play {
  sim: Simulation;
  id: number;
  skip: boolean;
}

type Selection = { kind: 'rider'; path: string } | { kind: 'menu' };

type OwnerFor = (r: Rider) => Owner;

const STEPS: { title: string; sub: string; text: string }[] = [
  { title: 'All aboard', sub: 'Session start', text: 'Before you type a word, everything that loads every session climbs into the hippo: CLAUDE.md and AGENTS.md files, rules without paths:, the memory index and one line per skill.' },
  { title: 'The order', sub: 'Your prompt', text: 'You ask for something. Your words ride along too, usually as the smallest passenger.' },
  { title: 'The bouncer', sub: 'Files touched', text: 'Claude opens files. Rules with paths: wait at the door, and only the ones whose guest list matches a touched file get in.' },
  { title: 'The kitchen', sub: 'Skill invoked', text: 'Skills sit on the menu as one-line descriptions. Only the dish you order gets cooked, and its whole recipe stays on the table.' },
  { title: 'Inspection', sub: 'The score', text: 'Points come off for tourists, dueling GPS voices, evil twins and an overstuffed hippo. Every deduction shows its math.' },
];

const ROLE_LABEL: Record<Rider['role'], string> = {
  instructions: 'Instructions',
  alwaysRule: 'Rule, no paths:',
  import: 'Imported file',
  memory: 'Memory index',
  scopedRule: 'Rule with paths:',
  skillBody: 'Skill body',
};

const ROLE_ICON: Record<Rider['role'], string> = {
  instructions: 'book',
  alwaysRule: 'list',
  import: 'link',
  memory: 'brain',
  scopedRule: 'list',
  skillBody: 'zap',
};

const WHEN: Record<Stage, string> = {
  start: 'Session start',
  prompt: 'With your prompt',
  touch: 'When Claude touches a matching file',
  skill: 'When the skill is invoked',
};

function readSummary(key: string): RunSummary | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? parseRunSummary(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeSummary(key: string, summary: RunSummary | null) {
  try {
    if (summary) localStorage.setItem(key, JSON.stringify(summary));
    else localStorage.removeItem(key);
  } catch {
    return;
  }
}

async function readContents(paths: string[]): Promise<Record<string, string>> {
  const pairs = await Promise.all(paths.map(path => invoke<FileData>('read_file', { path }).then((f): [string, string] => [path, f.content]).catch(() => null)));
  return Object.fromEntries(pairs.filter((p): p is [string, string] => p !== null));
}

async function runScenario(scenario: Scenario): Promise<Simulation> {
  const inv = await invoke<Inventory>('inventory');
  return simulate(inv, await readContents(pathsToRead(inv, scenario.root)), scenario);
}

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function playStages(play: Play | null, setStage: (stage: number) => void): () => void {
  if (!play) return () => undefined;
  if (play.skip || reducedMotion()) {
    setStage(DONE);
    return () => undefined;
  }
  setStage(0);
  const timers = STAGE_AT_MS.map((ms, i) => window.setTimeout(() => setStage(i + 1), ms));
  return () => timers.forEach(t => window.clearTimeout(t));
}

const words = (n: number | null): string => (n === null ? '?' : n.toLocaleString());
const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : 'same');
const minus = (n: number): string => (n === 0 ? '0' : `−${n}`);
const savedLabel = (iso: string): string => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function mood(score: number): HippoMood {
  if (score < 50) return 'queasy';
  if (score < 80) return 'content';
  return 'happy';
}

const VERDICT: Record<HippoMood, string> = {
  idle: 'Feed me a session.',
  chomping: 'Om nom nom...',
  queasy: 'Urp. Too many passengers I did not need.',
  content: 'Full, but I will live.',
  happy: 'Mm. A tidy meal.',
};

function scoreLevel(score: number): string {
  if (score < 50) return 'over';
  if (score < 80) return 'warn';
  return 'ok';
}

function totalAt(sim: Simulation, stage: number) {
  if (stage <= 1) return sim.totals.start;
  if (stage === 2) return sim.totals.prompt;
  if (stage === 3) return sim.totals.touch;
  return sim.totals.skill;
}

function RiderChip({ r, home, index, owner, onPick }: { r: Rider; home: string; index: number; owner: Owner; onPick: (s: Selection) => void }) {
  const flags = [r.offTopic && 'wrong bus', r.twins.length > 0 && 'twin', r.clashes.length > 0 && `${r.clashes.length} GPS ${r.clashes.length === 1 ? 'fight' : 'fights'}`].filter((f): f is string => Boolean(f));
  const classes = ['sim-chip', `sim-chip-${r.role}`, r.aboard ? '' : 'sim-chip-out', r.offTopic ? 'sim-chip-tourist' : ''].filter(Boolean).join(' ');
  return (
    <button type="button" className={classes} style={{ '--i': index } as CSSProperties} onClick={() => onPick({ kind: 'rider', path: r.path })} title={displayPath(home, r.path)}>
      <Icon name={ROLE_ICON[r.role]} />
      <span className="sim-chip-name">{r.name}</span>
      <span className={owner.mine ? 'sim-owner sim-owner-mine' : 'sim-owner'} title={owner.note}>{owner.label}</span>
      <span className="sim-chip-meta">{words(r.words)} words · {formatTokens(r.tokens)}</span>
      {flags.map(f => <span key={f} className="sim-flag">{f}</span>)}
    </button>
  );
}

function StageRail({ stage }: { stage: number }) {
  return (
    <ol className="sim-rail" aria-label="Simulation stages">
      {STEPS.map((s, i) => {
        const n = i + 1;
        const state = stage > n || stage === DONE ? 'done' : stage === n ? 'now' : 'next';
        return (
          <li key={s.title} className={`sim-rail-step sim-rail-${state}`}>
            <span className="sim-rail-num">{n}</span>
            <strong>{s.title}</strong>
          </li>
        );
      })}
    </ol>
  );
}

function Fliers({ sim, stage }: { sim: Simulation; stage: number }) {
  const at: Stage | null = stage === 1 ? 'start' : stage === 3 ? 'touch' : stage === 4 ? 'skill' : null;
  const riders = at ? sim.riders.filter(r => r.stage === at && r.aboard) : [];
  const names = [...riders.map(r => ({ name: r.name, tourist: Boolean(r.offTopic) })), ...(at === 'start' && sim.menu.items.length ? [{ name: `menu of ${sim.menu.items.length}`, tourist: false }] : [])];
  if (stage === 2) names.push({ name: 'your prompt', tourist: false });
  return (
    <div className="sim-lane" key={stage} aria-hidden="true">
      {names.map((n, i) => (
        <span key={`${n.name}-${i}`} className={n.tourist ? 'sim-flier sim-flier-tourist' : 'sim-flier'} style={{ '--i': i, '--j': (i * 37) % 60 } as CSSProperties}>{n.name}</span>
      ))}
    </div>
  );
}

function ScoreDial({ value }: { value: number | null }) {
  const ring = 2 * Math.PI * 42;
  return (
    <div className={`sim-dial sim-dial-${value === null ? 'wait' : scoreLevel(value)}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="sim-dial-track" cx="50" cy="50" r="42" />
        <circle className="sim-dial-fill" cx="50" cy="50" r="42" style={{ strokeDasharray: `${((value ?? 0) / 100) * ring} ${ring}` }} />
      </svg>
      <div className="sim-dial-text">
        <strong>{value ?? '?'}</strong>
        <span>context hygiene</span>
      </div>
    </div>
  );
}

function Hero({ sim, stage }: { sim: Simulation; stage: number }) {
  const total = totalAt(sim, stage);
  const final = sim.totals.skill.tokens || 1;
  const segments: { id: string; label: string; tokens: number; from: number }[] = [
    { id: 'start', label: 'Session start', tokens: sim.totals.start.tokens, from: 1 },
    { id: 'prompt', label: 'Prompt', tokens: sim.promptTokens, from: 2 },
    { id: 'touch', label: 'Files touched', tokens: sim.totals.touch.tokens - sim.totals.prompt.tokens, from: 3 },
    { id: 'skill', label: 'Skill', tokens: sim.totals.skill.tokens - sim.totals.touch.tokens, from: 4 },
  ];
  const hippoMood: HippoMood = stage >= DONE ? mood(sim.score.value) : 'chomping';
  return (
    <section className="sim-hero">
      <div className="sim-stage-art">
        <Fliers sim={sim} stage={stage} />
        {stage >= DONE && (
          <div className="sim-clipboard">
            <h3>Health report</h3>
            <ul>{sim.score.parts.map(p => <li key={p.id}><span>{p.nickname}</span><b className={p.penalty > 0 ? 'sim-clip-hit' : 'sim-clip-ok'}>{minus(p.penalty)}</b></li>)}</ul>
          </div>
        )}
        <div className="sim-hippo-wrap">
          <HungryHippo mood={hippoMood} />
          <p className="sim-bubble">{VERDICT[hippoMood]}</p>
        </div>
      </div>
      <div className="sim-scoreboard">
        <ScoreDial value={stage >= DONE ? sim.score.value : null} />
        <div className="sim-belly">
          <div className="sim-belly-head">
            <span>In the belly</span>
            <strong>{formatTokens(total.tokens)} tokens</strong>
          </div>
          <p className="muted small">{total.words.toLocaleString()} words, {percentOf(total.tokens, sim.contextWindow)} of a {(sim.contextWindow / 1000).toFixed(0)}K context window</p>
          <div className="sim-belly-bar">
            {segments.map(s => <span key={s.id} className={`sim-seg sim-seg-${s.id}`} style={{ width: stage >= s.from ? `${(s.tokens / final) * 100}%` : '0%' }} title={`${s.label}: ${formatTokens(s.tokens)}`} />)}
          </div>
          <ul className="sim-belly-legend">
            {segments.map(s => <li key={s.id} className={stage >= s.from ? '' : 'sim-dim'}><span className={`sim-swatch sim-seg-${s.id}`} />{s.label} <b>{formatTokens(s.tokens)}</b></li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}

function SectionHead({ n, title, sub }: { n: number; title: string; sub: string }) {
  return (
    <header className="sim-section-head">
      <span className="sim-section-num">{n}</span>
      <div>
        <h2>{title}</h2>
        <p className="muted small">{sub}</p>
      </div>
    </header>
  );
}

function Boarding({ sim, ownerFor, onPick }: { sim: Simulation; ownerFor: OwnerFor; onPick: (s: Selection) => void }) {
  const start = sim.riders.filter(r => r.stage === 'start');
  const tourists = start.filter(r => r.offTopic);
  const owners = start.map(ownerFor);
  const mine = owners.filter(o => o.mine).length;
  const project = owners.filter(o => !o.mine && o.label === 'project').length;
  return (
    <section className="sim-section">
      <SectionHead n={1} title="All aboard" sub="Session start. Nothing typed yet." />
      <p className="sim-lead">
        <b>{start.length}</b> passengers board before you say a word, plus a menu of <b>{sim.menu.items.length}</b> skills: <b>{sim.totals.start.words.toLocaleString()}</b> words, <b>{formatTokens(sim.totals.start.tokens)}</b> tokens.
        {' '}<b>{mine}</b> {mine === 1 ? 'is yours' : 'are yours'}, <b>{start.length - mine - project}</b> came from someone else and <b>{project}</b> {project === 1 ? 'comes' : 'come'} with the project.
        {tourists.length > 0 && <> <span className="text-over">{tourists.length} of them {tourists.length === 1 ? 'is a tourist' : 'are tourists'}</span> with no business in this session.</>}
      </p>
      <div className="sim-chips">
        {start.map((r, i) => <RiderChip key={r.path} r={r} home={sim.home} index={i} owner={ownerFor(r)} onPick={onPick} />)}
        {sim.menu.items.length > 0 && (
          <button type="button" className="sim-chip sim-chip-menu" style={{ '--i': start.length } as CSSProperties} onClick={() => onPick({ kind: 'menu' })}>
            <Icon name="scroll" />
            <span className="sim-chip-name">Skill menu, {sim.menu.items.length} dishes</span>
            <span className="sim-chip-meta">{sim.menu.words.toLocaleString()} words · {formatTokens(sim.menu.tokens)}</span>
          </button>
        )}
      </div>
    </section>
  );
}

function Order({ sim }: { sim: Simulation }) {
  const smallest = Math.min(...sim.riders.filter(r => r.aboard).map(r => r.tokens));
  return (
    <section className="sim-section">
      <SectionHead n={2} title="The order" sub="Your prompt arrives." />
      <div className="sim-order">
        <span className="sim-order-you">You</span>
        <p className="sim-speech">{sim.scenario.prompt}</p>
        <span className="sim-order-cost">+{formatTokens(sim.promptTokens)} tokens. {sim.promptTokens < smallest ? 'The smallest passenger on board.' : 'Bigger than some of the files riding along.'}</span>
      </div>
    </section>
  );
}

function Bouncer({ sim, ownerFor, onPick }: { sim: Simulation; ownerFor: OwnerFor; onPick: (s: Selection) => void }) {
  const scoped = sim.riders.filter(r => r.stage === 'touch');
  const inside = scoped.filter(r => r.aboard);
  const outside = scoped.filter(r => !r.aboard);
  const added = sim.totals.touch.tokens - sim.totals.prompt.tokens;
  return (
    <section className="sim-section">
      <SectionHead n={3} title="The bouncer" sub={`Claude touches ${sim.scenario.touched.length} ${sim.scenario.touched.length === 1 ? 'file' : 'files'}.`} />
      <div className="sim-ids">
        {sim.scenario.touched.map(t => <code key={t} className="sim-id">{t}</code>)}
        {sim.scenario.touched.length === 0 && <span className="muted small">No files touched, so nobody gets past the rope.</span>}
      </div>
      <p className="sim-lead"><b>{inside.length}</b> of {scoped.length} rules with paths: match a touched file and walk in (+{formatTokens(added)} tokens). <b>{outside.length}</b> wait behind the velvet rope and cost nothing.</p>
      <div className="sim-club">
        <div className="sim-club-side">
          <h3>Waved in</h3>
          {inside.length === 0 && <p className="muted small">Nobody matched.</p>}
          {inside.map((r, i) => (
            <div key={r.path} className="sim-club-row">
              <RiderChip r={r} home={sim.home} index={i} owner={ownerFor(r)} onPick={onPick} />
              {r.match && <span className="sim-why-in"><code>{r.match.pattern}</code> matches <code>{r.match.file}</code></span>}
            </div>
          ))}
        </div>
        <div className="sim-rope" aria-hidden="true" />
        <div className="sim-club-side">
          <h3>Behind the rope</h3>
          {outside.length === 0 && <p className="muted small">Nobody waiting.</p>}
          {outside.map((r, i) => (
            <div key={r.path} className="sim-club-row">
              <RiderChip r={r} home={sim.home} index={i} owner={ownerFor(r)} onPick={onPick} />
              <span className="sim-why-out">{r.patterns.length ? r.patterns.map(p => <code key={p}>{p}</code>) : 'no paths: list'}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Kitchen({ sim, ownerFor, onPick }: { sim: Simulation; ownerFor: OwnerFor; onPick: (s: Selection) => void }) {
  const served = sim.riders.find(r => r.stage === 'skill') ?? null;
  return (
    <section className="sim-section">
      <SectionHead n={4} title="The kitchen" sub={served ? `/${served.name} is invoked.` : 'No skill ordered in this scenario.'} />
      <div className="sim-kitchen">
        <div className="sim-menu-board">
          <h3>Today's menu</h3>
          <p className="small">{sim.menu.items.length} descriptions ride along every session. Only the order gets cooked.</p>
          <ul>
            {sim.menu.items.map(m => <li key={m.path} className={served && m.name === served.name ? 'sim-menu-ordered' : ''}>{m.name}</li>)}
          </ul>
        </div>
        <div className="sim-plate">
          {served ? (
            <>
              <p className="sim-lead">Order up: the whole recipe lands on the plate and stays for the rest of the session.</p>
              <RiderChip r={served} home={sim.home} index={0} owner={ownerFor(served)} onPick={onPick} />
              <p className="muted small">+{formatTokens(served.tokens)} tokens on top of its one-line menu entry.</p>
            </>
          ) : <p className="muted">Pick a skill above to see one get cooked.</p>}
        </div>
      </div>
    </section>
  );
}

function PartRow({ part }: { part: ScorePart }) {
  return (
    <li className={`sim-part ${part.penalty > 0 ? 'sim-part-hit' : 'sim-part-clean'}`}>
      <div className="sim-part-head">
        <strong>{part.nickname}</strong>
        <span className="muted">{part.label}</span>
        <span className={`badge sim-basis sim-basis-${part.basis}`}>{BASIS_LABEL[part.basis]}</span>
        <span className="sim-part-points">{minus(part.penalty)}</span>
      </div>
      <span className="gauge-track"><span className="gauge-fill" style={{ width: `${(part.penalty / part.max) * 100}%` }} /></span>
      <p className="small">{part.detail}</p>
      <p className="gauge-source">How: {part.rule}.{part.source && ` Source: ${part.source}`}</p>
    </li>
  );
}

function FileLink({ path, sim, onPick }: { path: string; sim: Simulation; onPick: (s: Selection) => void }) {
  const known = sim.riders.some(r => r.path === path);
  const label = displayPath(sim.home, path);
  return known ? <button type="button" className="sim-file-link" onClick={() => onPick({ kind: 'rider', path })}>{label}</button> : <Link className="sim-file-link" to={editorLink(path)}>{label}</Link>;
}

function Voices({ clash, sim, onPick }: { clash: Clash; sim: Simulation; onPick: (s: Selection) => void }) {
  return (
    <article className="sim-clash">
      <h3>{clash.topic}</h3>
      <p className="muted small">{momentText(clash.when)}</p>
      <div className="sim-voices">
        {clash.sides.map((side, i) => (
          <div key={side.says} className={`sim-voice sim-voice-${i}`}>
            <p className="sim-gps">"{side.gps}"</p>
            <p className="small"><b>{side.says}</b></p>
            <ul>
              {side.files.slice(0, MAX_VOICE_FILES).map(f => (
                <li key={f.path}>
                  <FileLink path={f.path} sim={sim} onPick={onPick} />
                  <q>{f.quotes[0].text}</q>
                  <span className="muted small"> line {f.quotes[0].line}</span>
                </li>
              ))}
            </ul>
            {side.files.length > MAX_VOICE_FILES && <p className="muted small">and {side.files.length - MAX_VOICE_FILES} more files saying the same</p>}
          </div>
        ))}
      </div>
    </article>
  );
}

function Problems({ sim, onPick }: { sim: Simulation; onPick: (s: Selection) => void }) {
  const tourists = sim.riders.filter(r => r.offTopic);
  const over = sim.riders.filter(r => r.stage === 'start' && r.file?.budgets.some(b => b.level === 'over'));
  return (
    <div className="sim-problems">
      <h3 className="sim-problem-title">Dueling GPS voices <span className="muted small">{sim.clashes.length} found</span></h3>
      {sim.clashes.length === 0 && <p className="empty-note">One voice per topic. Nobody yelling.</p>}
      {sim.clashes.map(c => <Voices key={c.id} clash={c} sim={sim} onPick={onPick} />)}

      <h3 className="sim-problem-title">Tourists on the wrong bus <span className="muted small">{tourists.length} found</span></h3>
      {tourists.length === 0 && <p className="empty-note">Every always-on rule belongs here.</p>}
      <ul className="sim-plain">
        {tourists.map(r => <li key={r.path}><FileLink path={r.path} sim={sim} onPick={onPick} /> <span className="muted small">{words(r.words)} words. {r.offTopic}</span></li>)}
      </ul>

      <h3 className="sim-problem-title">Evil twins <span className="muted small">{sim.twins.length} found</span></h3>
      {sim.twins.length === 0 && <p className="empty-note">Every rule has a name of its own.</p>}
      <div className="sim-twins">
        {sim.twins.map(t => (
          <div key={t.name} className={`sim-twin ${t.aboard >= 2 ? 'sim-twin-both' : ''}`}>
            <strong>{t.name}</strong>
            <span className="small">{t.aboard >= 2 ? 'Both copies aboard. Claude gets two versions and has to guess.' : t.aboard === 1 ? 'Only one copy aboard this time.' : 'Neither copy aboard this time.'}{t.sameText ? ' Same text.' : ' Different text.'}</span>
            <ul className="sim-plain">{t.paths.map(p => <li key={p}><FileLink path={p} sim={sim} onPick={onPick} /></li>)}</ul>
          </div>
        ))}
      </div>

      <h3 className="sim-problem-title">Overstuffed suitcases <span className="muted small">{over.length} found</span></h3>
      {over.length === 0 ? <p className="empty-note">Every always-on file is within its documented limit.</p> : (
        <ul className="sim-plain">{over.map(r => <li key={r.path}><FileLink path={r.path} sim={sim} onPick={onPick} /> <span className="muted small">{r.lines} lines</span></li>)}</ul>
      )}
    </div>
  );
}

function Compare({ sim, baseline, previous, onUseScenario }: { sim: Simulation; baseline: RunSummary | null; previous: RunSummary | null; onUseScenario: (s: Scenario) => void }) {
  const [which, setWhich] = useState<'baseline' | 'previous'>(baseline ? 'baseline' : 'previous');
  const ref = which === 'baseline' ? baseline ?? previous : previous ?? baseline;
  if (!ref) return <p className="muted small">Save this run as a baseline, fix a file, then run again to see what moved.</p>;
  const now = summarize(sim, new Date().toISOString());
  const rows = compareRuns(ref, now);
  const impact = (r: (typeof rows)[number]) => (r.id === 'score' ? r.after - r.before : r.before - r.after);
  return (
    <div className="sim-compare">
      <div className="sim-compare-head">
        <h3>What moved</h3>
        {baseline && previous && (
          <div className="chain-seg">
            <button type="button" className={`chain-seg-btn ${which === 'baseline' ? 'active' : ''}`} onClick={() => setWhich('baseline')}>Baseline</button>
            <button type="button" className={`chain-seg-btn ${which === 'previous' ? 'active' : ''}`} onClick={() => setWhich('previous')}>Previous run</button>
          </div>
        )}
      </div>
      {!sameScenario(ref.scenario, sim.scenario) && (
        <div className="banner banner-warn">
          This run used a different scenario than the one it's compared with, so the numbers don't line up.
          <div className="banner-actions"><button type="button" className="btn btn-ghost btn-small" onClick={() => onUseScenario(ref.scenario)}>Use that scenario</button></div>
        </div>
      )}
      <table className="data-table sim-compare-table">
        <thead>
          <tr><th /><th>{ref === baseline ? 'Baseline' : 'Previous'} <span className="muted small">{savedLabel(ref.savedAt)}</span></th><th>This run</th><th>Change</th></tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id} className={r.id === 'score' ? 'sim-compare-score' : ''}>
              <td>{r.label}</td>
              <td>{r.id === 'score' ? r.before : minus(r.before)}</td>
              <td>{r.id === 'score' ? r.after : minus(r.after)}</td>
              <td className={r.better === null ? 'muted' : r.better ? 'sim-better' : 'text-over'}>{r.better === null ? 'same' : signed(impact(r))}</td>
            </tr>
          ))}
          <tr>
            <td>Loads before you type</td>
            <td>{formatTokens(ref.startTokens)}</td>
            <td>{formatTokens(now.startTokens)}</td>
            <td className={now.startTokens < ref.startTokens ? 'sim-better' : now.startTokens > ref.startTokens ? 'text-over' : 'muted'}>{now.startTokens === ref.startTokens ? 'same' : `${now.startTokens < ref.startTokens ? '−' : '+'}${formatTokens(Math.abs(now.startTokens - ref.startTokens)).replace('≈', '')}`}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Inspection({ sim, baseline, previous, onPick, onUseScenario }: { sim: Simulation; baseline: RunSummary | null; previous: RunSummary | null; onPick: (s: Selection) => void; onUseScenario: (s: Scenario) => void }) {
  return (
    <section className="sim-section">
      <SectionHead n={5} title="Health inspection" sub={`Context hygiene: ${sim.score.value} out of 100.`} />
      <ul className="sim-parts">{sim.score.parts.map(p => <PartRow key={p.id} part={p} />)}</ul>
      <Compare sim={sim} baseline={baseline} previous={previous} onUseScenario={onUseScenario} />
      <Problems sim={sim} onPick={onPick} />
      <div className="sim-fine-print">
        <p><b>How the numbers work.</b> Hippo replays Claude Code's documented loading rules against your real files. Words are counted by splitting on spaces and line breaks. Tokens are an estimate: characters ÷ 3.7, the same estimate as the rest of Hippo. Rule frontmatter is left out of word counts because Claude Code removes it before loading.</p>
        <p><b>The checks.</b> Contradictions come from a few pattern checks (branch naming, merge policy, test runner), not from reading for meaning, so read the quotes before trusting a match. A rule counts as a tourist when it loads every session but the rules with paths: in its own folder only load for files nobody touched. Only the 200-line target comes from Claude's docs; the points per problem are Hippo's own.</p>
        <p><b>Not simulated.</b> The system prompt, MCP tool definitions, CLAUDE.md or AGENTS.md files in subfolders, and the conversation itself. The skill menu is Hippo's estimate before Claude Code trims the listing to its own budget.</p>
      </div>
    </section>
  );
}

function Inspector({ selection, sim, ownerFor, onClose }: { selection: Selection; sim: Simulation; ownerFor: OwnerFor; onClose: () => void }) {
  const r = selection.kind === 'rider' ? sim.riders.find(x => x.path === selection.path) ?? null : null;
  const topics = r ? sim.clashes.filter(c => r.clashes.includes(c.id)).map(c => c.topic) : [];
  return (
    <aside className="sim-inspector" role="dialog" aria-label={r ? `About ${r.name}` : 'About the skill menu'}>
      <header>
        <strong>{r ? r.name : 'The skill menu'}</strong>
        <button type="button" className="btn btn-ghost btn-small" onClick={onClose}>Close</button>
      </header>
      {r ? (
        <>
          <p className="sim-inspector-blurb">{blurb(r)}</p>
          <dl>
            <dt>Kind</dt><dd>{ROLE_LABEL[r.role]}</dd>
            <dt>Whose</dt><dd>{ownerFor(r).mine ? 'Yours' : ownerFor(r).label}, {ownerFor(r).note}</dd>
            <dt>Loads</dt><dd>{WHEN[r.stage]}{r.aboard ? '' : ', but not in this scenario'}</dd>
            <dt>Why</dt><dd>{r.why}</dd>
            <dt>Size</dt><dd>{words(r.words)} words, {formatTokens(r.tokens)} tokens</dd>
            {r.patterns.length > 0 && <><dt>paths:</dt><dd>{r.patterns.map(p => <code key={p}>{p}</code>)}</dd></>}
            {r.offTopic && <><dt>Tourist</dt><dd>{r.offTopic}</dd></>}
            {r.twins.length > 0 && <><dt>Twin</dt><dd>{r.twins.map(p => <span key={p} className="mono small">{displayPath(sim.home, p)}</span>)}</dd></>}
            {topics.length > 0 && <><dt>GPS fights</dt><dd>{topics.join(', ')}</dd></>}
            <dt>File</dt><dd className="mono small">{displayPath(sim.home, r.path)}</dd>
          </dl>
          <Link className="btn btn-ghost btn-small" to={editorLink(r.path)}>Open in editor</Link>
        </>
      ) : (
        <>
          <p className="sim-inspector-blurb">On the menu, not on the plate. Each skill's name and description ride along every session so Claude knows what it can order. The recipe stays in the kitchen until a skill is invoked.</p>
          <p className="small">{sim.menu.items.length} skills, {sim.menu.words.toLocaleString()} words, {formatTokens(sim.menu.tokens)} tokens by Hippo's estimate. Claude's docs say the listing gets a budget of 1% of the context window and drops the descriptions of the skills you use least when it overflows, so the real cost can be lower.</p>
          <ul className="sim-menu-list">
            {sim.menu.items.map(m => <li key={m.path}><b>{m.name}</b> <span className="muted small">{formatTokens(m.tokens)}</span><span className="small">{m.description}</span></li>)}
          </ul>
        </>
      )}
    </aside>
  );
}

function Intro() {
  return (
    <section className="sim-intro">
      <div className="sim-intro-art">
        <HungryHippo mood="idle" />
        <p className="sim-bubble">{VERDICT.idle}</p>
      </div>
      <ol className="sim-intro-steps">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <span className="sim-section-num">{i + 1}</span>
            <div><strong>{s.title}</strong> <span className="muted small">{s.sub}</span><p className="small">{s.text}</p></div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function SimulatorPage() {
  const { data, loading, error } = useInventory();
  const [overrides] = useMapOverrides();
  const [saved] = useState<Scenario | null>(() => (readSummary(LAST_KEY) ?? readSummary(BASELINE_KEY))?.scenario ?? null);
  const [draft, setDraft] = useState<Scenario | null>(null);
  const [touchedText, setTouchedText] = useState<string | null>(null);
  const [play, setPlay] = useState<Play | null>(null);
  const [stage, setStage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [baseline, setBaseline] = useState<RunSummary | null>(() => readSummary(BASELINE_KEY));
  const [previous, setPrevious] = useState<RunSummary | null>(null);
  const [editing, setEditing] = useState(true);
  const scenario = useMemo(() => (data ? draft ?? defaultScenario(data, saved) : null), [data, draft, saved]);
  useEffect(() => playStages(play, setStage), [play]);

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;
  if (!data || !scenario) return null;

  const projects = data.projects.filter(p => p.exists).sort((a, b) => a.name.localeCompare(b.name));
  const skillNames = (root: string) => [...new Set(skillsFor(data, root).map(f => f.name))];
  const skills = skillNames(scenario.root);
  const text = touchedText ?? scenario.touched.join('\n');
  const sim = play?.sim ?? null;
  const ownerFor: OwnerFor = r => ownerOf(r.path, r.file, overrides, data.home, data.gitUser);

  const chooseProject = (root: string) => {
    const options = skillNames(root);
    setDraft({ ...scenario, root, skill: options.includes(scenario.skill) ? scenario.skill : pickSkill(options) });
  };
  const applyScenario = (s: Scenario) => {
    setDraft(s);
    setTouchedText(null);
    setEditing(true);
  };
  const run = () => {
    const next = { ...scenario, touched: normalizeTouched(text.split('\n'), scenario.root, data.home) };
    setBusy(true);
    setRunError(null);
    setSelection(null);
    setDraft(next);
    setTouchedText(null);
    setEditing(false);
    runScenario(next)
      .then(result => {
        setPrevious(readSummary(LAST_KEY));
        writeSummary(LAST_KEY, summarize(result, new Date().toISOString()));
        setPlay({ sim: result, id: Date.now(), skip: false });
      })
      .catch(e => setRunError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  const saveBaseline = () => {
    if (!sim) return;
    const summary = summarize(sim, new Date().toISOString());
    writeSummary(BASELINE_KEY, summary);
    setBaseline(summary);
  };
  const forgetBaseline = () => {
    writeSummary(BASELINE_KEY, null);
    setBaseline(null);
  };

  return (
    <>
      <div className="section-head">
        <div>
          <h1>Session Simulator</h1>
          <p className="page-subtitle">One pretend Claude Code session, start to finish: what climbs into context before you type, when you ask, when files get touched and when a skill runs. The numbers come from your real files. The hippo is for emphasis.</p>
        </div>
      </div>

      {!editing && (
        <div className="sim-scenario-bar">
          <span><b>{displayPath(data.home, scenario.root)}</b>, {scenario.skill ? `/${scenario.skill}` : 'no skill'}, {scenario.touched.length} {scenario.touched.length === 1 ? 'file' : 'files'} touched</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditing(true)}>Change scenario</button>
        </div>
      )}
      {editing && <div className="sim-form">
        <label className="sim-label">
          Start Claude in
          <select className="chain-field" value={scenario.root} onChange={e => chooseProject(e.target.value)}>
            {!projects.some(p => p.root === data.home) && <option value={data.home}>~ (home folder)</option>}
            {projects.map(p => <option key={p.root} value={p.root}>{p.name}</option>)}
          </select>
        </label>
        <label className="sim-label">
          Skill to invoke
          <select className="chain-field" value={scenario.skill} onChange={e => setDraft({ ...scenario, skill: e.target.value })}>
            <option value="">No skill</option>
            {skills.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="sim-label sim-wide">
          Your prompt
          <input className="chain-field" value={scenario.prompt} onChange={e => setDraft({ ...scenario, prompt: e.target.value })} />
        </label>
        <label className="sim-label sim-wide">
          Files Claude touches, one per line, relative to that folder
          <textarea className="chain-field sim-touched" rows={3} value={text} onChange={e => setTouchedText(e.target.value)} />
        </label>
      </div>}

      <div className="sim-actions">
        <button type="button" className="btn btn-primary" onClick={run} disabled={busy}>{busy ? 'Scanning...' : 'Run simulation'}</button>
        {play && <button type="button" className="btn btn-ghost" onClick={() => setPlay({ sim: play.sim, id: Date.now(), skip: false })} disabled={busy}>Replay</button>}
        {play && stage < DONE && <button type="button" className="btn btn-ghost" onClick={() => setPlay({ ...play, skip: true })}>Skip to the end</button>}
        {sim && <button type="button" className="btn btn-ghost" onClick={saveBaseline}>Save as baseline</button>}
        {baseline && <span className="muted small">Baseline: {baseline.score}/100 from {savedLabel(baseline.savedAt)} <button type="button" className="sim-text-btn" onClick={forgetBaseline}>forget</button></span>}
      </div>
      {runError && <div className="error-msg">{runError}</div>}

      {!sim && <Intro />}
      {sim && play && (
        <div key={play.id} className="sim-run">
          <StageRail stage={stage} />
          <Hero sim={sim} stage={stage} />
          {stage >= 1 && <Boarding sim={sim} ownerFor={ownerFor} onPick={setSelection} />}
          {stage >= 2 && <Order sim={sim} />}
          {stage >= 3 && <Bouncer sim={sim} ownerFor={ownerFor} onPick={setSelection} />}
          {stage >= 4 && <Kitchen sim={sim} ownerFor={ownerFor} onPick={setSelection} />}
          {stage >= DONE && <Inspection sim={sim} baseline={baseline} previous={previous} onPick={setSelection} onUseScenario={applyScenario} />}
        </div>
      )}
      {sim && selection && <Inspector selection={selection} sim={sim} ownerFor={ownerFor} onClose={() => setSelection(null)} />}
    </>
  );
}
