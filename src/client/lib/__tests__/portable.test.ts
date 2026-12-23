import { describe, expect, it } from 'vitest';
import type { ConfigFile, Inventory } from '../types';
import type { HookRow } from '../layers';
import { PORTABLE_ROWS, STATUS_LABEL, portableCounts, setupPrompt } from '../portable';

const home = '/Users/someone';

function file(path: string, over: Partial<ConfigFile> = {}): ConfigFile {
  const isSkill = path.endsWith('/SKILL.md');
  const parts = path.split('/');
  return {
    path, name: isSkill ? parts[parts.length - 2] : parts[parts.length - 1], kind: isSkill ? 'skill' : 'instructions',
    loading: 'always', loadingNote: '', description: '', lines: 10, bytes: 100, tokens: 30, modified: '',
    budgets: [], issues: [], linkTarget: null, declaredCalls: null, addedBy: null, references: [], uses: [], ...over,
  };
}

const inv: Inventory = {
  home, contextWindow: 200000, hasUserMcpConfig: false, plugins: [], gitUser: null, profiles: [],
  claudeGlobal: [
    file(`${home}/.claude/CLAUDE.md`),
    file(`${home}/.claude/skills/wand/SKILL.md`),
    file(`${home}/.claude/skills/broom/SKILL.md`),
    file(`${home}/.claude/settings.json`, { kind: 'settings', loading: 'config' }),
    file(`${home}/.claude/projects/-x/memory/note.md`, { kind: 'memory' }),
    file(`${home}/.claude/workflows/ship.js`, { kind: 'workflow' }),
  ],
  projects: [{ root: `${home}/code/app`, name: 'app', exists: true, memorySlug: null, worktreeOf: null, claudeSession: { tokens: 0, items: [] },
    files: [file(`${home}/code/app/AGENTS.md`), file(`${home}/code/app/.mcp.json`, { kind: 'mcp', loading: 'config' })] }],
};

const hooks: HookRow[] = [{ event: 'Stop', matcher: '', command: 'say done', from: `${home}/.claude/settings.json` }];

describe('portable rows', () => {
  it('sorts every piece into portable, translate or tool only, with a general how and an example', () => {
    expect(PORTABLE_ROWS.map(r => r.status)).toEqual(expect.arrayContaining(['portable', 'translate', 'toolOnly']));
    for (const row of PORTABLE_ROWS) {
      expect(row.how.length).toBeGreaterThan(10);
      expect(STATUS_LABEL[row.status]).toBeTruthy();
    }
    expect(PORTABLE_ROWS.find(r => r.id === 'skills')?.status).toBe('portable');
    expect(PORTABLE_ROWS.find(r => r.id === 'memory')?.status).toBe('toolOnly');
  });

  it('counts what this Mac has for each row', () => {
    const counts = portableCounts(inv, hooks);
    expect(counts.agentsMd.count).toBe(1);
    expect(counts.claudeMd.count).toBe(1);
    expect(counts.skills.count).toBe(2);
    expect(counts.mcp.count).toBe(1);
    expect(counts.hooks.count).toBe(1);
    expect(counts.memory.count).toBe(1);
    expect(counts.workflows.count).toBe(1);
  });
});

describe('setupPrompt', () => {
  const prompt = setupPrompt(portableCounts(inv, hooks));

  it('names the real files to carry over, home relative', () => {
    expect(prompt).toContain('~/code/app/AGENTS.md');
    expect(prompt).toContain('~/.claude/skills/wand/SKILL.md');
    expect(prompt).not.toContain(home);
  });

  it('is written for any agent and asks for a report without touching the originals', () => {
    expect(prompt).not.toMatch(/codex/i);
    expect(prompt).toMatch(/where you read/i);
    expect(prompt).toMatch(/don't change or delete/i);
    expect(prompt).toMatch(/what you skipped/i);
  });

  it('leaves out rows with nothing on this Mac', () => {
    expect(prompt).not.toMatch(/subagents/i);
  });
});
