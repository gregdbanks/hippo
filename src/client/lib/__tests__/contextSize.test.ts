import { describe, expect, it } from 'vitest';
import type { ConfigFile, Inventory, Level, Project } from '../types';
import type { HookRow } from '../layers';
import { contextSize } from '../contextSize';

const home = '/Users/someone';

const file = (path: string, over: Partial<ConfigFile> = {}): ConfigFile => ({
  path, name: path.split('/').pop() ?? path, kind: 'instructions', loading: 'always', loadingNote: '', description: '',
  lines: 1, bytes: 1, tokens: 1, modified: '', budgets: [], issues: [], linkTarget: null, declaredCalls: null, addedBy: null, references: [], uses: [],
  ...over,
});

const sized = (path: string, level: Level, over: Partial<ConfigFile> = {}): ConfigFile =>
  file(path, { budgets: [{ label: 'Lines', used: 1, limit: 1, unit: 'lines', level, note: '', source: '' }], ...over });

const project = (name: string, tokens: number, files: ConfigFile[] = [], exists = true): Project => ({
  root: `${home}/${name}`, name, exists, memorySlug: null, worktreeOf: null, claudeSession: { tokens, items: [] }, files,
});

const inventory = (projects: Project[], claudeGlobal: ConfigFile[] = []): Inventory => ({
  home, contextWindow: 200_000, claudeGlobal, projects, profiles: [], hasUserMcpConfig: false, plugins: [], gitUser: null,
});

const hook = (event: string, command: string): HookRow => ({ event, matcher: 'Edit|Write', command, from: `${home}/.claude/settings.json` });

describe('contextSize', () => {
  it('measures the project that loads the most, ignoring deleted folders', () => {
    const size = contextSize(inventory([project('small', 10), project('big', 5000), project('gone', 9000, [], false)]), []);
    expect(size.busiest).toMatchObject({ name: 'big', start: 5000 });
  });

  it('adds up what waits until it is needed in that project', () => {
    const skill = file(`${home}/.claude/skills/ship/SKILL.md`, { kind: 'skill', loading: 'onDemand', tokens: 300 });
    const scoped = file(`${home}/big/.claude/rules/forms.md`, { kind: 'rule', loading: 'scoped', tokens: 40 });
    const elsewhere = file(`${home}/small/.claude/rules/other.md`, { kind: 'rule', loading: 'scoped', tokens: 7000 });
    const size = contextSize(inventory([project('big', 5000, [scoped]), project('small', 10, [elsewhere])], [skill]), []);
    expect(size.busiest?.waiting).toBe(340);
  });

  it('counts files over and close to a limit once, skipping links', () => {
    const files = [sized('/a', 'over'), sized('/b', 'warn'), sized('/c', 'ok'), sized('/d', 'over', { linkTarget: '/a' })];
    expect(contextSize(inventory([], files), [])).toMatchObject({ over: 1, close: 1 });
  });

  it('finds the edit hook only when it runs after an edit', () => {
    const inv = inventory([]);
    expect(contextSize(inv, [hook('PostToolUse', 'python3 ~/.claude/hooks/context-change.py')]).editHook).toBe(true);
    expect(contextSize(inv, [hook('SessionStart', 'python3 ~/.claude/hooks/context-change.py')]).editHook).toBe(false);
    expect(contextSize(inv, [hook('PostToolUse', 'npm run lint')]).editHook).toBe(false);
  });

  it('links the skill that decides where a rule goes, when there is one', () => {
    const path = `${home}/.claude/skills/changing-context/SKILL.md`;
    const skill = file(path, { name: 'changing-context', kind: 'skill', loading: 'onDemand' });
    expect(contextSize(inventory([], [skill]), []).skillPath).toBe(path);
    expect(contextSize(inventory([]), [])).toMatchObject({ skillPath: null, busiest: null });
  });
});
