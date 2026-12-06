import { describe, expect, it } from 'vitest';
import type { ConfigFile, Inventory, Project } from '../types';
import { arrowPath, assignBands, filterBands, hookRows, loadMeter, sessionFor, settingsPaths, startFolders } from '../layers';

const home = '/Users/a';

function file(path: string, over: Partial<ConfigFile> = {}): ConfigFile {
  const isSkill = path.endsWith('/SKILL.md');
  const parts = path.split('/');
  return {
    path,
    name: isSkill ? parts[parts.length - 2] : parts[parts.length - 1],
    tool: 'claude',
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
    mirroredFrom: null,
    addedBy: null,
    references: [],
    uses: [],
    ...over,
  };
}

function project(root: string, files: ConfigFile[], over: Partial<Project> = {}): Project {
  return {
    root,
    name: root.split('/').pop() ?? root,
    exists: true,
    memorySlug: null,
    files,
    claudeSession: { tokens: 0, items: [] },
    cursorSession: { tokens: 0, items: [] },
    agentsLink: 'noClaudeMd',
    mirror: [],
    usesCursor: false,
    worktreeOf: null,
    ...over,
  };
}

const globalMd = file(`${home}/.claude/CLAUDE.md`, { tokens: 100 });
const globalSettings = file(`${home}/.claude/settings.json`, { kind: 'settings', loading: 'config', tokens: 50 });
const globalSkill = file(`${home}/.claude/skills/wand/SKILL.md`, { tokens: 300 });
const globalDoc = file(`${home}/.claude/docs/notes.md`, { kind: 'reference', loading: 'onDemand', tokens: 80 });
const codeMd = file(`${home}/code/CLAUDE.md`, { tokens: 40 });
const shopMd = file(`${home}/code/shop/CLAUDE.md`, { tokens: 200 });
const shopAgents = file(`${home}/code/shop/AGENTS.md`, { tool: 'shared', loading: 'skipped', tokens: 200 });
const shopStyle = file(`${home}/code/shop/.claude/rules/style.md`, { kind: 'rule', tokens: 20 });
const shopForms = file(`${home}/code/shop/.claude/rules/forms.md`, { kind: 'rule', loading: 'scoped', tokens: 25 });
const shopSkill = file(`${home}/code/shop/.claude/skills/checkout/SKILL.md`, { tokens: 90 });
const shopDoc = file(`${home}/code/shop/docs/arch.md`, { kind: 'reference', loading: 'onDemand', tokens: 60 });
const shopIndex = file(`${home}/.claude/projects/-Users-a-code-shop/memory/MEMORY.md`, { kind: 'memoryIndex', tokens: 15 });
const shopMemory = file(`${home}/.claude/projects/-Users-a-code-shop/memory/feedback_totals.md`, { kind: 'memory', loading: 'onDemand', tokens: 12 });
const shopSettings = file(`${home}/code/shop/.claude/settings.json`, { kind: 'settings', loading: 'config', tokens: 10 });
const shopCursorRule = file(`${home}/code/shop/.cursor/rules/offline.mdc`, { tool: 'cursor', kind: 'rule', loading: 'scoped', tokens: 7 });
const shopCursorJunk = file(`${home}/code/shop/.cursor/rules/old.md`, { tool: 'cursor', kind: 'rule', loading: 'ignored', tokens: 3 });
const profileSettings = file(`${home}/.claude-review/settings.json`, { kind: 'settings', loading: 'config', tokens: 5 });

const shopSession = {
  tokens: 100 + 40 + 200 + 20 + 15 + 4 + 5,
  items: [
    { path: globalMd.path, label: '~/.claude/CLAUDE.md', tokens: 100 },
    { path: codeMd.path, label: '~/code/CLAUDE.md', tokens: 40 },
    { path: shopMd.path, label: '~/code/shop/CLAUDE.md', tokens: 200 },
    { path: shopStyle.path, label: '~/code/shop/.claude/rules/style.md', tokens: 20 },
    { path: shopIndex.path, label: 'first 200 lines of ~/.claude/projects/-Users-a-code-shop/memory/MEMORY.md', tokens: 15 },
    { path: globalSkill.path, label: 'skill listing: ~/.claude/skills/wand/SKILL.md', tokens: 4 },
    { path: shopSkill.path, label: 'skill listing: ~/code/shop/.claude/skills/checkout/SKILL.md', tokens: 5 },
  ],
};

const code = project(`${home}/code`, [codeMd], {
  claudeSession: { tokens: 144, items: [shopSession.items[0], shopSession.items[1], shopSession.items[5]] },
});
const shop = project(`${home}/code/shop`, [shopMd, shopAgents, shopStyle, shopForms, shopSkill, shopDoc, shopIndex, shopMemory, shopSettings, shopCursorRule, shopCursorJunk], {
  memorySlug: '-Users-a-code-shop',
  claudeSession: shopSession,
  cursorSession: { tokens: 200, items: [{ path: shopAgents.path, label: '~/code/shop/AGENTS.md', tokens: 200 }] },
  usesCursor: true,
});
const gone = project(`${home}/old`, [], { exists: false });

const inv: Inventory = {
  home,
  contextWindow: 200000,
  claudeGlobal: [globalMd, globalSettings, globalSkill, globalDoc],
  cursorGlobal: [],
  projects: [shop, gone, code],
  profiles: [{ root: `${home}/.claude-review`, name: '~/.claude-review', files: [profileSettings], links: [] }],
  hasUserMcpConfig: false,
  plugins: [],
  gitUser: null,
};

const bands = assignBands(inv, shop.root, 'claude', []);
const band = (id: string) => bands.find(b => b.id === id)!;
const paths = (id: string) => band(id).groups.flatMap(g => g.items.map(i => i.path));

describe('startFolders', () => {
  it('offers home first, then every existing project by path', () => {
    expect(startFolders(inv).map(f => f.label)).toEqual(['~', '~/code', '~/code/shop']);
    expect(startFolders(inv)[0].project).toBeNull();
    expect(startFolders(inv)[2].project).toBe(shop);
  });
});

describe('sessionFor', () => {
  it('uses the project session Hippo already computed', () => {
    expect(sessionFor(inv, shop.root, 'claude')).toBe(shopSession);
    expect(sessionFor(inv, shop.root, 'cursor')).toBe(shop.cursorSession);
  });

  it('builds a home session from the global files that always load, with the skill listings Hippo measured', () => {
    const s = sessionFor(inv, home, 'claude');
    expect(s.items.map(i => i.path)).toEqual([globalMd.path, globalSkill.path]);
    expect(s.tokens).toBe(104);
  });

  it('has nothing in files for a Cursor session started at home', () => {
    expect(sessionFor(inv, home, 'cursor')).toEqual({ tokens: 0, items: [] });
  });
});

describe('assignBands', () => {
  it('lists the five bands in load order', () => {
    expect(bands.map(b => b.id)).toEqual(['always', 'project', 'demand', 'event', 'never']);
  });

  it('puts global files that load everywhere in Always, settings included as config', () => {
    expect(paths('always')).toEqual([globalMd.path, globalSettings.path, globalSkill.path]);
    expect(band('always').groups.map(g => g.title)).toEqual(['Instructions', 'Settings (read as config)', 'Skill descriptions, one line each']);
    expect(band('always').count).toBe(3);
  });

  it('puts what the chosen folder adds in Per project, from the session Hippo computed', () => {
    expect(band('project').groups.map(g => [g.title, g.items.map(i => i.name)])).toEqual([
      ['CLAUDE.md chain, home down to this folder', ['CLAUDE.md', 'CLAUDE.md']],
      ['Rules without paths', ['style.md']],
      ['Memory index (first 200 lines)', ['MEMORY.md']],
      ['Project settings (read as config)', ['settings.json']],
      ['Project skill descriptions', ['checkout']],
    ]);
    expect(band('project').groups[0].items.map(i => i.tokens)).toEqual([40, 200]);
  });

  it('puts scoped rules, memory files, reference docs and skill bodies in On demand', () => {
    expect(band('demand').groups.map(g => [g.title, g.items.map(i => i.name)])).toEqual([
      ['Skill bodies', ['wand', 'checkout']],
      ['Memory files for this project', ['feedback_totals.md']],
      ['Rules scoped with paths', ['forms.md']],
      ['Reference docs', ['notes.md', 'arch.md']],
    ]);
  });

  it('puts files Claude skips or ignores, and other profiles, in Never', () => {
    expect(band('never').groups.map(g => [g.title, g.items.map(i => i.name)])).toEqual([
      ['Skipped by Claude', ['AGENTS.md']],
      ['Other profiles', ['settings.json']],
    ]);
    expect(band('never').groups[0].items[0].note).toBe(shopAgents.loadingNote || null);
  });

  it('leaves Cursor-only files out of the Claude bands and the other way round', () => {
    expect(paths('demand')).not.toContain(shopCursorRule.path);
    expect(paths('never')).not.toContain(shopCursorJunk.path);
    const cursor = assignBands(inv, shop.root, 'cursor', []);
    const cursorPaths = (id: string) => cursor.find(b => b.id === id)!.groups.flatMap(g => g.items.map(i => i.path));
    expect(cursorPaths('project')).toEqual([shopAgents.path]);
    expect(cursorPaths('demand')).toEqual([shopCursorRule.path]);
    expect(cursorPaths('never')).toEqual([shopCursorJunk.path]);
    expect(cursorPaths('always')).toEqual([]);
  });

  it('puts an always file Hippo does not count for this folder in On demand with a note', () => {
    const parentRule = file(`${home}/code/.claude/rules/team.md`, { kind: 'rule', tokens: 9 });
    const withRule: Inventory = { ...inv, projects: [shop, { ...code, files: [codeMd, parentRule] }] };
    const demand = assignBands(withRule, shop.root, 'claude', []).find(b => b.id === 'demand')!;
    const group = demand.groups.find(g => g.items.some(i => i.path === parentRule.path))!;
    expect(group.title).toBe('Not counted for this folder');
    expect(group.note).toMatch(/Hippo/);
  });

  it('shows hooks in On events and says when there are none', () => {
    expect(band('event').count).toBe(0);
    expect(band('event').groups).toEqual([]);
    const withHooks = assignBands(inv, shop.root, 'claude', [{ event: 'PostToolUse', matcher: 'Edit|Write', command: 'npm run lint', from: globalSettings.path }]);
    expect(withHooks.find(b => b.id === 'event')!.count).toBe(1);
  });

  it('says what loads from home: only the Always band', () => {
    const atHome = assignBands(inv, home, 'claude', []);
    expect(atHome.find(b => b.id === 'project')!.groups).toEqual([]);
    expect(atHome.find(b => b.id === 'always')!.count).toBe(3);
    expect(atHome.find(b => b.id === 'demand')!.groups.map(g => g.title)).toEqual(['Skill bodies', 'Reference docs']);
  });

  it('lists an item once even when the session repeats its path', () => {
    const doubled = { ...shopSession, items: [...shopSession.items, shopSession.items[2]] };
    const twice = assignBands({ ...inv, projects: [{ ...shop, claudeSession: doubled }, code] }, shop.root, 'claude', []);
    expect(twice.find(b => b.id === 'project')!.groups[0].items).toHaveLength(2);
  });
});

describe('filterBands', () => {
  it('keeps only matching items, drops empty groups and recounts', () => {
    const only = filterBands(bands, id => id === shopForms.path);
    expect(only.find(b => b.id === 'demand')!.groups.map(g => g.title)).toEqual(['Rules scoped with paths']);
    expect(only.find(b => b.id === 'demand')!.count).toBe(1);
    expect(only.find(b => b.id === 'always')!.groups).toEqual([]);
    expect(only.find(b => b.id === 'always')!.count).toBe(0);
  });

  it('keeps hooks when there is no filter', () => {
    const hooked = assignBands(inv, shop.root, 'claude', [{ event: 'Stop', matcher: '', command: 'say hi', from: globalSettings.path }]);
    expect(filterBands(hooked, () => true).find(b => b.id === 'event')!.count).toBe(1);
  });
});

describe('loadMeter', () => {
  it('splits the session tokens into always and per project', () => {
    expect(loadMeter(inv, shop.root, 'claude')).toEqual({ always: 104, project: 280, total: 384, contextWindow: 200000 });
  });

  it('is all always from home', () => {
    expect(loadMeter(inv, home, 'claude')).toEqual({ always: 104, project: 0, total: 104, contextWindow: 200000 });
  });
});

describe('settingsPaths', () => {
  it('reads global settings plus the chosen project\'s own, never a profile\'s', () => {
    expect(settingsPaths(inv, shop.root)).toEqual([globalSettings.path, shopSettings.path]);
    expect(settingsPaths(inv, home)).toEqual([globalSettings.path]);
  });
});

describe('hookRows', () => {
  it('flattens hooks from each settings file into event, matcher, command and source', () => {
    const text = JSON.stringify({ hooks: { PostToolUse: [{ matcher: 'Edit|Write', hooks: [{ type: 'command', command: 'npm run lint' }, { type: 'command', command: 'echo done' }] }], Stop: [{ hooks: [{ type: 'command', command: 'say hi' }] }] } });
    expect(hookRows([{ path: globalSettings.path, text }, { path: shopSettings.path, text: '{' }])).toEqual([
      { event: 'PostToolUse', matcher: 'Edit|Write', command: 'npm run lint', from: globalSettings.path },
      { event: 'PostToolUse', matcher: 'Edit|Write', command: 'echo done', from: globalSettings.path },
      { event: 'Stop', matcher: '', command: 'say hi', from: globalSettings.path },
    ]);
  });
});

describe('arrowPath', () => {
  it('leaves from the right edge when the target is to the right, and the left edge otherwise', () => {
    const a = { x: 0, y: 0, w: 100, h: 20 };
    const b = { x: 300, y: 100, w: 100, h: 20 };
    expect(arrowPath(a, b)).toBe('M100,10 C200,10 200,110 300,110');
    expect(arrowPath(b, a)).toBe('M300,110 C200,110 200,10 100,10');
  });

  it('loops out the left side when both are in the same column', () => {
    const a = { x: 0, y: 0, w: 100, h: 20 };
    const b = { x: 4, y: 120, w: 100, h: 20 };
    expect(arrowPath(a, b)).toBe('M0,10 C-38,10 -34,130 4,130');
  });
});

describe('assignBands with agents, commands, workflows, output styles and MCP', () => {
  const agent = file(`${home}/.claude/agents/reviewer.md`, { kind: 'agent', loading: 'onDemand', tokens: 20 });
  const command = file(`${home}/code/shop/.claude/commands/standup.md`, { kind: 'command', loading: 'onDemand', tokens: 8 });
  const workflow = file(`${home}/.claude/workflows/nightly.js`, { kind: 'workflow', loading: 'onDemand', tokens: 50 });
  const style = file(`${home}/.claude/output-styles/terse.md`, { kind: 'outputStyle', loading: 'config', tokens: 9 });
  const mcp = file(`${home}/code/shop/.mcp.json`, { kind: 'mcp', loading: 'config', tokens: 30 });
  const shopExt = project(`${home}/code/shop`, [shopMd, command, mcp], { claudeSession: { tokens: 300, items: [{ path: globalMd.path, label: '~/.claude/CLAUDE.md', tokens: 100 }, { path: shopMd.path, label: '~/code/shop/CLAUDE.md', tokens: 200 }] } });
  const ext: Inventory = { ...inv, claudeGlobal: [globalMd, agent, workflow, style], projects: [shopExt] };
  const extBands = assignBands(ext, shopExt.root, 'claude', []);
  const titles = (id: string) => extBands.find(b => b.id === id)?.groups.map(g => [g.title, g.items.map(i => i.name)]);

  it('puts output styles and MCP servers in Always as config', () => {
    expect(titles('always')).toEqual([
      ['Instructions', ['CLAUDE.md']],
      ['Output styles (the active one is read at startup)', ['terse.md']],
      ['MCP servers (read as config)', ['.mcp.json']],
    ]);
  });

  it('puts subagents, commands and workflows in On demand', () => {
    expect(titles('demand')).toEqual([
      ['Subagents', ['reviewer.md']],
      ['Slash commands', ['standup.md']],
      ['Workflows', ['nightly.js']],
    ]);
  });
});
