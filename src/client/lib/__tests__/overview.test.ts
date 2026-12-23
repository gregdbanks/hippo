import { describe, expect, it } from 'vitest';
import type { ConfigFile, Inventory, Project } from '../types';
import { globalBreakdown, globalDetail, memoryFolders } from '../overview';

const home = '/Users/someone';
const f = (path: string): ConfigFile => ({
  path, name: 'x', kind: path.endsWith('SKILL.md') ? 'skill' : 'instructions', loading: 'always', loadingNote: '', description: '',
  lines: 1, bytes: 1, tokens: 1, modified: '', budgets: [], issues: [], linkTarget: null, declaredCalls: null, addedBy: null, references: [], uses: [],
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

describe('memoryFolders', () => {
  const project = (name: string, slug: string | null, kinds: ConfigFile['kind'][], exists = true): Project => ({
    root: `${home}/${name}`, name, exists, memorySlug: slug, worktreeOf: null, claudeSession: { tokens: 0, items: [] },
    files: kinds.map((kind, i) => ({ ...f(`${home}/.claude/projects/${slug}/memory/m${i}.md`), kind })),
  });
  const inv = (projects: Project[]): Inventory => ({ home, contextWindow: 1, claudeGlobal: [], projects, profiles: [], hasUserMcpConfig: false, plugins: [], gitUser: null });

  it('lists every folder with memories, most first, with a link slug', () => {
    const rows = memoryFolders(inv([
      project('one', 'a', ['memoryIndex', 'memory']),
      project('two', 'b', ['memoryIndex', 'memory', 'memory', 'memory']),
      project('none', null, ['instructions']),
    ]));
    expect(rows.map(r => [r.name, r.memories, r.slug])).toEqual([['two', 3, 'b'], ['one', 1, 'a']]);
  });

  it('keeps index-only folders last, including folders whose project is gone', () => {
    const rows = memoryFolders(inv([project('idx', 'c', ['memoryIndex']), project('gone', 'd', ['memory'], false)]));
    expect(rows).toEqual([
      { name: 'gone', slug: 'd', memories: 1 },
      { name: 'idx', slug: 'c', memories: 0 },
    ]);
  });
});
