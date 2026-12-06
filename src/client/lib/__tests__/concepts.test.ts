import { describe, expect, it } from 'vitest';
import type { ConfigFile, Inventory, Project } from '../types';
import type { HookRow } from '../layers';
import { CONCEPTS, EXPLAINERS, LANGCHAIN_COURSE, LANGCHAIN_TALK, LAYERS, PACKAGING, conceptsIn, hookSettingsPaths, langchainName, mapLink, onThisMac, usedBy } from '../concepts';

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

function project(root: string, files: ConfigFile[]): Project {
  return { root, name: root.split('/').pop() ?? root, exists: true, memorySlug: null, files, claudeSession: { tokens: 0, items: [] }, cursorSession: { tokens: 0, items: [] }, agentsLink: 'noClaudeMd', mirror: [], usesCursor: false, worktreeOf: null };
}

const globalMd = file(`${home}/.claude/CLAUDE.md`);
const globalSettings = file(`${home}/.claude/settings.json`, { kind: 'settings', loading: 'config' });
const rule = file(`${home}/.claude/rules/style.md`, { kind: 'rule' });
const skill = file(`${home}/.claude/skills/wand/SKILL.md`);
const pluginSkillA = file(`${home}/.claude/plugins/cache/shop-tools/storybook/1.0.0/skills/story/SKILL.md`);
const pluginSkillB = file(`${home}/.claude/plugins/cache/shop-tools/storybook/1.0.0/skills/diff/SKILL.md`);
const cursorSkill = file(`${home}/.cursor/skills/deploy/SKILL.md`, { tool: 'cursor' });
const agent = file(`${home}/.claude/agents/reviewer.md`, { kind: 'agent', loading: 'onDemand' });
const style = file(`${home}/.claude/output-styles/terse.md`, { kind: 'outputStyle', loading: 'config' });
const shopMd = file(`${home}/code/shop/CLAUDE.md`);
const shopLocal = file(`${home}/code/shop/CLAUDE.local.md`);
const shopAgents = file(`${home}/code/shop/AGENTS.md`, { tool: 'shared', loading: 'skipped' });
const shopSettings = file(`${home}/code/shop/.claude/settings.local.json`, { kind: 'settings', loading: 'config' });
const shopCommand = file(`${home}/code/shop/.claude/commands/standup.md`, { kind: 'command', loading: 'onDemand' });
const shopMcp = file(`${home}/code/shop/.mcp.json`, { kind: 'mcp', loading: 'config' });
const shopIndex = file(`${home}/.claude/projects/-Users-a-code-shop/memory/MEMORY.md`, { kind: 'memoryIndex' });
const shopMemory = file(`${home}/.claude/projects/-Users-a-code-shop/memory/feedback_totals.md`, { kind: 'memory', loading: 'onDemand' });
const profileSettings = file(`${home}/.claude-review/settings.json`, { kind: 'settings', loading: 'config' });

const inv: Inventory = {
  home,
  contextWindow: 200000,
  claudeGlobal: [globalMd, globalSettings, rule, skill, pluginSkillA, pluginSkillB, agent, style],
  cursorGlobal: [cursorSkill],
  projects: [project(`${home}/code/shop`, [shopMd, shopLocal, shopAgents, shopSettings, shopCommand, shopMcp, shopIndex, shopMemory])],
  profiles: [{ root: `${home}/.claude-review`, name: '~/.claude-review', files: [profileSettings], links: [] }],
  hasUserMcpConfig: true,
  plugins: [],
  gitUser: null,
};

const hooks: HookRow[] = [
  { event: 'PostToolUse', matcher: 'Edit|Write', command: 'npm run lint -- --fix', from: globalSettings.path },
  { event: 'Stop', matcher: '', command: 'say done', from: shopSettings.path },
];

const empty: Inventory = { home, contextWindow: 200000, claudeGlobal: [], cursorGlobal: [], projects: [], profiles: [], hasUserMcpConfig: false, plugins: [], gitUser: null };

describe('CONCEPTS', () => {
  it('has one card per concept, each with the five facts', () => {
    expect(CONCEPTS.map(c => c.id)).toEqual(['settings', 'hooks', 'claudeMd', 'agentsMd', 'rules', 'memory', 'outputStyles', 'skills', 'mcp', 'commands', 'subagents', 'workflows', 'agentTeams', 'plugins']);
    for (const c of CONCEPTS) {
      expect(c.title.length).toBeGreaterThan(0);
      expect(c.what.length).toBeGreaterThan(0);
      expect(c.where.length).toBeGreaterThan(0);
      expect(c.when.length).toBeGreaterThan(0);
      expect(c.whoNote.length).toBeGreaterThan(0);
    }
  });

  it('has exactly two explainers, the second pointing at the Layers view', () => {
    expect(EXPLAINERS).toHaveLength(2);
    expect(EXPLAINERS[1].link).toEqual({ label: expect.any(String), to: '/map?view=layers' });
  });
});

describe('LangChain equivalents', () => {
  const byId = new Map(CONCEPTS.map(c => [c.id, c]));

  it('gives every concept a LangChain name or an explicit no direct equivalent, with a note', () => {
    for (const c of CONCEPTS) {
      expect(c.langchain.note.length).toBeGreaterThan(0);
      if (c.langchain.name !== null) expect(c.langchain.name.length).toBeGreaterThan(0);
      expect(`${c.langchain.name ?? ''} ${c.langchain.note}`).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it('maps the core concepts to the documented LangChain terms', () => {
    expect(byId.get('claudeMd')?.langchain.name).toContain('system_prompt');
    expect(byId.get('rules')?.langchain.name).toContain('dynamic_prompt');
    expect(byId.get('hooks')?.langchain.name).toContain('iddleware');
    expect(byId.get('mcp')?.langchain.name).toContain('MCPAdapter');
    expect(byId.get('memory')?.langchain.name).toContain('store');
    expect(byId.get('memory')?.langchain.note).toContain('checkpointer');
    expect(byId.get('subagents')?.langchain.name).toContain('subagent');
    expect(byId.get('workflows')?.langchain.name).toContain('StateGraph');
    expect(byId.get('settings')?.langchain.name).toBeNull();
    expect(byId.get('settings')?.langchain.note).toContain('HumanInTheLoopMiddleware');
  });

  it('labels a missing equivalent for the table', () => {
    expect(langchainName(byId.get('settings')!)).toBe('No direct equivalent');
    expect(langchainName(byId.get('workflows')!)).toBe(byId.get('workflows')!.langchain.name);
  });

  it('has exactly four talking points and a link to the free course', () => {
    expect(LANGCHAIN_TALK.points).toHaveLength(4);
    expect(LANGCHAIN_TALK.points[3]).toContain('thread');
    expect(LANGCHAIN_TALK.points[3]).toContain('supervisor');
    for (const p of LANGCHAIN_TALK.points) expect(p).not.toMatch(/[\u2013\u2014]/);
    expect(LANGCHAIN_COURSE.href).toBe('https://academy.langchain.com/courses/foundation-introduction-to-langchain-python');
    expect(LANGCHAIN_COURSE.note).toContain('1.5 hours');
  });
});

describe('hierarchy', () => {
  it('has five layers ordered 1 to 5, foundation first', () => {
    expect(LAYERS.map(l => l.order)).toEqual([1, 2, 3, 4, 5]);
    expect(LAYERS.map(l => l.id)).toEqual(['settings', 'instructions', 'capabilities', 'workers', 'orchestration']);
    for (const l of LAYERS) expect(l.meaning.length).toBeGreaterThan(0);
  });

  it('puts every concept in exactly one layer or in packaging', () => {
    const placed = [...LAYERS.map(l => l.id), PACKAGING.id].flatMap(id => conceptsIn(id).map(c => c.id));
    expect([...placed].sort()).toEqual(CONCEPTS.map(c => c.id).sort());
    expect(new Set(placed).size).toBe(placed.length);
  });

  it('groups the cards as approved', () => {
    expect(conceptsIn('settings').map(c => c.id)).toEqual(['settings', 'hooks']);
    expect(conceptsIn('instructions').map(c => c.id)).toEqual(['claudeMd', 'agentsMd', 'rules', 'memory', 'outputStyles']);
    expect(conceptsIn('capabilities').map(c => c.id)).toEqual(['skills', 'mcp', 'commands']);
    expect(conceptsIn('workers').map(c => c.id)).toEqual(['subagents']);
    expect(conceptsIn('orchestration').map(c => c.id)).toEqual(['workflows', 'agentTeams']);
    expect(conceptsIn('packaging').map(c => c.id)).toEqual(['plugins']);
  });

  it('points each secondary concept at a primary in the same layer', () => {
    const byId = new Map(CONCEPTS.map(c => [c.id, c]));
    const secondary = CONCEPTS.filter(c => c.primary !== null);
    expect(secondary.map(c => [c.id, c.primary])).toEqual([['agentsMd', 'claudeMd'], ['commands', 'skills']]);
    for (const c of secondary) {
      const p = byId.get(c.primary!);
      expect(p?.layer).toBe(c.layer);
      expect(p?.primary).toBeNull();
      expect(c.secondaryLabel.length).toBeGreaterThan(0);
    }
  });

  it('keeps uses and used by symmetric', () => {
    const byId = new Map(CONCEPTS.map(c => [c.id, c]));
    for (const c of CONCEPTS) {
      for (const u of c.uses) expect(usedBy(u)).toContain(c.id);
      for (const u of usedBy(c.id)) expect(byId.get(u)?.uses).toContain(c.id);
      expect(c.uses).not.toContain(c.id);
    }
  });

  it('links subagents both ways', () => {
    expect(CONCEPTS.find(c => c.id === 'subagents')?.uses).toEqual(['skills', 'mcp', 'claudeMd']);
    expect(usedBy('subagents')).toEqual(['skills', 'workflows', 'agentTeams', 'plugins']);
    expect(CONCEPTS.find(c => c.id === 'plugins')?.uses).toEqual(['skills', 'subagents', 'hooks', 'mcp', 'commands']);
  });

  it('states who wins only where a layer has a rule', () => {
    const wins = Object.fromEntries(LAYERS.map(l => [l.id, l.whoWins]));
    expect(wins.settings).toContain('managed');
    expect(wins.instructions).toContain('AGENTS.md');
    expect(wins.capabilities).toContain('slash command');
    expect(wins.workers).toBeNull();
    expect(wins.orchestration).toBeNull();
  });
});

describe('mapLink', () => {
  it('selects the item in the Map', () => {
    expect(mapLink(`${home}/code/shop/CLAUDE.md`)).toBe('/map?select=%2FUsers%2Fa%2Fcode%2Fshop%2FCLAUDE.md');
  });
});

describe('hookSettingsPaths', () => {
  it('lists every Claude settings file, global and per project, never a profile', () => {
    expect(hookSettingsPaths(inv)).toEqual([globalSettings.path, shopSettings.path]);
  });
});

describe('onThisMac', () => {
  const on = (id: Parameters<typeof onThisMac>[2]) => onThisMac(inv, hooks, id);

  it('counts CLAUDE.md files, CLAUDE.local.md included, and links each example to the Map', () => {
    expect(on('claudeMd')).toEqual({ count: 3, examples: [
      { label: '~/.claude/CLAUDE.md', to: mapLink(globalMd.path) },
      { label: '~/code/shop/CLAUDE.md', to: mapLink(shopMd.path) },
      { label: '~/code/shop/CLAUDE.local.md', to: mapLink(shopLocal.path) },
    ] });
  });

  it('counts AGENTS.md separately', () => {
    expect(on('agentsMd')).toEqual({ count: 1, examples: [{ label: '~/code/shop/AGENTS.md', to: mapLink(shopAgents.path) }] });
  });

  it('counts rules and settings, skipping profile settings', () => {
    expect(on('rules').count).toBe(1);
    expect(on('settings')).toEqual({ count: 2, examples: [
      { label: '~/.claude/settings.json', to: mapLink(globalSettings.path) },
      { label: '~/code/shop/.claude/settings.local.json', to: mapLink(shopSettings.path) },
    ] });
  });

  it('counts Claude skills by /name, not Cursor skills', () => {
    expect(on('skills').count).toBe(3);
    expect(on('skills').examples.map(e => e.label)).toEqual(['/wand', '/story', '/diff']);
  });

  it('labels subagents with @ and commands with /', () => {
    expect(on('subagents')).toEqual({ count: 1, examples: [{ label: '@reviewer', to: mapLink(agent.path) }] });
    expect(on('commands')).toEqual({ count: 1, examples: [{ label: '/standup', to: mapLink(shopCommand.path) }] });
  });

  it('counts hooks from the settings files and links to the editor', () => {
    expect(on('hooks')).toEqual({ count: 2, examples: [
      { label: 'PostToolUse: npm run lint -- --fix', to: `/edit?path=${encodeURIComponent(globalSettings.path)}` },
      { label: 'Stop: say done', to: `/edit?path=${encodeURIComponent(shopSettings.path)}` },
    ] });
  });

  it('counts memory files with the index first', () => {
    expect(on('memory')).toEqual({ count: 2, examples: [
      { label: '~/.claude/projects/-Users-a-code-shop/memory/MEMORY.md', to: mapLink(shopIndex.path) },
      { label: '~/.claude/projects/-Users-a-code-shop/memory/feedback_totals.md', to: mapLink(shopMemory.path) },
    ] });
  });

  it('counts output styles and workflows', () => {
    expect(on('outputStyles').count).toBe(1);
    expect(on('workflows')).toEqual({ count: 0, examples: [] });
  });

  it('counts each installed plugin once and links to its folder in the Map', () => {
    expect(on('plugins')).toEqual({ count: 1, examples: [{ label: 'storybook', to: mapLink('~/.claude/plugins/storybook') }] });
  });

  it('counts project .mcp.json files plus the user config, which has no link', () => {
    expect(on('mcp')).toEqual({ count: 2, examples: [
      { label: '~/code/shop/.mcp.json', to: mapLink(shopMcp.path) },
      { label: '~/.claude.json (user scope, not read by Hippo)', to: null },
    ] });
  });

  it('caps examples at three', () => {
    const many = { ...inv, claudeGlobal: [globalMd, file(`${home}/a/CLAUDE.md`), file(`${home}/b/CLAUDE.md`), file(`${home}/c/CLAUDE.md`)] };
    expect(onThisMac(many, [], 'claudeMd').count).toBe(6);
    expect(onThisMac(many, [], 'claudeMd').examples).toHaveLength(3);
  });

  it('has nothing to count for agent teams and says why', () => {
    expect(on('agentTeams')).toEqual({ count: 0, examples: [], note: 'Experimental and off by default. There is no file to count.' });
  });

  it('is empty on a Mac with nothing', () => {
    for (const c of CONCEPTS.filter(c => c.id !== 'agentTeams')) expect(onThisMac(empty, [], c.id)).toEqual({ count: 0, examples: [] });
  });
});
