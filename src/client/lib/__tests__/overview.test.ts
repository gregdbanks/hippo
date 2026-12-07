import { describe, expect, it } from 'vitest';
import type { ConfigFile } from '../types';
import { globalBreakdown, globalDetail } from '../overview';

const home = '/Users/someone';
const f = (path: string): ConfigFile => ({
  path, name: 'x', kind: path.endsWith('SKILL.md') ? 'skill' : 'instructions', loading: 'always', loadingNote: '', description: '',
  lines: 1, bytes: 1, tokens: 1, modified: '', budgets: [], issues: [], linkTarget: null, addedBy: null, references: [], uses: [],
});

describe('globalBreakdown', () => {
  const files = [
    f(`${home}/.claude/CLAUDE.md`),
    f(`${home}/.claude/skills/mine/SKILL.md`),
    f(`${home}/.claude/skills/synced/a_b/morning/SKILL.md`),
    f(`${home}/.claude/plugins/cache/official/figma/2.0.0/skills/figma-use/SKILL.md`),
    f(`${home}/.claude/plugins/cache/official/figma/2.0.0/skills/figma-spec/SKILL.md`),
  ];

  it('splits global files into yours, from plugins and synced', () => {
    expect(globalBreakdown(files)).toEqual({ yours: 2, plugins: 2, synced: 1 });
  });

  it('describes the split in one line, leaving out empty groups', () => {
    expect(globalDetail({ yours: 2, plugins: 2, synced: 1 })).toBe('2 yours, 2 from plugins, 1 synced');
    expect(globalDetail({ yours: 3, plugins: 0, synced: 0 })).toBe('3 yours');
  });
});
