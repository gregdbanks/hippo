import { describe, expect, it } from 'vitest';
import type { ConfigFile, InstalledPlugin, Inventory, MapOverrides, Project } from '../types';
import {
  CATEGORIES,
  MAP_VIEWS,
  NO_OVERRIDES,
  ORIGIN_LABEL,
  buildTree,
  categoriesWith,
  categorize,
  customLabels,
  fileSource,
  flip,
  folderIds,
  indexTree,
  isOwn,
  matchesSource,
  ownerOf,
  openFolders,
  pluginCard,
  readMapView,
  skillTree,
  skillInfos,
  skillOrigin,
  skillsByCategory,
  sourceLabels,
  sourcesByPath,
  toolId,
  toolInfos,
  toolTree,
  visibleIds,
  writeMapView,
  type TreeFolder,
  type TreeNode,
} from '../configmap';

const home = '/Users/a';

function file(path: string, over: Partial<ConfigFile> = {}): ConfigFile {
  const isSkill = path.endsWith('/SKILL.md');
  const parts = path.split('/');
  return {
    path,
    name: isSkill ? parts[parts.length - 2] : parts[parts.length - 1],
    kind: isSkill ? 'skill' : 'instructions',
    loading: isSkill ? 'onDemand' : 'always',
    loadingNote: '',
    description: '',
    lines: 10,
    bytes: 100,
    tokens: 30,
    modified: '',
    budgets: [],
    issues: [],
    linkTarget: null,
    declaredCalls: null, addedBy: null,
    references: [],
    uses: [],
    ...over,
  };
}

function project(root: string, files: ConfigFile[], over: Partial<Project> = {}): Project {
  return {
    root,
    name: root,
    exists: true,
    memorySlug: null,
    files,
    claudeSession: { tokens: 0, items: [] },
    worktreeOf: null,
    ...over,
  };
}

function inventory(over: Partial<Inventory> = {}): Inventory {
  return { home, contextWindow: 200000, claudeGlobal: [], projects: [], profiles: [], hasUserMcpConfig: false, plugins: [], gitUser: null, ...over };
}

const skillRef = (path: string) => ({ label: path.split('/').slice(-2)[0], path, kind: 'skill' as const });

describe('categorize', () => {
  it('places a skill by keywords in its name', () => {
    expect(categorize('pr-launcher', '')).toBe('ship');
    expect(categorize('smoke-tests', '')).toBe('verify');
    expect(categorize('theme-painter', '')).toBe('design');
    expect(categorize('api-scaffold', '')).toBe('build');
    expect(categorize('memo-writer', '')).toBe('write');
    expect(categorize('browser-pilot', '')).toBe('tools');
  });

  it('falls back to the description, then to other', () => {
    expect(categorize('wand', 'Run the end to end tests in the browser')).toBe('verify');
    expect(categorize('zebra', 'Feeds the zebra')).toBe('other');
  });

  it('prefers the name over the description and tests over tools', () => {
    expect(categorize('browser-tests', 'Use when drafting a message')).toBe('verify');
    expect(categorize('tests-in-browser', '')).toBe('verify');
  });

  it('lists seven categories ending with other', () => {
    expect(CATEGORIES.map(c => c.id)).toEqual(['ship', 'verify', 'design', 'build', 'write', 'tools', 'other']);
  });

  it('lets a local override move a skill, including to a custom category', () => {
    const overrides: MapOverrides = { ...NO_OVERRIDES, skills: { zebra: 'design', wand: 'ops', 'pr-launcher': 'nope' }, categories: [{ id: 'ops', label: 'Ops', icon: 'cog' }] };
    expect(categorize('zebra', '', overrides)).toBe('design');
    expect(categorize('wand', '', overrides)).toBe('ops');
    expect(categorize('pr-launcher', '', overrides)).toBe('ship');
    expect(categoriesWith(overrides).map(c => c.id)).toEqual(['ship', 'verify', 'design', 'build', 'write', 'tools', 'ops', 'other']);
  });
});

describe('skillOrigin', () => {
  it('tells personal, synced, plugin and project skills apart', () => {
    expect(skillOrigin(home, `${home}/.claude/skills/wand/SKILL.md`)).toEqual({ origin: 'personal', plugin: null });
    expect(skillOrigin(home, `${home}/.claude/skills/synced/abc_def/wand/SKILL.md`)).toEqual({ origin: 'synced', plugin: null });
    expect(skillOrigin(home, `${home}/.claude/plugins/cache/official/paint/2.0.0/skills/brush/SKILL.md`)).toEqual({ origin: 'plugin', plugin: 'paint' });
    expect(skillOrigin(home, `${home}/code/shop/.claude/skills/wand/SKILL.md`)).toEqual({ origin: 'project', plugin: null });
  });
});

describe('skillInfos', () => {
  const launcher = `${home}/.claude/skills/pr-launcher/SKILL.md`;
  const smoke = `${home}/.claude/skills/smoke-tests/SKILL.md`;
  const shopSkill = `${home}/code/shop/.claude/skills/shop-tests/SKILL.md`;
  const copySkill = `${home}/code/shop-pr1/.claude/skills/shop-tests/SKILL.md`;
  const inv = inventory({
    claudeGlobal: [
      file(`${home}/.claude/CLAUDE.md`, { references: [skillRef(launcher)] }),
      file(`${home}/.claude/rules/style.md`, { kind: 'rule', references: [skillRef(smoke)] }),
      file(launcher, { references: [skillRef(smoke)] }),
      file(smoke),
    ],
    projects: [
      project(`${home}/code/shop`, [file(shopSkill)]),
      project(`${home}/code/shop-pr1`, [file(copySkill)], { worktreeOf: `${home}/code/shop` }),
    ],
  });
  const infos = skillInfos(inv);
  const by = (path: string) => infos.find(i => i.file.path === path)!;

  it('links what a skill calls and what calls it', () => {
    expect(by(launcher).calls.map(f => f.path)).toEqual([smoke]);
    expect(by(smoke).calledBy.map(f => f.path)).toEqual([launcher]);
    expect(by(smoke).calls).toEqual([]);
  });

  it('lists the instruction and rule files that name a skill as triggers', () => {
    expect(by(launcher).triggers.map(f => f.name)).toEqual(['CLAUDE.md']);
    expect(by(smoke).triggers.map(f => f.name)).toEqual(['style.md']);
  });

  it('marks a skill in a git worktree as a copy of the main repo skill', () => {
    expect(by(copySkill).copyOf).toBe(shopSkill);
    expect(by(shopSkill).copyOf).toBeNull();
    expect(by(launcher).copyOf).toBeNull();
  });

  it('groups skills by category, counting copies separately', () => {
    const groups = skillsByCategory(infos);
    expect(groups.map(g => g.category.id)).toEqual(['ship', 'verify']);
    const verify = groups.find(g => g.category.id === 'verify')!;
    expect(verify.skills.map(s => s.name)).toEqual(['shop-tests', 'shop-tests', 'smoke-tests']);
    expect(verify.count).toBe(2);
  });
});

describe('buildTree', () => {
  const memory = `${home}/.claude/projects/-Users-a-code-shop/memory/MEMORY.md`;
  const inv = inventory({
    claudeGlobal: [
      file(`${home}/.claude/CLAUDE.md`),
      file(`${home}/.claude/skills/wand/SKILL.md`),
      file(`${home}/.claude/skills/synced/abc_def/morning/SKILL.md`),
      file(`${home}/.claude/plugins/cache/official/paint/2.0.0/skills/brush/SKILL.md`),
    ],
    projects: [
      project(`${home}/code/shop`, [file(`${home}/code/shop/CLAUDE.md`), file(memory, { kind: 'memoryIndex' })], { memorySlug: '-Users-a-code-shop' }),
      project(`${home}/code/api`, [file(`${home}/code/api/CLAUDE.md`)]),
      project(`${home}/code/shop-pr1`, [file(`${home}/code/shop-pr1/CLAUDE.md`)], { worktreeOf: `${home}/code/shop` }),
    ],
  });
  const root = buildTree(inv);
  const folder = (node: TreeFolder, name: string): TreeFolder => {
    const hit = node.children.find((c): c is TreeFolder => c.type === 'folder' && c.name === name);
    if (!hit) throw new Error(`no folder ${name} in ${node.name}`);
    return hit;
  };
  const names = (nodes: TreeNode[]) => nodes.map(n => n.name);

  it('starts at home with dot folders first, then projects', () => {
    expect(root.name).toBe('~');
    expect(root.icon).toBe('home');
    expect(names(root.children)).toEqual(['.claude', 'code']);
  });

  it('shows skills as leaves named after their folder, with synced and plugin skills grouped', () => {
    const claude = folder(root, '.claude');
    expect(claude.icon).toBe('gear');
    expect(names(folder(claude, 'skills').children)).toEqual(['synced', 'wand']);
    expect(names(folder(folder(claude, 'skills'), 'synced').children)).toEqual(['morning']);
    const plugins = folder(claude, 'plugins');
    expect(plugins.icon).toBe('puzzle');
    expect(names(folder(plugins, 'paint').children)).toEqual(['brush']);
  });

  it('files memory under a folder named after its project', () => {
    const projects = folder(folder(root, '.claude'), 'projects');
    const mem = folder(projects, 'memory for ~/code/shop');
    expect(mem.icon).toBe('brain');
    expect(names(mem.children)).toEqual(['MEMORY.md']);
  });

  it('picks folder icons from what a folder holds', () => {
    const code = folder(root, 'code');
    expect(code.icon).toBe('briefcase');
    expect(folder(code, 'shop').icon).toBe('code');
    expect(folder(code, 'shop-pr1').icon).toBe('branch');
    expect(folder(code, 'shop').project?.root).toBe(`${home}/code/shop`);
    expect(code.project).toBeNull();
  });

  it('counts files by kind and by always loading, skipping worktree copies', () => {
    expect(root.counts.skill).toBe(3);
    expect(root.counts.instructions).toBe(3);
    expect(root.alwaysLoaded).toBe(4);
    expect(folder(root, 'code').counts.instructions).toBe(2);
    expect(folder(root, 'code').fileCount).toBe(3);
  });

  it('applies local icon and label overrides to folders', () => {
    const overrides: MapOverrides = { ...NO_OVERRIDES, folders: { [`${home}/code`]: { icon: 'rocket', label: 'Work' } } };
    const code = buildTree(inv, overrides).children.find((c): c is TreeFolder => c.type === 'folder' && c.id === '~/code')!;
    expect(code.icon).toBe('rocket');
    expect(code.name).toBe('Work');
  });

  it('shows a second profile folder with its own files and links back to the main profile', () => {
    const review = `${home}/.claude-review`;
    const withProfile = inventory({
      claudeGlobal: inv.claudeGlobal,
      profiles: [{
        root: review,
        name: '~/.claude-review',
        files: [file(`${review}/settings.json`, { kind: 'settings', loading: 'config' })],
        links: [
          { name: 'CLAUDE.md', path: `${review}/CLAUDE.md`, target: `${home}/.claude/CLAUDE.md` },
          { name: 'skills', path: `${review}/skills`, target: `${home}/.claude/skills` },
          { name: 'projects/-Users-a-code-shop/memory', path: `${review}/projects/-Users-a-code-shop/memory`, target: `${home}/.claude/projects/-Users-a-code-shop/memory` },
        ],
      }],
      projects: inv.projects,
    });
    const tree = buildTree(withProfile);
    const profile = folder(tree, '.claude-review');
    expect(profile.icon).toBe('gear');
    expect(profile.children.map(c => `${c.type}:${c.name}`)).toEqual(['folder:projects', 'link:CLAUDE.md', 'file:settings.json', 'link:skills']);
    expect(folder(profile, 'projects').children.map(c => `${c.type}:${c.name}`)).toEqual(['link:memory for ~/code/shop']);
    const links = [...profile.children, ...folder(profile, 'projects').children].filter(c => c.type === 'link');
    expect(links.map(l => (l.type === 'link' ? l.targetId : ''))).toEqual([`${home}/.claude/CLAUDE.md`, '~/.claude/skills', '~/.claude/projects/memory for ~/code/shop']);
    expect(profile.fileCount).toBe(1);
    expect(tree.counts.skill).toBe(3);
  });

  it('filters by name and expands the way down to each match', () => {
    const ids = visibleIds(root, 'brush');
    expect(ids?.has(`${home}/.claude/plugins/cache/official/paint/2.0.0/skills/brush/SKILL.md`)).toBe(true);
    expect(ids?.has(folder(folder(root, '.claude'), 'plugins').id)).toBe(true);
    expect(ids?.has(folder(root, 'code').id)).toBe(false);
    expect(visibleIds(root, '')).toBeNull();
    expect(folderIds(root)).toContain(folder(root, 'code').id);
  });
});

describe('fileSource', () => {
  const wand = file(`${home}/code/shop/.claude/skills/wand/SKILL.md`, { addedBy: { author: 'Mina Okafor', email: 'mina@example.com', repo: 'shop' } });
  const me = { name: 'Theo Lindqvist', email: 'theo@example.com' };
  const ownRule = file(`${home}/code/shop/.claude/rules/forms.md`, { kind: 'rule', addedBy: { author: 'Theo Lindqvist', email: 'other@example.com', repo: 'shop' } });
  const ownSkill = file(`${home}/code/shop/.claude/skills/own/SKILL.md`, { addedBy: { author: 'theo', email: 'theo@example.com', repo: 'shop' } });
  const labelled: MapOverrides = { ...NO_OVERRIDES, sources: { [`${home}/code`]: 'Team kit', [`${home}/code/shop`]: 'Shop crew' }, skillSources: { wand: 'Mina (kit #7)' } };

  it('names the git author when nothing else labels the file', () => {
    expect(fileSource(wand, NO_OVERRIDES, home)).toEqual({ label: 'Mina Okafor', note: 'added by Mina Okafor in shop' });
    expect(fileSource(file(`${home}/.claude/skills/loose/SKILL.md`), NO_OVERRIDES, home)).toBeNull();
  });

  it('prefers a skill label, then the longest whole-folder prefix', () => {
    expect(fileSource(wand, labelled, home)).toEqual({ label: 'Mina (kit #7)', note: 'Mina (kit #7)' });
    expect(fileSource(wand, { ...labelled, skillSources: {} }, home)?.label).toBe('Shop crew');
    expect(fileSource(file(`${home}/code/other/.claude/rules/a.md`, { kind: 'rule' }), labelled, home)?.label).toBe('Team kit');
    expect(fileSource(file(`${home}/codex/.claude/rules/a.md`, { kind: 'rule' }), labelled, home)).toBeNull();
    expect(fileSource(file(`${home}/code/CLAUDE.md`), labelled, home)).toBeNull();
  });

  it('labels plugin and synced skills by default, under any private label', () => {
    const brush = file(`${home}/.claude/plugins/cache/official/paint/2.0.0/skills/brush/SKILL.md`, { addedBy: { author: 'Mina Okafor', email: 'mina@example.com', repo: 'paint' } });
    const morning = file(`${home}/.claude/skills/synced/abc_def/morning/SKILL.md`);
    expect(fileSource(brush, NO_OVERRIDES, home)).toEqual({ label: 'Paint plugin', note: 'from the paint plugin' });
    expect(fileSource(file(`${home}/.claude/plugins/cache/official/color-kit/1.0.0/skills/brush/SKILL.md`), NO_OVERRIDES, home)?.label).toBe('Color Kit plugin');
    expect(fileSource(morning, NO_OVERRIDES, home)).toEqual({ label: 'Anthropic (synced)', note: 'synced from claude.ai' });
    expect(fileSource(brush, { ...NO_OVERRIDES, skillSources: { brush: 'Mina' } }, home)?.label).toBe('Mina');
    expect(fileSource(brush, { ...NO_OVERRIDES, sources: { [`${home}/.claude/plugins/cache/official`]: 'Platform team' } }, home)?.label).toBe('Platform team');
    expect(fileSource(file(`${home}/.claude/skills/loose/SKILL.md`), NO_OVERRIDES, home)).toBeNull();
  });

  it('never names the local git user as a source, by name or by email', () => {
    expect(isOwn(ownRule, me)).toBe(true);
    expect(isOwn(ownSkill, me)).toBe(true);
    expect(isOwn(wand, me)).toBe(false);
    expect(isOwn(ownRule, null)).toBe(false);
    expect(isOwn(file(`${home}/code/shop/.claude/skills/new/SKILL.md`), me)).toBe(false);
    expect(fileSource(ownRule, NO_OVERRIDES, home, me)).toBeNull();
    expect(fileSource(ownSkill, NO_OVERRIDES, home, me)).toBeNull();
    expect(fileSource(ownRule, NO_OVERRIDES, home, null)?.label).toBe('Theo Lindqvist');
    expect(fileSource(wand, NO_OVERRIDES, home, me)?.label).toBe('Mina Okafor');
    expect(fileSource(ownSkill, { ...NO_OVERRIDES, skillSources: { own: 'Shop crew' } }, home, me)?.label).toBe('Shop crew');
    const inv = inventory({ projects: [project(`${home}/code/shop`, [wand, ownRule, ownSkill])], gitUser: me });
    expect([...sourcesByPath(inv, NO_OVERRIDES).keys()]).toEqual([wand.path]);
  });

  it('counts files the local git user added as Mine', () => {
    const own = skillInfos(inventory({ projects: [project(`${home}/code/shop`, [ownSkill])] }))[0];
    expect(matchesSource({ kind: 'mine' }, own, null, true)).toBe(true);
    expect(matchesSource({ kind: 'mine' }, own, null, false)).toBe(false);
    expect(matchesSource({ kind: 'mine' }, undefined, null, true)).toBe(true);
    expect(matchesSource({ kind: 'mine' }, own, { label: 'Shop crew', note: '' }, true)).toBe(false);
  });

  it('shows personal skills as Mine', () => {
    expect(ORIGIN_LABEL.personal).toBe('Mine');
    expect(ORIGIN_LABEL.synced).toBe('synced');
  });

  it('lists distinct labels for chips and suggestions', () => {
    const sources = new Map([[wand.path, fileSource(wand, labelled, home)!], ['x', { label: 'Team kit', note: '' }], ['y', { label: 'Team kit', note: '' }]]);
    expect(sourceLabels(sources)).toEqual(['Mina (kit #7)', 'Team kit']);
    expect(customLabels(labelled)).toEqual(['Mina (kit #7)', 'Shop crew', 'Team kit']);
  });

  it('matches files against the source filter', () => {
    const mine = skillInfos(inventory({ claudeGlobal: [file(`${home}/.claude/skills/loose/SKILL.md`)] }))[0];
    const shared = skillInfos(inventory({ projects: [project(`${home}/code/shop`, [wand])] }))[0];
    expect(matchesSource({ kind: 'all' }, shared, fileSource(wand, NO_OVERRIDES, home))).toBe(true);
    expect(matchesSource({ kind: 'mine' }, mine, null)).toBe(true);
    expect(matchesSource({ kind: 'mine' }, shared, fileSource(wand, NO_OVERRIDES, home))).toBe(false);
    expect(matchesSource({ kind: 'mine' }, undefined, null)).toBe(false);
    expect(matchesSource({ kind: 'label', label: 'Mina Okafor' }, shared, fileSource(wand, NO_OVERRIDES, home))).toBe(true);
    expect(matchesSource({ kind: 'label', label: 'Team kit' }, shared, fileSource(wand, NO_OVERRIDES, home))).toBe(false);
  });

  it('narrows the visible tree to files a predicate keeps', () => {
    const inv = inventory({ claudeGlobal: [file(`${home}/.claude/CLAUDE.md`), file(`${home}/.claude/skills/loose/SKILL.md`)], projects: [project(`${home}/code/shop`, [wand])] });
    const root = buildTree(inv);
    const ids = visibleIds(root, '', node => node.type === 'file' && node.file.path === wand.path);
    expect(ids?.has(wand.path)).toBe(true);
    expect(ids?.has(`${home}/.claude/CLAUDE.md`)).toBe(false);
    expect(ids?.has(`${home}/.claude/skills/loose/SKILL.md`)).toBe(false);
    expect(ids?.has(root.id)).toBe(true);
  });
});

describe('pluginCard', () => {
  const root = `${home}/.claude/plugins/cache/official/paint/2.0.0`;
  const paint: InstalledPlugin = { id: 'paint@official', installPath: root, version: '2.0.0', installedAt: '2026-11-02T10:00:00.000Z', scope: 'user' };
  const inv = inventory({
    claudeGlobal: [file(`${root}/skills/brush/SKILL.md`), file(`${root}/skills/roller/SKILL.md`), file(`${home}/.claude/skills/loose/SKILL.md`)],
    plugins: [paint, { id: 'bare@official', installPath: '/nowhere', version: null, installedAt: null, scope: null }],
  });
  const infos = skillInfos(inv);

  it('describes the plugin a skill came from and how many skills it brings', () => {
    expect(pluginCard(inv, infos, infos[0])).toEqual({ name: 'Paint plugin', marketplace: 'official', version: '2.0.0', installedAt: '2026-11-02T10:00:00.000Z', scope: 'user', skills: 2 });
  });

  it('is null for skills outside an installed plugin', () => {
    expect(pluginCard(inv, infos, infos[2])).toBeNull();
    expect(pluginCard(inventory({ claudeGlobal: inv.claudeGlobal }), infos, infos[0])).toBeNull();
  });
});

describe('skillTree and indexTree', () => {
  const smoke = `${home}/.claude/skills/smoke-tests/SKILL.md`;
  const inv = inventory({ claudeGlobal: [file(smoke), file(`${home}/.claude/skills/zebra/SKILL.md`)] });
  const skills = skillTree(skillsByCategory(skillInfos(inv)));

  it('builds a tree of categories holding skill leaves', () => {
    expect(skills.id).toBe('skills');
    expect(skills.children.map(c => c.name)).toEqual(['Test and verify', 'Other']);
    const verify = skills.children[0];
    expect(verify.type === 'folder' && verify.icon).toBe('flask');
    expect(verify.type === 'folder' && verify.children.map(c => c.id)).toEqual([`skills/verify/${smoke}`]);
    expect(verify.type === 'folder' && verify.counts.skill).toBe(1);
    expect(skills.fileCount).toBe(2);
  });

  it('indexes every node with the ids above it', () => {
    const { nodes, ancestors } = indexTree([buildTree(inv), skills]);
    expect(nodes.get(smoke)?.type).toBe('file');
    expect(ancestors.get(smoke)).toEqual(['~', '~/.claude', '~/.claude/skills']);
    expect(ancestors.get(`skills/verify/${smoke}`)).toEqual(['skills', 'skills/verify']);
  });
});

describe('toolInfos and toolTree', () => {
  const lint = `${home}/notes-tools/lint_notes.py`;
  const rules = `${home}/notes-tools/lint-rules.json`;
  const publish = `${home}/bin/publish.sh`;
  const skill = `${home}/.claude/skills/notes/SKILL.md`;
  const use = (path: string, over: Partial<ConfigFile['uses'][number]> = {}) => ({ path, exists: true, kind: 'script' as const, via: null, ...over });
  const inv = inventory({
    claudeGlobal: [
      file(`${home}/.claude/CLAUDE.md`, { uses: [use(lint), use(rules, { kind: 'data', via: lint })] }),
      file(skill, { uses: [use(lint), use(publish, { exists: false }), use(rules, { kind: 'data', via: lint })] }),
    ],
  });
  const infos = toolInfos(inv);
  const by = (path: string) => infos.find(i => i.path === path)!;

  it('lists each tool once with who uses it directly and what it reaches through scripts', () => {
    expect(infos.map(i => i.path)).toEqual([publish, rules, lint]);
    expect(by(lint)).toMatchObject({ name: 'lint_notes.py', folder: `${home}/notes-tools`, kind: 'script', exists: true, uses: [rules], usedByTools: [] });
    expect(by(lint).usedBy.map(f => f.path)).toEqual([`${home}/.claude/CLAUDE.md`, skill]);
    expect(by(rules)).toMatchObject({ kind: 'data', usedBy: [], usedByTools: [lint], uses: [] });
    expect(by(publish)).toMatchObject({ exists: false, usedByTools: [], uses: [] });
    expect(by(publish).usedBy.map(f => f.path)).toEqual([skill]);
  });

  it('groups tools by folder under a Tools root using the same ids as the radial wheel', () => {
    const tree = toolTree(home, infos);
    expect(tree.id).toBe('tools');
    expect(tree.fileCount).toBe(3);
    expect(tree.children.map(c => c.name)).toEqual(['~/bin', '~/notes-tools']);
    const folder = tree.children[1];
    expect(folder.type === 'folder' && folder.children.map(c => c.id)).toEqual([toolId(rules), toolId(lint)]);
    expect(folder.type === 'folder' && folder.children[0]).toMatchObject({ type: 'tool', name: 'lint-rules.json' });
    expect(toolTree(home, []).children).toEqual([]);
  });

  it('keeps a tool visible when its name or one of its users passes the filter', () => {
    const tree = toolTree(home, infos);
    expect(visibleIds(tree, 'rules')).toEqual(new Set(['tools', `tools/${home}/notes-tools`, toolId(rules)]));
    const onlySkillUsers = visibleIds(tree, '', node => node.type === 'tool' && node.tool.usedBy.some(f => f.path === skill));
    expect(onlySkillUsers).toEqual(new Set(['tools', `tools/${home}/bin`, toolId(publish), `tools/${home}/notes-tools`, toolId(lint)]));
  });
});

describe('map view preference', () => {
  it('remembers the view and survives broken storage', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(readMapView(storage)).toBe('tree');
    writeMapView(storage, 'radial');
    expect(readMapView(storage)).toBe('radial');
    store.set('hippo-map-view', 'bogus');
    expect(readMapView(storage)).toBe('tree');
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(readMapView(broken)).toBe('tree');
    expect(() => writeMapView(broken, 'tree')).not.toThrow();
  });

  it('has every view ready', () => {
    expect(MAP_VIEWS.filter(v => v.ready).map(v => v.id)).toEqual(['tree', 'radial', 'layers', 'constellation']);
  });
});

describe('openFolders', () => {
  const open = new Set(['~', '~/.claude']);
  const visible = new Set(['~', '~/.claude', '~/.claude/skills', 'skills']);

  it('is the expanded set when nothing is filtered', () => {
    expect(openFolders(open, null, new Set())).toBe(open);
    expect(openFolders(open, null, new Set(['~']))).toBe(open);
  });

  it('opens every folder on the way to a match while filtering, minus the ones the user closed', () => {
    expect([...openFolders(open, visible, new Set())]).toEqual([...visible]);
    expect([...openFolders(open, visible, new Set(['~', '~/code']))]).toEqual(['~/.claude', '~/.claude/skills', 'skills']);
  });

  it('flips one id in a set without touching the original', () => {
    const next = flip(open, '~');
    expect([...next]).toEqual(['~/.claude']);
    expect([...flip(next, '~')].sort()).toEqual(['~', '~/.claude']);
    expect(open.has('~')).toBe(true);
  });
});

describe('ownerOf', () => {
  const me = { name: 'Theo Lindqvist', email: 'theo@example.com' };
  const teamRule = file(`${home}/.claude/rules/team/forms.md`, { kind: 'rule', addedBy: { author: 'Mina Okafor', email: 'mina@example.com', repo: 'team' } });
  const ownRule = file(`${home}/.claude/rules/team/mine.md`, { kind: 'rule', addedBy: { author: 'Theo Lindqvist', email: 'theo@example.com', repo: 'team' } });

  it('calls a file yours when it sits in your ~/.claude or you added it', () => {
    expect(ownerOf(`${home}/.claude/CLAUDE.md`, file(`${home}/.claude/CLAUDE.md`), NO_OVERRIDES, home, me).mine).toBe(true);
    expect(ownerOf(`${home}/.claude/projects/x/memory/MEMORY.md`, null, NO_OVERRIDES, home, me).mine).toBe(true);
    expect(ownerOf(ownRule.path, ownRule, NO_OVERRIDES, home, me)).toEqual({ mine: true, label: 'yours', note: 'added by you in team' });
  });

  it('names whoever else the file came from, even inside your ~/.claude', () => {
    expect(ownerOf(teamRule.path, teamRule, NO_OVERRIDES, home, me)).toEqual({ mine: false, label: 'Mina Okafor', note: 'added by Mina Okafor in team' });
    expect(ownerOf(teamRule.path, teamRule, { ...NO_OVERRIDES, sources: { [`${home}/.claude/rules/team`]: 'Team kit' } }, home, me).label).toBe('Team kit');
  });

  it('calls project instructions the project\'s', () => {
    expect(ownerOf(`${home}/code/shop/AGENTS.md`, file(`${home}/code/shop/AGENTS.md`), NO_OVERRIDES, home, me)).toEqual({ mine: false, label: 'project', note: 'comes with the project folder' });
  });
});
