import type { ConfigFile, GitUser, InstalledPlugin, Inventory, Kind, MapOverrides, Project, UseKind } from './types';
import { displayPath } from './format';

export type IconName =
  | 'home' | 'gear' | 'briefcase' | 'code' | 'branch' | 'brain' | 'archive' | 'zap' | 'cloud' | 'puzzle'
  | 'list' | 'book' | 'folder' | 'file' | 'scroll' | 'bookmark' | 'sliders' | 'chevron' | 'link'
  | 'rocket' | 'flask' | 'palette' | 'blocks' | 'message' | 'cog' | 'box'
  | 'tree' | 'radial' | 'layers' | 'constellation'
  | 'bot' | 'terminal' | 'plug' | 'flow';

export interface Category {
  id: string;
  name: string;
  blurb: string;
  icon: string;
  words: string[];
}

export const NO_OVERRIDES: MapOverrides = { folders: {}, skills: {}, categories: [], sources: {}, skillSources: {} };

export const CATEGORIES: Category[] = [
  { id: 'ship', name: 'Ship work', icon: 'rocket', blurb: 'Taking a change from branch to merged PR: commits, reviews, tickets, releases.',
    words: ['ship', 'shipping', 'commit', 'commits', 'committing', 'pr', 'prs', 'pull', 'branch', 'merge', 'release', 'deploy', 'ticket', 'tickets', 'jira', 'review', 'reviews', 'reviewing', 'reviewer', 'git', 'github', 'repo', 'repos', 'changelog'] },
  { id: 'verify', name: 'Test and verify', icon: 'flask', blurb: 'Proving something works: tests, QA, bug hunts, validation.',
    words: ['test', 'tests', 'testing', 'tested', 'verify', 'verifying', 'validate', 'validating', 'validation', 'qa', 'bug', 'bugs', 'debug', 'debugging', 'repro', 'reproduce', 'e2e', 'playwright', 'smoke', 'regression', 'investigate', 'investigating'] },
  { id: 'design', name: 'Design and UI', icon: 'palette', blurb: 'Matching designs, styling, themes and design systems.',
    words: ['design', 'designs', 'figma', 'ui', 'css', 'scss', 'style', 'styles', 'styling', 'theme', 'themes', 'token', 'tokens', 'layout', 'icon', 'icons', 'mockup', 'mockups', 'motion', 'animation', 'shader', 'shaders'] },
  { id: 'build', name: 'Build code', icon: 'blocks', blurb: 'Scaffolding and writing application code: APIs, services, components, pages.',
    words: ['build', 'building', 'scaffold', 'scaffolding', 'api', 'apis', 'component', 'components', 'service', 'services', 'endpoint', 'endpoints', 'router', 'schema', 'database', 'migration', 'worker', 'react', 'typescript', 'backend', 'frontend', 'page', 'pages', 'app', 'software', 'code', 'developer'] },
  { id: 'write', name: 'Write and research', icon: 'message', blurb: 'Messages, documents, decks, sheets and research.',
    words: ['draft', 'drafting', 'message', 'messages', 'slack', 'email', 'doc', 'docs', 'document', 'documents', 'docx', 'pdf', 'pptx', 'xlsx', 'spreadsheet', 'deck', 'slides', 'research', 'report', 'write', 'writing', 'writer', 'memo', 'notes', 'letter', 'brief'] },
  { id: 'tools', name: "Claude's toolbox", icon: 'cog', blurb: 'How Claude drives browsers, the desktop, memory and its own skills.',
    words: ['browser', 'chrome', 'computer', 'desktop', 'screen', 'mcp', 'skill', 'skills', 'memory', 'memories', 'tool', 'tools', 'plugin', 'plugins', 'agent', 'agents', 'automation', 'automate', 'pilot'] },
  { id: 'other', name: 'Other', icon: 'box', blurb: 'Skills that did not match any category.', words: [] },
];

export function categoriesWith(overrides: MapOverrides): Category[] {
  const custom = overrides.categories.map(c => ({ id: c.id, name: c.label, icon: c.icon, blurb: 'A category from your local map-overrides.json.', words: [] }));
  return [...CATEGORIES.slice(0, -1), ...custom, CATEGORIES[CATEGORIES.length - 1]];
}

const words = (text: string): string[] => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export function categorize(name: string, description: string, overrides: MapOverrides = NO_OVERRIDES): string {
  const forced = overrides.skills[name];
  if (forced && categoriesWith(overrides).some(c => c.id === forced)) return forced;
  const nameWords = new Set(words(name));
  const byName = CATEGORIES.find(c => c.words.some(w => nameWords.has(w)));
  if (byName) return byName.id;
  const descWords = words(description);
  const scored = CATEGORIES.map(c => ({ id: c.id, hits: descWords.filter(w => c.words.includes(w)).length }));
  const best = scored.reduce((top, c) => (c.hits > top.hits ? c : top), scored[0]);
  return best.hits > 0 ? best.id : 'other';
}

export type SkillOrigin = 'personal' | 'synced' | 'plugin' | 'project';

export function skillOrigin(home: string, path: string): { origin: SkillOrigin; plugin: string | null } {
  const rel = path.startsWith(`${home}/`) ? path.slice(home.length + 1).split('/') : [];
  if (rel[0] === '.claude' && rel[1] === 'plugins' && rel[2] === 'cache') return { origin: 'plugin', plugin: rel[4] ?? null };
  if (rel[0] === '.claude' && rel[1] === 'skills' && rel[2] === 'synced') return { origin: 'synced', plugin: null };
  if (rel[0] === '.claude' && rel[1] === 'skills') return { origin: 'personal', plugin: null };
  return { origin: 'project', plugin: null };
}

export const ORIGIN_LABEL: Record<SkillOrigin, string> = { personal: 'Mine', synced: 'synced', plugin: 'plugin', project: 'project' };

const titleCase = (id: string) => id.split(/[-_]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

export const pluginLabel = (plugin: string) => `${titleCase(plugin)} plugin`;

export const SYNCED_LABEL = 'Anthropic (synced)';

export interface FileSource {
  label: string;
  note: string;
}

const underPrefix = (path: string, prefix: string) => path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`);

function defaultSource(home: string, f: ConfigFile): FileSource | null {
  if (f.kind !== 'skill') return null;
  const { origin, plugin } = skillOrigin(home, f.path);
  if (origin === 'plugin' && plugin) return { label: pluginLabel(plugin), note: `from the ${plugin} plugin` };
  if (origin === 'synced') return { label: SYNCED_LABEL, note: 'synced from claude.ai' };
  return null;
}

const sameUser = (a: string, b: string | null) => b !== null && a.trim().toLowerCase() === b.trim().toLowerCase();

export function isOwn(f: ConfigFile, user: GitUser | null): boolean {
  if (!f.addedBy || !user) return false;
  return sameUser(f.addedBy.author, user.name) || sameUser(f.addedBy.email, user.email);
}

export function fileSource(f: ConfigFile, overrides: MapOverrides, home: string, user: GitUser | null = null): FileSource | null {
  if (f.kind !== 'skill' && f.kind !== 'rule') return null;
  const own = f.kind === 'skill' ? overrides.skillSources[f.name] : undefined;
  if (own) return { label: own, note: own };
  const prefix = Object.keys(overrides.sources).filter(p => underPrefix(f.path, p)).sort((a, b) => b.length - a.length)[0];
  if (prefix) return { label: overrides.sources[prefix], note: overrides.sources[prefix] };
  const fallback = defaultSource(home, f);
  if (fallback) return fallback;
  return f.addedBy && !isOwn(f, user) ? { label: f.addedBy.author, note: `added by ${f.addedBy.author} in ${f.addedBy.repo}` } : null;
}

export interface Owner {
  mine: boolean;
  label: string;
  note: string;
}

export function ownerOf(path: string, f: ConfigFile | null, overrides: MapOverrides, home: string, user: GitUser | null): Owner {
  const source = f ? fileSource(f, overrides, home, user) : null;
  if (source) return { mine: false, label: source.label, note: source.note };
  if (f?.addedBy && isOwn(f, user)) return { mine: true, label: 'yours', note: `added by you in ${f.addedBy.repo}` };
  if (underPrefix(path, `${home}/.claude`)) return { mine: true, label: 'yours', note: 'in your ~/.claude' };
  return { mine: false, label: 'project', note: 'comes with the project folder' };
}

export interface PluginCard {
  name: string;
  marketplace: string;
  version: string | null;
  installedAt: string | null;
  scope: string | null;
  skills: number;
}

export function pluginCard(inv: Inventory, infos: SkillInfo[], info: SkillInfo): PluginCard | null {
  if (info.origin !== 'plugin' || !info.plugin) return null;
  const installed: InstalledPlugin | undefined = inv.plugins.find(p => underPrefix(info.file.path, p.installPath));
  if (!installed) return null;
  return {
    name: pluginLabel(info.plugin),
    marketplace: installed.id.split('@')[1] ?? '',
    version: installed.version,
    installedAt: installed.installedAt,
    scope: installed.scope,
    skills: infos.filter(i => underPrefix(i.file.path, installed.installPath)).length,
  };
}

export function sourcesByPath(inv: Inventory, overrides: MapOverrides): Map<string, FileSource> {
  const out = new Map<string, FileSource>();
  for (const f of everyFile(inv)) {
    const source = fileSource(f, overrides, inv.home, inv.gitUser);
    if (source) out.set(f.path, source);
  }
  return out;
}

const distinct = (labels: string[]) => [...new Set(labels)].sort((a, b) => a.localeCompare(b));

export const sourceLabels = (sources: Map<string, FileSource>): string[] => distinct([...sources.values()].map(s => s.label));

export const customLabels = (overrides: MapOverrides): string[] => distinct([...Object.values(overrides.sources), ...Object.values(overrides.skillSources)]);

export type SourceFilter = { kind: 'all' } | { kind: 'mine' } | { kind: 'label'; label: string };

export function matchesSource(filter: SourceFilter, info: SkillInfo | undefined, source: FileSource | null, own = false): boolean {
  if (filter.kind === 'all') return true;
  if (filter.kind === 'mine') return source === null && (own || info?.origin === 'personal');
  return source?.label === filter.label;
}

export interface SkillInfo {
  file: ConfigFile;
  name: string;
  category: string;
  origin: SkillOrigin;
  plugin: string | null;
  calls: ConfigFile[];
  calledBy: ConfigFile[];
  triggers: ConfigFile[];
  copyOf: string | null;
}

const everyFile = (inv: Inventory): ConfigFile[] => [...inv.claudeGlobal, ...inv.projects.flatMap(p => p.files), ...inv.profiles.flatMap(p => p.files)];

function copyTargets(inv: Inventory): Map<string, string> {
  const copies = new Map<string, string>();
  for (const p of inv.projects) {
    const main = p.worktreeOf ? inv.projects.find(m => m.root === p.worktreeOf) : undefined;
    if (!main) continue;
    for (const f of p.files) {
      const twin = `${main.root}${f.path.slice(p.root.length)}`;
      if (main.files.some(m => m.path === twin)) copies.set(f.path, twin);
    }
  }
  return copies;
}

export function skillInfos(inv: Inventory, overrides: MapOverrides = NO_OVERRIDES): SkillInfo[] {
  const all = everyFile(inv);
  const byPath = new Map(all.map(f => [f.path, f]));
  const copies = copyTargets(inv);
  const refersTo = (f: ConfigFile, path: string) => f.references.some(r => r.path === path);
  return all.filter(f => f.kind === 'skill').map(f => {
    const users = all.filter(u => u.path !== f.path && refersTo(u, f.path));
    return {
      file: f,
      name: f.name,
      category: categorize(f.name, f.description, overrides),
      ...skillOrigin(inv.home, f.path),
      calls: f.references.filter(r => r.kind === 'skill').map(r => byPath.get(r.path)).filter((x): x is ConfigFile => x !== undefined),
      calledBy: users.filter(u => u.kind === 'skill'),
      triggers: users.filter(u => u.kind !== 'skill'),
      copyOf: copies.get(f.path) ?? null,
    };
  });
}

export interface SkillGroup {
  category: Category;
  skills: SkillInfo[];
  count: number;
}

export function skillsByCategory(infos: SkillInfo[], overrides: MapOverrides = NO_OVERRIDES): SkillGroup[] {
  return categoriesWith(overrides).map(category => {
    const skills = infos.filter(s => s.category === category.id).sort((a, b) => a.name.localeCompare(b.name));
    return { category, skills, count: skills.filter(s => !s.copyOf).length };
  }).filter(g => g.skills.length > 0);
}

export interface TreeFile {
  type: 'file';
  id: string;
  name: string;
  file: ConfigFile;
  copyOf: string | null;
}

export interface TreeLink {
  type: 'link';
  id: string;
  name: string;
  path: string;
  target: string;
  targetId: string;
}

export interface TreeTool {
  type: 'tool';
  id: string;
  name: string;
  tool: ToolInfo;
}

export interface TreeFolder {
  type: 'folder';
  id: string;
  name: string;
  path: string | null;
  icon: string;
  blurb: string;
  project: Project | null;
  children: TreeNode[];
  counts: Partial<Record<Kind, number>>;
  alwaysLoaded: number;
  fileCount: number;
}

export type TreeNode = TreeFolder | TreeFile | TreeLink | TreeTool;

interface FolderSpec {
  name: string;
  path: string | null;
}

function splitPath(home: string, path: string): { inHome: boolean; segs: string[] } {
  const inHome = path.startsWith(`${home}/`);
  return { inHome, segs: inHome ? path.slice(home.length + 1).split('/') : path.split('/').filter(Boolean) };
}

function realFolders(home: string, path: string, upto: number): FolderSpec[] {
  const { inHome, segs } = splitPath(home, path);
  return segs.slice(0, upto).map((name, i) => ({ name, path: `${inHome ? home : ''}/${segs.slice(0, i + 1).join('/')}` }));
}

function placement(inv: Inventory, f: ConfigFile): { folders: FolderSpec[]; leaf: string } {
  const { inHome, segs } = splitPath(inv.home, f.path);
  const real = (upto: number) => realFolders(inv.home, f.path, upto);
  if (inHome && segs[0] === '.claude' && segs[1] === 'projects' && segs[3] === 'memory' && segs.length === 5) {
    const owner = inv.projects.find(p => p.memorySlug === segs[2]);
    const label = owner ? (owner.exists ? displayPath(inv.home, owner.root) : owner.name) : segs[2];
    return { folders: [...real(2), { name: `memory for ${label}`, path: `${inv.home}/${segs.slice(0, 4).join('/')}` }], leaf: segs[4] };
  }
  if (inHome && segs[0] === '.claude' && segs[1] === 'plugins' && segs[2] === 'cache' && f.kind === 'skill') {
    return { folders: [...real(2), { name: segs[4], path: `${inv.home}/${segs.slice(0, 5).join('/')}` }], leaf: f.name };
  }
  if (inHome && segs[0] === '.claude' && segs[1] === 'skills' && segs[2] === 'synced' && f.kind === 'skill') {
    return { folders: real(3), leaf: f.name };
  }
  if (f.kind === 'skill') return { folders: real(segs.length - 2), leaf: f.name };
  return { folders: real(segs.length - 1), leaf: segs[segs.length - 1] };
}

const FOLDER_BLURB: Record<string, string> = {
  home: 'Your home folder. Everything Claude reads lives below it.',
  gear: 'Claude Code config: instructions, settings, rules and skills. The one in your home folder applies everywhere.',
  brain: 'Saved memories. The index loads every session, the rest on demand.',
  archive: 'Per-project session data and memory, one folder per project path.',
  zap: 'Skills: one folder per skill, each with a SKILL.md.',
  cloud: 'Skills synced from claude.ai.',
  puzzle: 'Installed plugins. Their skills behave like your own.',
  list: 'Rules: focused instruction files.',
  book: 'Reference docs that config files point to.',
  bot: 'Subagents: separate workers Claude hands tasks to.',
  terminal: 'Legacy slash commands. Skills replace these.',
  palette: 'Output styles: ways Claude can respond. Settings picks the active one.',
  flow: 'Workflows: scripts that run subagents.',
  briefcase: 'A folder holding several projects.',
  code: 'A project. Its config loads when you start a session inside it.',
  branch: 'A git worktree. Its config files are copies of the main repo.',
  folder: 'A folder on the path to a project.',
  profile: 'A second Claude Code profile, used when CLAUDE_CONFIG_DIR points here. Links share files with the main profile.',
};

interface IconContext {
  name: string;
  depth: number;
  parent: string;
  path: string | null;
  project: Project | null;
  repoCount: number;
}

function folderIcon(ctx: IconContext): IconName {
  if (ctx.depth === 0) return 'home';
  if (ctx.name.startsWith('memory for ')) return 'brain';
  if (ctx.name === '.claude' || ctx.name.startsWith('.claude-')) return 'gear';
  if (ctx.parent === '.claude' && ctx.name === 'projects') return 'archive';
  if (ctx.name === 'skills') return 'zap';
  if (ctx.name === 'synced') return 'cloud';
  if (ctx.name === 'plugins' || ctx.parent === 'plugins') return 'puzzle';
  if (ctx.name === 'rules') return 'list';
  if (ctx.name === 'agents') return 'bot';
  if (ctx.name === 'commands') return 'terminal';
  if (ctx.name === 'output-styles') return 'palette';
  if (ctx.name === 'workflows') return 'flow';
  if (ctx.name === 'docs' || ctx.parent === 'docs' || ctx.name === 'hooks') return 'book';
  if (ctx.name === 'memory') return 'brain';
  if (ctx.project?.worktreeOf) return 'branch';
  if (ctx.project) return 'code';
  if (ctx.repoCount >= 2) return 'briefcase';
  return 'folder';
}

interface Draft {
  spec: FolderSpec;
  id: string;
  folders: Map<string, Draft>;
  files: (TreeFile | TreeLink)[];
}

const sortName = (a: string, b: string) => {
  const dot = Number(b.startsWith('.')) - Number(a.startsWith('.'));
  return dot !== 0 ? dot : a.localeCompare(b);
};

function finish(inv: Inventory, overrides: MapOverrides, draft: Draft, depth: number, parent: string): TreeFolder {
  const folders = [...draft.folders.values()].sort((a, b) => sortName(a.spec.name, b.spec.name)).map(d => finish(inv, overrides, d, depth + 1, draft.spec.name));
  const files = [...draft.files].sort((a, b) => sortName(a.name, b.name));
  const counts: Partial<Record<Kind, number>> = {};
  let alwaysLoaded = 0;
  let fileCount = 0;
  for (const f of files) {
    if (f.type === 'link') continue;
    fileCount += 1;
    if (f.copyOf) continue;
    counts[f.file.kind] = (counts[f.file.kind] ?? 0) + 1;
    if (f.file.loading === 'always') alwaysLoaded += 1;
  }
  for (const child of folders) {
    for (const [kind, n] of Object.entries(child.counts) as [Kind, number][]) counts[kind] = (counts[kind] ?? 0) + n;
    alwaysLoaded += child.alwaysLoaded;
    fileCount += child.fileCount;
  }
  const project = draft.spec.path ? inv.projects.find(p => p.root === draft.spec.path && p.exists) ?? null : null;
  const repoCount = folders.reduce((n, c) => n + (c.project ? 1 : 0) + c.children.filter((x): x is TreeFolder => x.type === 'folder').reduce((m, x) => m + (x.project ? 1 : 0), 0), 0);
  const generic = folderIcon({ name: draft.spec.name, depth, parent, path: draft.spec.path, project, repoCount });
  const isProfile = depth === 1 && draft.spec.name.startsWith('.claude-');
  const override = draft.spec.path ? overrides.folders[draft.spec.path] : undefined;
  const icon = override?.icon || generic;
  const blurb = generic === 'branch' && project?.worktreeOf
    ? `A git worktree of ${displayPath(inv.home, project.worktreeOf)}. Its config files are copies.`
    : FOLDER_BLURB[isProfile ? 'profile' : generic];
  return { type: 'folder', id: draft.id, name: override?.label || draft.spec.name, path: draft.spec.path, icon, blurb, project, children: [...folders, ...files], counts, alwaysLoaded, fileCount };
}

function folderIdFor(home: string, path: string): string {
  return path === home ? '~' : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

export function buildTree(inv: Inventory, overrides: MapOverrides = NO_OVERRIDES): TreeFolder {
  const copies = copyTargets(inv);
  const root: Draft = { spec: { name: '~', path: inv.home }, id: '~', folders: new Map(), files: [] };
  const folderIdByPath = new Map<string, string>([[inv.home, root.id]]);
  const into = (folders: FolderSpec[]): Draft => {
    let node = root;
    for (const spec of folders) {
      const id = `${node.id}/${spec.name}`;
      let next = node.folders.get(spec.name);
      if (!next) {
        next = { spec, id, folders: new Map(), files: [] };
        node.folders.set(spec.name, next);
        if (spec.path) folderIdByPath.set(spec.path, id);
      }
      node = next;
    }
    return node;
  };
  for (const f of everyFile(inv)) {
    const { folders, leaf } = placement(inv, f);
    into(folders).files.push({ type: 'file', id: f.path, name: leaf, file: f, copyOf: copies.get(f.path) ?? null });
  }
  const filePaths = new Set(everyFile(inv).map(f => f.path));
  for (const profile of inv.profiles) {
    for (const link of profile.links) {
      const segs = splitPath(inv.home, link.path).segs;
      const memorySlug = /^projects\/([^/]+)\/memory$/.exec(link.name)?.[1];
      const owner = memorySlug ? inv.projects.find(p => p.memorySlug === memorySlug) : undefined;
      const parent = realFolders(inv.home, link.path, memorySlug ? 2 : segs.length - 1);
      const name = memorySlug ? `memory for ${owner ? displayPath(inv.home, owner.root) : memorySlug}` : link.name.split('/').pop() ?? link.name;
      const targetId = filePaths.has(link.target) ? link.target : folderIdByPath.get(link.target) ?? folderIdFor(inv.home, link.target);
      into(parent).files.push({ type: 'link', id: link.path, name, path: link.path, target: link.target, targetId });
    }
  }
  return finish(inv, overrides, root, 0, '');
}

export function folderIds(node: TreeFolder): string[] {
  return [node.id, ...node.children.flatMap(c => (c.type === 'folder' ? folderIds(c) : []))];
}

export function visibleIds(root: TreeFolder, query: string, keep: ((node: TreeFile | TreeTool) => boolean) | null = null): Set<string> | null {
  const q = query.trim().toLowerCase();
  if (!q && !keep) return null;
  const ids = new Set<string>();
  const walk = (node: TreeNode): boolean => {
    const own = node.name.toLowerCase().includes(q) && (keep === null || ((node.type === 'file' || node.type === 'tool') && keep(node)));
    const kids = node.type === 'folder' ? node.children.map(walk).some(Boolean) : false;
    if (own || kids) ids.add(node.id);
    return own || kids;
  };
  walk(root);
  return ids;
}

export function openFolders(open: Set<string>, visible: Set<string> | null, closed: Set<string>): Set<string> {
  return visible ? new Set([...visible].filter(id => !closed.has(id))) : open;
}

export function flip(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export const KIND_WHAT: Record<Kind, string> = {
  instructions: 'Standing orders. Rules and context Claude follows in every session started in or below this folder.',
  rule: 'A focused slice of instructions, often about one area of the code.',
  skill: 'A how-to Claude follows for one kind of task. Only its description is in context until it is used.',
  settings: 'Permissions, hooks, plugins and the status line. Read as config, never shown to the model as prose.',
  memoryIndex: 'Table of contents for saved memories, one line each.',
  memory: 'One saved lesson, preference or fact from past sessions.',
  reference: 'Longer notes a config file points to instead of holding them.',
  agent: 'A subagent: a separate worker with its own context that Claude hands a task to and gets a report back from.',
  command: 'A legacy slash command. One Markdown prompt that runs when you type /name. Skills replace these.',
  outputStyle: 'Changes how Claude responds. Only the style picked in settings is active.',
  workflow: 'A script that runs several subagents in sequence or in parallel. Your code decides the order.',
  mcp: 'MCP servers for this project: extra tools Claude Code starts and Claude can call.',
  skillFile: 'A supporting file inside a skill folder. Loads only when the skill reads it.',
};

export const KIND_ICON: Record<Kind, IconName> = {
  instructions: 'scroll',
  rule: 'list',
  skill: 'zap',
  settings: 'sliders',
  memoryIndex: 'bookmark',
  memory: 'brain',
  reference: 'book',
  agent: 'bot',
  command: 'terminal',
  outputStyle: 'palette',
  workflow: 'flow',
  mcp: 'plug',
  skillFile: 'book',
};

export type MapView = 'tree' | 'radial' | 'layers' | 'constellation';

export const MAP_VIEWS: { id: MapView; label: string; icon: IconName; ready: boolean }[] = [
  { id: 'tree', label: 'Tree', icon: 'tree', ready: true },
  { id: 'radial', label: 'Radial', icon: 'radial', ready: true },
  { id: 'layers', label: 'Layers', icon: 'layers', ready: true },
  { id: 'constellation', label: 'Constellation', icon: 'constellation', ready: true },
];

const VIEW_KEY = 'hippo-map-view';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export const isMapView = (v: string | null): v is MapView => MAP_VIEWS.some(m => m.id === v);

export function readMapView(storage: StorageLike = localStorage): MapView {
  try {
    const stored = storage.getItem(VIEW_KEY);
    return isMapView(stored) ? stored : 'tree';
  } catch {
    return 'tree';
  }
}

export function writeMapView(storage: StorageLike, view: MapView): void {
  try {
    storage.setItem(VIEW_KEY, view);
  } catch {
    return;
  }
}

export function skillTree(groups: SkillGroup[]): TreeFolder {
  const categories: TreeFolder[] = groups.map(g => ({
    type: 'folder',
    id: `skills/${g.category.id}`,
    name: g.category.name,
    path: null,
    icon: g.category.icon,
    blurb: g.category.blurb,
    project: null,
    children: g.skills.map(s => ({ type: 'file', id: `skills/${g.category.id}/${s.file.path}`, name: s.name, file: s.file, copyOf: s.copyOf })),
    counts: { skill: g.count },
    alwaysLoaded: 0,
    fileCount: g.skills.length,
  }));
  const total = categories.reduce((n, c) => n + (c.counts.skill ?? 0), 0);
  return {
    type: 'folder',
    id: 'skills',
    name: 'Skills by category',
    path: null,
    icon: 'zap',
    blurb: 'Every skill grouped by what it is for. Categories come from each skill\'s name and description.',
    project: null,
    children: categories,
    counts: { skill: total },
    alwaysLoaded: 0,
    fileCount: categories.reduce((n, c) => n + c.fileCount, 0),
  };
}

export interface ToolInfo {
  path: string;
  name: string;
  folder: string;
  kind: UseKind;
  exists: boolean;
  usedBy: ConfigFile[];
  usedByTools: string[];
  uses: string[];
}

export const toolId = (path: string): string => `tools/${path}`;

const byPath = <T extends { path: string }>(a: T, b: T) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

export function toolInfos(inv: Inventory): ToolInfo[] {
  const infos = new Map<string, ToolInfo>();
  const add = (path: string, kind: UseKind, exists: boolean): ToolInfo => {
    const found = infos.get(path);
    if (found) return found;
    const parts = path.split('/');
    const info: ToolInfo = { path, name: parts[parts.length - 1], folder: parts.slice(0, -1).join('/'), kind, exists, usedBy: [], usedByTools: [], uses: [] };
    infos.set(path, info);
    return info;
  };
  for (const f of everyFile(inv)) {
    for (const u of f.uses) {
      const info = add(u.path, u.kind, u.exists);
      if (u.via === null) {
        if (!info.usedBy.includes(f)) info.usedBy.push(f);
      } else {
        if (!info.usedByTools.includes(u.via)) info.usedByTools.push(u.via);
        const script = infos.get(u.via);
        if (script && !script.uses.includes(u.path)) script.uses.push(u.path);
      }
    }
  }
  return [...infos.values()].sort(byPath);
}

export const USE_WHAT: Record<UseKind, string> = {
  script: 'A script that a skill or instruction file tells Claude to run.',
  data: 'A data file that a script or skill reads.',
};

export const USE_LABEL: Record<UseKind, string> = { script: 'Script', data: 'Data file' };

export const USE_ICON: Record<UseKind, IconName> = { script: 'code', data: 'file' };

export function toolTree(home: string, infos: ToolInfo[]): TreeFolder {
  const folders = new Map<string, ToolInfo[]>();
  for (const info of infos) folders.set(info.folder, [...(folders.get(info.folder) ?? []), info]);
  const children: TreeFolder[] = [...folders.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([folder, tools]) => ({
    type: 'folder',
    id: toolId(folder),
    name: displayPath(home, folder),
    path: null,
    icon: 'folder',
    blurb: `${tools.length} ${tools.length === 1 ? 'tool' : 'tools'} in this folder.`,
    project: null,
    children: [...tools].sort(byPath).map<TreeTool>(t => ({ type: 'tool', id: toolId(t.path), name: t.name, tool: t })),
    counts: {},
    alwaysLoaded: 0,
    fileCount: tools.length,
  }));
  return {
    type: 'folder',
    id: 'tools',
    name: 'Tools',
    path: null,
    icon: 'cog',
    blurb: 'Scripts and data files that skills, instructions and memories point to.',
    project: null,
    children,
    counts: {},
    alwaysLoaded: 0,
    fileCount: infos.length,
  };
}

export function indexTree(roots: TreeFolder[]): { nodes: Map<string, TreeNode>; ancestors: Map<string, string[]> } {
  const nodes = new Map<string, TreeNode>();
  const ancestors = new Map<string, string[]>();
  const walk = (node: TreeNode, above: string[]) => {
    nodes.set(node.id, node);
    ancestors.set(node.id, above);
    if (node.type === 'folder') node.children.forEach(c => walk(c, [...above, node.id]));
  };
  roots.forEach(r => walk(r, []));
  return { nodes, ancestors };
}
