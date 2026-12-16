import type { Budget, ConfigFile, Inventory, LoadItem } from './types';
import { countLines } from './format';
import { splitFrontmatter } from './contents';
import { sessionFor } from './layers';
import { expandBraces, firstMatch, rulePaths, type GlobMatch } from './globs';
import { findContradictions, type CheckId, type CheckedText, type Contradiction } from './contradictions';

export type Stage = 'start' | 'prompt' | 'touch' | 'skill';

export const STAGES: Stage[] = ['start', 'prompt', 'touch', 'skill'];

export interface Scenario {
  root: string;
  prompt: string;
  touched: string[];
  skill: string;
}

export const DEFAULT_PROMPT = 'Review this PR: it changes the SalesChart component, its styles and its test.';
export const DEFAULT_TOUCHED = [
  'src/components/SalesChart/SalesChart.tsx',
  'src/components/SalesChart/SalesChart.scss',
  'src/components/SalesChart/__tests__/SalesChart.test.tsx',
];

export type Role = 'instructions' | 'alwaysRule' | 'import' | 'memory' | 'scopedRule' | 'skillBody';

export interface Rider {
  path: string;
  name: string;
  role: Role;
  stage: Stage;
  aboard: boolean;
  words: number | null;
  lines: number;
  tokens: number;
  why: string;
  patterns: string[];
  match: GlobMatch | null;
  offTopic: string | null;
  twins: string[];
  clashes: CheckId[];
  file: ConfigFile | null;
}

export interface MenuItem {
  path: string;
  name: string;
  description: string;
  words: number;
  tokens: number;
}

export interface Menu {
  items: MenuItem[];
  words: number;
  tokens: number;
}

export interface Tally {
  words: number;
  tokens: number;
}

export interface ClashMoment {
  order: 0 | 1 | 2 | 3;
  skill: string | null;
}

export interface Clash extends Contradiction {
  when: ClashMoment;
}

export interface TwinGroup {
  name: string;
  paths: string[];
  aboard: number;
  sameText: boolean;
}

export type ScorePartId = 'offTopic' | 'contradictions' | 'twins' | 'oversized' | 'pileUp';
export type Basis = 'docs' | 'heuristic' | 'pattern';

export interface ScorePart {
  id: ScorePartId;
  label: string;
  nickname: string;
  penalty: number;
  max: number;
  basis: Basis;
  rule: string;
  detail: string;
  source: string | null;
}

export interface Score {
  value: number;
  parts: ScorePart[];
}

export interface Simulation {
  scenario: Scenario;
  home: string;
  contextWindow: number;
  riders: Rider[];
  menu: Menu;
  promptTokens: number;
  totals: Record<Stage, Tally>;
  clashes: Clash[];
  twins: TwinGroup[];
  score: Score;
}

export interface RunPart {
  id: ScorePartId;
  label: string;
  penalty: number;
  detail: string;
}

export interface RunSummary {
  savedAt: string;
  scenario: Scenario;
  score: number;
  parts: RunPart[];
  startTokens: number;
  startWords: number;
  totalTokens: number;
}

export interface RunDelta {
  id: ScorePartId | 'score';
  label: string;
  before: number;
  after: number;
  better: boolean | null;
}

export const BASIS_LABEL: Record<Basis, string> = {
  docs: 'From Claude docs',
  heuristic: "Hippo's own heuristic",
  pattern: 'Pattern-based check',
};

const MEMORY_DOCS = 'https://code.claude.com/docs/en/memory';
const CHARS_PER_TOKEN = 3.7;
const SKILL_LISTING = 'skill listing:';
const IMPORTED = 'imported:';
const MEMORY_INDEX_LINES = 200;
const MEMORY_INDEX_CHARS = 25_000;
const SKILL_PREFERENCE = ['reviewing-prs', 'code-review', 'review'];
const WORDS_PER_OFF_TOPIC_POINT = 25;
const OFF_TOPIC_MAX = 25;
const CLASH_POINTS = 10;
const CLASH_MAX = 30;
const TWINS_ABOARD_POINTS = 6;
const TWINS_POINTS = 2;
const TWINS_MAX = 15;
const OVERSIZED_POINTS = 5;
const OVERSIZED_MAX = 15;
const PILE_UP_POINTS = 4;
const PILE_UP_MAX = 20;
const PART_IDS: ScorePartId[] = ['offTopic', 'contradictions', 'twins', 'oversized', 'pileUp'];

export const countWords = (text: string): number => text.split(/\s+/).filter(Boolean).length;
export const estimateTokens = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN);

const baseName = (path: string): string => path.split('/').pop() ?? path;
const folderOf = (path: string): string => path.slice(0, path.lastIndexOf('/'));
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function sessionFiles(inv: Inventory, root: string): ConfigFile[] {
  const project = inv.projects.find(p => p.root === root && p.exists);
  const byPath = new Map([...inv.claudeGlobal, ...(project?.files ?? [])].map(f => [f.path, f]));
  return [...byPath.values()];
}

export function skillsFor(inv: Inventory, root: string): ConfigFile[] {
  return sessionFiles(inv, root).filter(f => f.kind === 'skill').sort((a, b) => a.name.localeCompare(b.name));
}

export function pathsToRead(inv: Inventory, root: string): string[] {
  const loaded = sessionFor(inv, root).items.map(i => i.path);
  const rulesAndSkills = sessionFiles(inv, root).filter(f => f.kind === 'rule' || f.kind === 'skill').map(f => f.path);
  return [...new Set([...loaded, ...rulesAndSkills])];
}

export function pickSkill(names: string[]): string {
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  return SKILL_PREFERENCE.find(n => sorted.includes(n))
    ?? sorted.find(n => n.includes('review'))
    ?? sorted.find(n => n.includes('pr'))
    ?? sorted[0]
    ?? '';
}

export function defaultScenario(inv: Inventory, saved: Scenario | null): Scenario {
  const projects = inv.projects.filter(p => p.exists);
  if (saved && (saved.root === inv.home || projects.some(p => p.root === saved.root))) return saved;
  const busiest = [...projects].sort((a, b) => b.claudeSession.tokens - a.claudeSession.tokens)[0];
  const root = busiest?.root ?? inv.home;
  return { root, prompt: DEFAULT_PROMPT, touched: DEFAULT_TOUCHED, skill: pickSkill(skillsFor(inv, root).map(f => f.name)) };
}

export function normalizeTouched(lines: string[], root: string, home: string): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    let p = raw.trim();
    if (p.startsWith('~/')) p = `${home}${p.slice(1)}`;
    if (p.startsWith(`${root}/`)) p = p.slice(root.length + 1);
    p = p.replace(/^\.\//, '');
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

export function sameScenario(a: Scenario, b: Scenario): boolean {
  return a.root === b.root && a.prompt === b.prompt && a.skill === b.skill && a.touched.join('\n') === b.touched.join('\n');
}

function loadedText(role: Role, text: string): string {
  if (role === 'alwaysRule' || role === 'scopedRule' || role === 'skillBody') return splitFrontmatter(text).body;
  if (role === 'memory') return text.split('\n').slice(0, MEMORY_INDEX_LINES).join('\n').slice(0, MEMORY_INDEX_CHARS);
  return text;
}

type RiderBase = Pick<Rider, 'path' | 'role' | 'stage' | 'aboard' | 'tokens' | 'why' | 'file'> & Partial<Pick<Rider, 'patterns' | 'match'>>;

function makeRider(base: RiderBase, contents: Record<string, string>): Rider {
  const text = contents[base.path];
  const loaded = text === undefined ? null : loadedText(base.role, text);
  return {
    name: base.file?.name ?? baseName(base.path),
    words: loaded === null ? null : countWords(loaded),
    lines: base.file?.lines ?? (loaded === null ? 0 : countLines(loaded)),
    patterns: [],
    match: null,
    offTopic: null,
    twins: [],
    clashes: [],
    ...base,
  };
}

function roleOf(item: LoadItem, file: ConfigFile | null): Role {
  if (item.label.startsWith(IMPORTED)) return 'import';
  if (file?.kind === 'rule') return 'alwaysRule';
  if (file?.kind === 'memoryIndex') return 'memory';
  return 'instructions';
}

function startOfSession(inv: Inventory, root: string, byPath: Map<string, ConfigFile>, contents: Record<string, string>): { riders: Rider[]; menu: Menu } {
  const riders: Rider[] = [];
  const items: MenuItem[] = [];
  for (const item of sessionFor(inv, root).items) {
    const file = byPath.get(item.path) ?? null;
    if (item.label.startsWith(SKILL_LISTING)) {
      const name = file?.name ?? baseName(folderOf(item.path));
      const description = file?.description ?? '';
      items.push({ path: item.path, name, description, words: countWords(`${name} ${description}`), tokens: item.tokens });
      continue;
    }
    const role = roleOf(item, file);
    const why = file?.loadingNote || (role === 'import' ? 'Pulled in by an @import in a file that loads every session.' : 'Loads every session started in this folder.');
    riders.push(makeRider({ path: item.path, role, stage: 'start', aboard: true, tokens: item.tokens, why, file }, contents));
  }
  const menu = { items, words: items.reduce((n, i) => n + i.words, 0), tokens: items.reduce((n, i) => n + i.tokens, 0) };
  return { riders, menu };
}

function scopedRider(f: ConfigFile, touched: string[], contents: Record<string, string>): Rider {
  const patterns = rulePaths(contents[f.path] ?? '') ?? [];
  const match = firstMatch(touched, patterns);
  const why = match
    ? `Loads when Claude reads, writes or edits a matching file: ${match.pattern} matches ${match.file}.`
    : patterns.length
      ? `None of its patterns (${patterns.join(', ')}) match a file touched in this scenario.`
      : 'Hippo could not read a paths: list for it, so it never matches here.';
  return makeRider({ path: f.path, role: 'scopedRule', stage: 'touch', aboard: match !== null, tokens: f.tokens, why, file: f, patterns, match }, contents);
}

function fileType(name: string): string | null {
  const dot = name.lastIndexOf('.');
  const type = dot >= 0 ? name.slice(dot + 1) : name;
  if (!type || /[*?[\]{}]/.test(type)) return null;
  return dot >= 0 ? `.${type}` : type;
}

function typesIn(names: string[]): string[] {
  const seen = new Map<string, string>();
  for (const type of names.map(fileType)) if (type && !seen.has(type.toLowerCase())) seen.set(type.toLowerCase(), type);
  return [...seen.values()];
}

const listed = (items: string[]): string => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

function offTopicReason(r: Rider, scoped: Rider[], touched: string[]): string | null {
  if (r.role !== 'alwaysRule' || touched.length === 0) return null;
  const siblings = scoped.filter(s => folderOf(s.path) === folderOf(r.path));
  if (siblings.length === 0 || siblings.some(s => s.aboard)) return null;
  const theirs = typesIn(siblings.flatMap(s => s.patterns.flatMap(expandBraces)).map(baseName));
  const ours = typesIn(touched.map(baseName));
  const overlap = ours.some(t => theirs.some(x => x.toLowerCase() === t.toLowerCase()));
  if (theirs.length === 0 || overlap) return null;
  return `The rules with paths: in its own folder (${baseName(folderOf(r.path))}) only load for ${listed(theirs)} files, and this session touched ${listed(ours)} files.`;
}

function twinGroups(rules: ConfigFile[], riders: Rider[], contents: Record<string, string>): TwinGroup[] {
  const aboard = new Set(riders.filter(r => r.aboard).map(r => r.path));
  const byName = new Map<string, ConfigFile[]>();
  for (const r of rules) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
  return [...byName.entries()]
    .filter(([, copies]) => copies.length > 1)
    .map(([name, copies]) => ({
      name,
      paths: copies.map(c => c.path),
      aboard: copies.filter(c => aboard.has(c.path)).length,
      sameText: new Set(copies.map(c => (contents[c.path] ?? '').trim())).size === 1,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function moments(riders: Rider[], otherSkills: ConfigFile[]): Map<string, ClashMoment> {
  const order = { start: 0, prompt: 0, touch: 1, skill: 2 } as const;
  const at = new Map<string, ClashMoment>();
  for (const r of riders.filter(x => x.aboard)) at.set(r.path, { order: order[r.stage], skill: r.role === 'skillBody' ? r.name : null });
  for (const f of otherSkills) if (!at.has(f.path)) at.set(f.path, { order: 3, skill: f.name });
  return at;
}

function clashMoment(c: Contradiction, at: Map<string, ClashMoment>): ClashMoment {
  let best: ClashMoment | null = null;
  for (const a of c.sides[0].files) {
    for (const b of c.sides[1].files) {
      const ma = at.get(a.path);
      const mb = at.get(b.path);
      if (!ma || !mb) continue;
      const later = ma.order >= mb.order ? ma : mb;
      if (!best || later.order < best.order) best = later;
    }
  }
  return best ?? { order: 3, skill: null };
}

export function momentText(when: ClashMoment): string {
  if (when.order === 0) return 'Both voices board at session start, so they argue from the first second.';
  if (when.order === 1) return 'They start arguing as soon as Claude opens a matching file.';
  if (when.order === 2) return `They clash the moment /${when.skill} is served.`;
  return `They clash whenever /${when.skill} runs.`;
}

const tally = (riders: Rider[]): Tally => ({
  words: riders.reduce((n, r) => n + (r.words ?? 0), 0),
  tokens: riders.reduce((n, r) => n + r.tokens, 0),
});
const plus = (a: Tally, b: Tally): Tally => ({ words: a.words + b.words, tokens: a.tokens + b.tokens });

function lengthTarget(riders: Rider[]): Budget | null {
  return riders.flatMap(r => r.file?.budgets ?? []).find(b => b.unit === 'lines' && b.label === 'Length') ?? null;
}

function scoreOf(riders: Rider[], clashes: Clash[], twins: TwinGroup[]): Score {
  const start = riders.filter(r => r.stage === 'start');
  const offTopic = start.filter(r => r.offTopic);
  const offWords = offTopic.reduce((n, r) => n + (r.words ?? 0), 0);
  const measured = start.filter(r => (r.file?.budgets.length ?? 0) > 0);
  const over = measured.filter(r => r.file?.budgets.some(b => b.level === 'over'));
  const target = lengthTarget(start);
  const lines = start.filter(r => r.role === 'instructions' || r.role === 'alwaysRule' || r.role === 'import').reduce((n, r) => n + r.lines, 0);
  const twinPoints = twins.reduce((n, t) => n + (t.aboard >= 2 ? TWINS_ABOARD_POINTS : TWINS_POINTS), 0);
  const twinState = (t: TwinGroup) => (t.aboard >= 2 ? 'both aboard' : t.aboard === 1 ? 'one aboard' : 'neither aboard');

  const parts: ScorePart[] = [
    {
      id: 'offTopic', label: 'Off-topic always-on rules', nickname: 'Tourists on the wrong bus',
      penalty: Math.min(OFF_TOPIC_MAX, Math.round(offWords / WORDS_PER_OFF_TOPIC_POINT)), max: OFF_TOPIC_MAX, basis: 'heuristic',
      rule: `−1 per ${WORDS_PER_OFF_TOPIC_POINT} words, up to −${OFF_TOPIC_MAX}`,
      detail: offTopic.length ? `${offWords} words in ${plural(offTopic.length, 'rule')} that load every session but belong to files nobody touched: ${offTopic.map(r => r.name).join(', ')}` : 'No always-on rule looks off-topic for these files.',
      source: null,
    },
    {
      id: 'contradictions', label: 'Contradictions', nickname: 'Dueling GPS voices',
      penalty: Math.min(CLASH_MAX, CLASH_POINTS * clashes.length), max: CLASH_MAX, basis: 'pattern',
      rule: `−${CLASH_POINTS} per clash, up to −${CLASH_MAX}`,
      detail: clashes.length ? `${plural(clashes.length, 'check')} heard two voices: ${clashes.map(c => c.topic).join(', ')}` : 'The pattern checks heard one voice per topic.',
      source: MEMORY_DOCS,
    },
    {
      id: 'twins', label: 'Duplicate rule names', nickname: 'Evil twins',
      penalty: Math.min(TWINS_MAX, twinPoints), max: TWINS_MAX, basis: 'heuristic',
      rule: `−${TWINS_ABOARD_POINTS} when both copies load, −${TWINS_POINTS} otherwise, up to −${TWINS_MAX}`,
      detail: twins.length ? twins.map(t => `${t.name} (${twinState(t)})`).join(', ') : 'Every rule has a name of its own.',
      source: null,
    },
    {
      id: 'oversized', label: 'Files over the documented limit', nickname: 'Overstuffed suitcases',
      penalty: Math.min(OVERSIZED_MAX, OVERSIZED_POINTS * over.length), max: OVERSIZED_MAX, basis: 'docs',
      rule: `−${OVERSIZED_POINTS} per file, up to −${OVERSIZED_MAX}`,
      detail: `${over.length} of ${plural(measured.length, 'always-on file')} over the limit in Claude's docs${over.length ? `: ${over.map(r => r.name).join(', ')}` : ''}`,
      source: target?.source ?? over[0]?.file?.budgets[0]?.source ?? null,
    },
    {
      id: 'pileUp', label: 'Always-on pile-up', nickname: 'Overstuffed hippo',
      penalty: target ? Math.min(PILE_UP_MAX, Math.round((PILE_UP_POINTS * Math.max(0, lines - target.limit)) / target.limit)) : 0, max: PILE_UP_MAX, basis: 'heuristic',
      rule: target ? `−${PILE_UP_POINTS} per ${target.limit} lines past the first ${target.limit}, up to −${PILE_UP_MAX}` : 'No line target to compare with',
      detail: target ? `${lines} instruction lines load at launch, ${(lines / target.limit).toFixed(1)}× the ${target.limit}-line target the docs give one CLAUDE.md` : 'No instruction file with a documented line target loads here.',
      source: target?.source ?? null,
    },
  ];
  return { value: Math.max(0, 100 - parts.reduce((n, p) => n + p.penalty, 0)), parts };
}

export function simulate(inv: Inventory, contents: Record<string, string>, scenario: Scenario): Simulation {
  const files = sessionFiles(inv, scenario.root);
  const byPath = new Map([...inv.claudeGlobal, ...inv.projects.flatMap(p => p.files)].map(f => [f.path, f]));
  const { riders: start, menu } = startOfSession(inv, scenario.root, byPath, contents);
  const rules = files.filter(f => f.kind === 'rule');
  const scoped = rules.filter(f => f.loading === 'scoped').map(f => scopedRider(f, scenario.touched, contents));
  const skill = skillsFor(inv, scenario.root).find(f => f.name === scenario.skill) ?? null;
  const served = skill
    ? [makeRider({ path: skill.path, role: 'skillBody', stage: 'skill', aboard: true, tokens: skill.tokens, why: 'Invoked in this scenario, so the whole SKILL.md enters the conversation and stays there for the rest of the session.', file: skill }, contents)]
    : [];
  const riders = [...start, ...scoped, ...served];

  for (const r of start) r.offTopic = offTopicReason(r, scoped, scenario.touched);
  const twins = twinGroups(rules, riders, contents);
  for (const r of riders) r.twins = twins.find(t => t.paths.includes(r.path))?.paths.filter(p => p !== r.path) ?? [];

  const others = skillsFor(inv, scenario.root).filter(f => f.path !== skill?.path);
  const texts: CheckedText[] = [...riders.filter(r => r.aboard), ...others]
    .filter(f => contents[f.path] !== undefined)
    .map(f => ({ path: f.path, text: contents[f.path] }));
  const at = moments(riders, others);
  const clashes: Clash[] = findContradictions(texts).map(c => ({ ...c, when: clashMoment(c, at) }));
  for (const r of riders) r.clashes = clashes.filter(c => c.sides.some(s => s.files.some(f => f.path === r.path))).map(c => c.id);

  const promptTokens = estimateTokens(scenario.prompt);
  const atStart = plus(tally(start), { words: menu.words, tokens: menu.tokens });
  const atPrompt = plus(atStart, { words: countWords(scenario.prompt), tokens: promptTokens });
  const atTouch = plus(atPrompt, tally(scoped.filter(r => r.aboard)));
  const atSkill = plus(atTouch, tally(served));

  return {
    scenario,
    home: inv.home,
    contextWindow: inv.contextWindow,
    riders,
    menu,
    promptTokens,
    totals: { start: atStart, prompt: atPrompt, touch: atTouch, skill: atSkill },
    clashes,
    twins,
    score: scoreOf(riders, clashes, twins),
  };
}

export function blurb(r: Rider): string {
  if (r.offTopic) return 'A tourist on the wrong bus. It paid full fare to ride along in a session that never needed it.';
  if (r.role === 'scopedRule') return r.aboard ? 'On the guest list. The bouncer checked its paths: against the files Claude touched and waved it in.' : 'Not tonight. The bouncer checked its paths: and none of the touched files are on the list, so it waits outside and costs nothing.';
  if (r.role === 'skillBody') return 'Order up. The whole recipe lands on the plate and stays on the table for the rest of the session.';
  if (r.role === 'memory') return "The hippo's sticky note. Only the first 200 lines (or 25KB) fit in its pocket; anything past that falls out.";
  if (r.role === 'import') return 'A plus-one. It rides along because a file that boards every session brought it.';
  if (r.role === 'alwaysRule') return 'No paths: line, so it holds an all-access pass and rides every session, relevant or not.';
  return 'A season ticket holder. Boards every session it applies to, no questions asked.';
}

export function summarize(sim: Simulation, savedAt: string): RunSummary {
  return {
    savedAt,
    scenario: sim.scenario,
    score: sim.score.value,
    parts: sim.score.parts.map(p => ({ id: p.id, label: p.label, penalty: p.penalty, detail: p.detail })),
    startTokens: sim.totals.start.tokens,
    startWords: sim.totals.start.words,
    totalTokens: sim.totals.skill.tokens,
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPartId = (v: unknown): v is ScorePartId => typeof v === 'string' && PART_IDS.some(id => id === v);

function toScenario(v: unknown): Scenario | null {
  if (!isRecord(v) || typeof v.root !== 'string' || typeof v.prompt !== 'string' || typeof v.skill !== 'string') return null;
  if (!Array.isArray(v.touched) || !v.touched.every((t): t is string => typeof t === 'string')) return null;
  return { root: v.root, prompt: v.prompt, skill: v.skill, touched: v.touched };
}

function toPart(v: unknown): RunPart | null {
  if (!isRecord(v) || !isPartId(v.id) || typeof v.label !== 'string' || typeof v.penalty !== 'number' || typeof v.detail !== 'string') return null;
  return { id: v.id, label: v.label, penalty: v.penalty, detail: v.detail };
}

export function parseRunSummary(v: unknown): RunSummary | null {
  if (!isRecord(v) || typeof v.savedAt !== 'string' || typeof v.score !== 'number') return null;
  if (typeof v.startTokens !== 'number' || typeof v.startWords !== 'number' || typeof v.totalTokens !== 'number') return null;
  const scenario = toScenario(v.scenario);
  const parts = Array.isArray(v.parts) ? v.parts.map(toPart) : [];
  if (!scenario || parts.length === 0 || parts.some(p => p === null)) return null;
  return {
    savedAt: v.savedAt,
    scenario,
    score: v.score,
    parts: parts.filter((p): p is RunPart => p !== null),
    startTokens: v.startTokens,
    startWords: v.startWords,
    totalTokens: v.totalTokens,
  };
}

export function compareRuns(before: RunSummary, after: RunSummary): RunDelta[] {
  const change = (b: number, a: number, higherIsBetter: boolean) => (a === b ? null : higherIsBetter ? a > b : a < b);
  return [
    { id: 'score', label: 'Score', before: before.score, after: after.score, better: change(before.score, after.score, true) },
    ...after.parts.map(p => {
      const was = before.parts.find(b => b.id === p.id)?.penalty ?? 0;
      return { id: p.id, label: p.label, before: was, after: p.penalty, better: change(was, p.penalty, false) };
    }),
  ];
}
