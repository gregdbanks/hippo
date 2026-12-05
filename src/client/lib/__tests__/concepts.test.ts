import { describe, expect, it } from 'vitest';
import type { ConfigFile, Inventory, Project } from '../types';
import type { HookRow } from '../layers';
import { CONCEPTS, EXPLAINERS, hookSettingsPaths, mapLink, onThisMac } from '../concepts';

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
};

const hooks: HookRow[] = [
  { event: 'PostToolUse', matcher: 'Edit|Write', command: 'npm run lint -- --fix', from: globalSettings.path },
  { event: 'Stop', matcher: '', command: 'say done', from: shopSettings.path },
];

const empty: Inventory = { home, contextWindow: 200000, claudeGlobal: [], cursorGlobal: [], projects: [], profiles: [], hasUserMcpConfig: false };

describe('CONCEPTS', () => {
  it('has one card per concept, each with the five facts', () => {
    expect(CONCEPTS.map(c => c.id)).toEqual(['claudeMd', 'agentsMd', 'rules', 'settings', 'skills', 'subagents', 'commands', 'hooks', 'memory', 'outputStyles', 'plugins', 'mcp', 'workflows']);
    for (const c of CONCEPTS) {
      expect(c.title.length).toBeGreaterThan(0);
      expect(c.what.length).toBeGreaterThan(0);
      expect(c.where.length).toBeGreaterThan(0);
      expect(c.when.length).toBeGreaterThan(0);
      expect(c.whoNote.length).toBeGreaterThan(0);
    }
  });

  it('has exactly three explainers, the second pointing at the Layers view', () => {
    expect(EXPLAINERS).toHaveLength(3);
    expect(EXPLAINERS[1].link).toEqual({ label: expect.any(String), to: '/map?view=layers' });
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

  it('is empty on a Mac with nothing', () => {
    for (const c of CONCEPTS) expect(onThisMac(empty, [], c.id)).toEqual({ count: 0, examples: [] });
  });
});
