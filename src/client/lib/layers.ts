import type { ConfigFile, Inventory, Kind, LoadItem, Project, SessionLoad } from './types';
import { displayPath } from './format';
import { parseSettings, sectionsOf } from './settings';
import type { IconName } from './configmap';

export type ToolName = 'claude' | 'cursor';
export type BandId = 'always' | 'project' | 'demand' | 'event' | 'never';

export const ALL_BANDS: BandId[] = ['always', 'project', 'demand', 'event', 'never'];

export interface StartFolder {
  root: string;
  label: string;
  project: Project | null;
}

export interface LayerItem {
  id: string;
  path: string;
  name: string;
  file: ConfigFile | null;
  tokens: number | null;
  note: string | null;
}

export interface LayerGroup {
  title: string;
  note: string | null;
  folded: boolean;
  items: LayerItem[];
}

export interface HookRow {
  event: string;
  matcher: string;
  command: string;
  from: string;
}

export interface Band {
  id: BandId;
  title: string;
  sub: string;
  icon: IconName;
  groups: LayerGroup[];
  hooks: HookRow[];
  count: number;
}

export interface LoadMeter {
  always: number;
  project: number;
  total: number;
  contextWindow: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const BAND_HEAD: Record<BandId, { title: string; sub: string; icon: IconName }> = {
  always: { title: 'Always', sub: 'Every session, wherever you start.', icon: 'home' },
  project: { title: 'Per project', sub: 'Added when you start inside this folder.', icon: 'code' },
  demand: { title: 'On demand', sub: 'Only when the task matches or a file points to it.', icon: 'zap' },
  event: { title: 'On events', sub: 'Commands from settings.json that run when something happens.', icon: 'cog' },
  never: { title: 'Never', sub: 'Files Hippo found that do not load from here.', icon: 'archive' },
};

const byRoot = (a: Project, b: Project) => a.root.localeCompare(b.root);

export function startFolders(inv: Inventory): StartFolder[] {
  const projects = inv.projects.filter(p => p.exists).sort(byRoot).map(p => ({ root: p.root, label: displayPath(inv.home, p.root), project: p }));
  return [{ root: inv.home, label: '~', project: null }, ...projects];
}

const inside = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

const globalFiles = (inv: Inventory, tool: ToolName): ConfigFile[] => (tool === 'claude' ? inv.claudeGlobal : inv.cursorGlobal);

const forTool = (tool: ToolName) => (f: ConfigFile) => f.tool === 'shared' || f.tool === tool;

function homeSession(inv: Inventory, tool: ToolName): SessionLoad {
  if (tool === 'cursor') return { tokens: 0, items: [] };
  const listings = new Map<string, LoadItem>();
  for (const p of inv.projects) for (const item of p.claudeSession.items) if (!listings.has(item.path)) listings.set(item.path, item);
  const items: LoadItem[] = [];
  for (const f of inv.claudeGlobal) {
    if (f.loading === 'always') items.push({ path: f.path, label: displayPath(inv.home, f.path), tokens: f.tokens });
    else if (f.kind === 'skill' && listings.has(f.path)) items.push(listings.get(f.path) as LoadItem);
  }
  return { tokens: items.reduce((n, i) => n + i.tokens, 0), items };
}

export function sessionFor(inv: Inventory, root: string, tool: ToolName): SessionLoad {
  const project = inv.projects.find(p => p.root === root && p.exists);
  if (!project) return homeSession(inv, tool);
  return tool === 'claude' ? project.claudeSession : project.cursorSession;
}

export function loadMeter(inv: Inventory, root: string, tool: ToolName): LoadMeter {
  const globals = new Set(globalFiles(inv, tool).map(f => f.path));
  const always = sessionFor(inv, root, tool).items.filter(i => globals.has(i.path)).reduce((n, i) => n + i.tokens, 0);
  const total = sessionFor(inv, root, tool).tokens;
  return { always, project: total - always, total, contextWindow: inv.contextWindow };
}

const baseName = (path: string) => path.split('/').pop() ?? path;

function item(f: ConfigFile | null, path: string, tokens: number | null, note: string | null = null): LayerItem {
  return { id: path, path, name: f ? f.name : baseName(path), file: f, tokens, note };
}

function group(title: string, items: LayerItem[], note: string | null = null, folded = false): LayerGroup[] {
  return items.length ? [{ title, note, folded, items }] : [];
}

const PROJECT_TITLE: Record<ToolName, Partial<Record<Kind, string>>> = {
  claude: { instructions: 'CLAUDE.md chain, home down to this folder', rule: 'Rules without paths', memoryIndex: 'Memory index (first 200 lines)', skill: 'Project skill descriptions' },
  cursor: { instructions: 'Instructions in this folder', rule: 'Rules that always apply', memoryIndex: 'Memory index (first 200 lines)', skill: 'Project skill descriptions' },
};

const PROJECT_ORDER: Kind[] = ['instructions', 'rule', 'memoryIndex'];

function projectGroups(inv: Inventory, tool: ToolName, session: SessionLoad, byPath: Map<string, ConfigFile>, project: Project | null): LayerGroup[] {
  const globals = new Set(globalFiles(inv, tool).map(f => f.path));
  const seen = new Set<string>();
  const items = session.items.filter(i => !globals.has(i.path) && !seen.has(i.path) && seen.add(i.path)).map(i => item(byPath.get(i.path) ?? null, i.path, i.tokens));
  const kindOf = (i: LayerItem): Kind => i.file?.kind ?? 'instructions';
  const groups = PROJECT_ORDER.flatMap(kind => group(PROJECT_TITLE[tool][kind] ?? kind, items.filter(i => kindOf(i) === kind && kindOf(i) !== 'skill')));
  const settings = (project?.files ?? []).filter(forTool(tool)).filter(f => f.kind === 'settings').map(f => item(f, f.path, null));
  const skills = items.filter(i => kindOf(i) === 'skill');
  const other = items.filter(i => !PROJECT_ORDER.includes(kindOf(i)) && kindOf(i) !== 'skill');
  return [
    ...groups,
    ...group('Project settings (read as config)', settings),
    ...group(PROJECT_TITLE[tool].skill ?? 'Skills', skills, 'Only the name and description. The body loads when the skill is used.', true),
    ...group('Also loaded', other),
  ];
}

export function assignBands(inv: Inventory, root: string, tool: ToolName, hooks: HookRow[]): Band[] {
  const project = inv.projects.find(p => p.root === root && p.exists) ?? null;
  const session = sessionFor(inv, root, tool);
  const sessionTokens = new Map(session.items.map(i => [i.path, i.tokens]));
  const all = [...inv.claudeGlobal, ...inv.cursorGlobal, ...inv.projects.flatMap(p => p.files), ...inv.profiles.flatMap(p => p.files)];
  const byPath = new Map(all.map(f => [f.path, f]));
  const globals = globalFiles(inv, tool).filter(forTool(tool));
  const chain = inv.projects.filter(p => p.exists && inside(root, p.root)).sort(byRoot).flatMap(p => p.files).filter(forTool(tool));
  const own = (project?.files ?? []).filter(forTool(tool));
  const inSession = (f: ConfigFile) => sessionTokens.has(f.path);
  const measured = (f: ConfigFile) => sessionTokens.get(f.path) ?? null;
  const chainOnly = chain.filter(f => !own.includes(f));

  const always: LayerGroup[] = [
    ...group('Instructions', globals.filter(f => f.kind === 'instructions' && f.loading === 'always').map(f => item(f, f.path, f.tokens))),
    ...group('Rules', globals.filter(f => f.kind === 'rule' && f.loading === 'always' && inSession(f)).map(f => item(f, f.path, f.tokens))),
    ...group('Settings (read as config)', globals.filter(f => f.kind === 'settings').map(f => item(f, f.path, null))),
    ...group('Skill descriptions, one line each', globals.filter(f => f.kind === 'skill').map(f => item(f, f.path, measured(f))), 'Only the name and description. The body loads when the skill is used.', true),
    ...group('Output styles (the active one is read at startup)', [...globals, ...chain].filter(f => f.kind === 'outputStyle').map(f => item(f, f.path, null))),
    ...group('MCP servers (read as config)', [...globals, ...chain].filter(f => f.kind === 'mcp').map(f => item(f, f.path, null))),
  ];

  const notCounted = [...globals, ...chainOnly, ...own]
    .filter(f => f.loading === 'always' && !inSession(f) && !always.some(g => g.items.some(i => i.path === f.path)))
    .map(f => item(f, f.path, null, f.loadingNote || null));
  const demand: LayerGroup[] = [
    ...group('Skill bodies', [...globals, ...chain].filter(f => f.kind === 'skill').map(f => item(f, f.path, f.tokens)), 'Loaded when the description matches your ask or you type /name. Shown below by category.', true),
    ...group('Memory files for this project', own.filter(f => f.kind === 'memory').map(f => item(f, f.path, f.tokens))),
    ...group('Rules scoped with paths', [...globals, ...chain].filter(f => f.kind === 'rule' && f.loading === 'scoped').map(f => item(f, f.path, f.tokens))),
    ...group('Rules Cursor picks when relevant', chain.filter(f => f.kind === 'rule' && f.loading === 'agentDecides').map(f => item(f, f.path, f.tokens))),
    ...group('Rules used when @-mentioned', chain.filter(f => f.kind === 'rule' && f.loading === 'manual').map(f => item(f, f.path, f.tokens))),
    ...group('Reference docs', [...globals, ...chain].filter(f => f.kind === 'reference').map(f => item(f, f.path, f.tokens))),
    ...group('Subagents', [...globals, ...chain].filter(f => f.kind === 'agent').map(f => item(f, f.path, f.tokens)), 'Each runs with its own context. Claude picks one by its description, or you @-mention it.'),
    ...group('Slash commands', [...globals, ...chain].filter(f => f.kind === 'command').map(f => item(f, f.path, f.tokens)), 'Only when you type /name.'),
    ...group('Workflows', [...globals, ...chain].filter(f => f.kind === 'workflow').map(f => item(f, f.path, f.tokens)), 'Only when you run one.'),
    ...group('Not counted for this folder', notCounted, 'Marked as loading every session, but Hippo does not count it for sessions started in this folder.'),
  ];

  const never: LayerGroup[] = [
    ...group('Skipped by Claude', chain.filter(f => f.loading === 'skipped' && !inSession(f)).map(f => item(f, f.path, null, f.loadingNote || null)), 'A CLAUDE.md applies here, so Claude reads that instead. Cursor still loads it.'),
    ...group('Ignored by Cursor', chain.filter(f => f.loading === 'ignored').map(f => item(f, f.path, null, f.loadingNote || null))),
    ...group('Other profiles', tool === 'claude' ? inv.profiles.flatMap(p => p.files).map(f => item(f, f.path, null)) : [], 'Only used when CLAUDE_CONFIG_DIR points at that profile.'),
  ];

  const bands: Omit<Band, 'count'>[] = [
    { id: 'always', ...BAND_HEAD.always, groups: always, hooks: [] },
    { id: 'project', ...BAND_HEAD.project, groups: projectGroups(inv, tool, session, byPath, project), hooks: [] },
    { id: 'demand', ...BAND_HEAD.demand, groups: demand, hooks: [] },
    { id: 'event', ...BAND_HEAD.event, groups: [], hooks },
    { id: 'never', ...BAND_HEAD.never, groups: never, hooks: [] },
  ];
  return bands.map(b => ({ ...b, count: b.groups.reduce((n, g) => n + g.items.length, 0) + b.hooks.length }));
}

export function settingsPaths(inv: Inventory, root: string): string[] {
  const project = inv.projects.find(p => p.root === root && p.exists);
  return [...inv.claudeGlobal, ...(project?.files ?? [])].filter(f => f.kind === 'settings' && f.tool === 'claude').map(f => f.path);
}

export function hookRows(texts: { path: string; text: string }[]): HookRow[] {
  return texts.flatMap(({ path, text }) => {
    const settings = parseSettings(text);
    if (!settings) return [];
    return sectionsOf(settings).hooks.flatMap(h => h.commands.map(command => ({ event: h.event, matcher: h.matcher, command, from: path })));
  });
}

const r = (n: number) => Math.round(n);

export function arrowPath(a: Box, b: Box): string {
  const sameColumn = Math.abs(a.x - b.x) < 20;
  const y1 = a.y + a.h / 2;
  const y2 = b.y + b.h / 2;
  if (sameColumn) {
    const dx = Math.min(60, 18 + Math.abs(y2 - y1) / 6);
    return `M${r(a.x)},${r(y1)} C${r(a.x - dx)},${r(y1)} ${r(b.x - dx)},${r(y2)} ${r(b.x)},${r(y2)}`;
  }
  const x1 = a.x < b.x ? a.x + a.w : a.x;
  const x2 = a.x < b.x ? b.x : b.x + b.w;
  const dx = (x2 - x1) / 2;
  return `M${r(x1)},${r(y1)} C${r(x1 + dx)},${r(y1)} ${r(x2 - dx)},${r(y2)} ${r(x2)},${r(y2)}`;
}

export function filterBands(bands: Band[], isVisible: (id: string) => boolean): Band[] {
  return bands.map(b => {
    const groups = b.groups.map(g => ({ ...g, items: g.items.filter(i => isVisible(i.id)) })).filter(g => g.items.length > 0);
    return { ...b, groups, count: groups.reduce((n, g) => n + g.items.length, 0) + b.hooks.length };
  });
}
