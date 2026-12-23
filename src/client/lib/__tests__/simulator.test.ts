import { describe, expect, it } from 'vitest';
import type { Budget, ConfigFile, Inventory, LoadItem, Project } from '../types';
import {
  DEFAULT_PROMPT, DEFAULT_TOUCHED, blurb, compareRuns, countWords, defaultScenario, estimateTokens, momentText, normalizeTouched, parseRunSummary,
  pathsToRead, pickSkill, sameScenario, simulate, skillsFor, summarize, type Scenario,
} from '../simulator';

const home = '/Users/a';
const docs = 'https://code.claude.com/docs/en/memory';
const words = (n: number, word = 'word') => Array.from({ length: n }, () => word).join(' ');

function lengthBudget(lines: number): Budget {
  return { label: 'Length', used: lines, limit: 200, unit: 'lines', level: lines > 200 ? 'over' : lines >= 160 ? 'warn' : 'ok', note: '', source: docs };
}

function file(path: string, over: Partial<ConfigFile> = {}): ConfigFile {
  const isSkill = path.endsWith('/SKILL.md');
  const parts = path.split('/');
  return {
    path, name: isSkill ? parts[parts.length - 2] : parts[parts.length - 1], kind: isSkill ? 'skill' : 'rule',
    loading: isSkill ? 'onDemand' : 'always', loadingNote: '', description: '', lines: 5, bytes: 100, tokens: 30, modified: '',
    budgets: [], issues: [], linkTarget: null, declaredCalls: null, addedBy: null, references: [], uses: [], ...over,
  };
}

const globalMd = file(`${home}/.claude/CLAUDE.md`, { kind: 'instructions', lines: 20, tokens: 300, budgets: [lengthBudget(20)], loadingNote: 'Loads every session.' });
const webGit = file(`${home}/.claude/rules/web/git-and-pr.md`, { lines: 10, tokens: 80, budgets: [lengthBudget(10)], loadingNote: 'No paths: frontmatter, so it loads every session.' });
const webComments = file(`${home}/.claude/rules/web/code-comments.md`, { lines: 5, budgets: [lengthBudget(5)] });
const webTesting = file(`${home}/.claude/rules/web/testing.md`, { loading: 'scoped', tokens: 40 });
const webReact = file(`${home}/.claude/rules/web/react.md`, { loading: 'scoped', tokens: 50 });
const webE2e = file(`${home}/.claude/rules/web/e2e.md`, { loading: 'scoped' });
const apiDb = file(`${home}/.claude/rules/api/db.md`, { lines: 10, tokens: 90, budgets: [lengthBudget(10)] });
const apiTesting = file(`${home}/.claude/rules/api/testing.md`, { lines: 5, tokens: 45, budgets: [lengthBudget(5)] });
const apiComments = file(`${home}/.claude/rules/api/code-comments.md`, { loading: 'scoped' });
const reviewing = file(`${home}/.claude/skills/reviewing-prs/SKILL.md`, { tokens: 120, description: 'Use when reviewing a PR.' });
const shipping = file(`${home}/.claude/skills/shipping/SKILL.md`, { tokens: 200, description: 'Use when committing or opening a PR.' });
const shopMd = file(`${home}/code/shop/CLAUDE.md`, { kind: 'instructions', lines: 250, tokens: 900, budgets: [lengthBudget(250)] });
const shopIndex = file(`${home}/.claude/projects/-Users-a-code-shop/memory/MEMORY.md`, { kind: 'memoryIndex', tokens: 20 });
const tinyMd = file(`${home}/code/tiny/CLAUDE.md`, { kind: 'instructions', tokens: 10 });

const item = (f: ConfigFile, label = f.path, tokens = f.tokens): LoadItem => ({ path: f.path, label, tokens });

const shopSession: LoadItem[] = [
  item(globalMd), item(webGit), item(webComments), item(apiDb), item(apiTesting), item(shopMd),
  item(shopIndex, `first 200 lines of ${shopIndex.path}`),
  item(reviewing, `skill listing: ${reviewing.path}`, 12), item(shipping, `skill listing: ${shipping.path}`, 14),
];

function project(root: string, files: ConfigFile[], items: LoadItem[]): Project {
  return { root, name: `~${root.slice(home.length)}`, exists: true, memorySlug: null, files, worktreeOf: null, claudeSession: { tokens: items.reduce((n, i) => n + i.tokens, 0), items } };
}

const inv: Inventory = {
  home, contextWindow: 200000, hasUserMcpConfig: false, plugins: [], gitUser: null, profiles: [],
  claudeGlobal: [globalMd, webGit, webComments, webTesting, webReact, webE2e, apiDb, apiTesting, apiComments, reviewing, shipping],
  projects: [
    project(`${home}/code/shop`, [shopMd, shopIndex], shopSession),
    project(`${home}/code/tiny`, [tinyMd], [item(globalMd), item(tinyMd)]),
  ],
};

const contents: Record<string, string> = {
  [globalMd.path]: '# Global\n\n- Always squash merge PRs (`gh pr merge <n> --squash`).\n',
  [webGit.path]: '# Git\n\n## Branch\n\n- Name: `<TICKET>_snake_case_words`.\n\n## PRs\n\n- Never merge; the repo owner merges.\n',
  [webComments.path]: '# Comments\n\nDefault to no comments.\n',
  [webTesting.path]: '---\npaths:\n  - "src/**/__tests__/**"\n---\n# Testing\n\nUse Vitest and Testing Library.\n',
  [webReact.path]: '---\npaths:\n  - "src/**/*.{ts,tsx}"\n---\n# React\n\nOne component per file.\n',
  [webE2e.path]: '---\npaths:\n  - "e2e/**"\n---\n# E2E\n\nPlaywright only.\n',
  [apiDb.path]: words(50, 'migration'),
  [apiTesting.path]: `Jest ${words(24, 'route')}`,
  [apiComments.path]: '---\npaths:\n  - "**/*.sql"\n---\n# SQL comments\n',
  [reviewing.path]: '---\nname: reviewing-prs\ndescription: Use when reviewing a PR.\n---\n\nRead the ticket first. Check each criterion.\n',
  [shipping.path]: '---\nname: shipping\ndescription: Use when committing or opening a PR.\n---\n\nBranch from main as `feature/NW-12`.\n',
  [shopMd.path]: '# Shop\n\nThe web shop.\n',
  [shopIndex.path]: '# Memory\n\n- [Totals](totals.md) - from the API\n',
};

const scenario: Scenario = {
  root: `${home}/code/shop`,
  prompt: DEFAULT_PROMPT,
  touched: ['src/components/Cart/Cart.tsx', 'src/components/Cart/Cart.scss', 'src/components/Cart/__tests__/Cart.test.tsx'],
  skill: 'reviewing-prs',
};

const sim = simulate(inv, contents, scenario);
const rider = (name: string, folder = '') => {
  const found = sim.riders.find(r => r.name === name && r.path.includes(folder));
  if (!found) throw new Error(`no rider ${folder}${name}`);
  return found;
};

describe('session start', () => {
  it('boards what Hippo says loads every session, in order, with the skill listing on the menu', () => {
    const start = sim.riders.filter(r => r.stage === 'start');
    expect(start.map(r => r.path)).toEqual([globalMd, webGit, webComments, apiDb, apiTesting, shopMd, shopIndex].map(f => f.path));
    expect(start.map(r => r.role)).toEqual(['instructions', 'alwaysRule', 'alwaysRule', 'alwaysRule', 'alwaysRule', 'instructions', 'memory']);
    expect(start.every(r => r.aboard)).toBe(true);
    expect(sim.menu.items.map(i => i.name)).toEqual(['reviewing-prs', 'shipping']);
    expect(sim.menu.tokens).toBe(26);
  });

  it('counts words in the text Claude gets, without rule frontmatter', () => {
    expect(rider('db.md').words).toBe(50);
    expect(rider('testing.md', '/api/').words).toBe(25);
    expect(rider('testing.md', '/web/').words).toBe(7);
  });

  it('keeps the loading note as the reason', () => {
    expect(rider('git-and-pr.md').why).toBe('No paths: frontmatter, so it loads every session.');
  });
});

describe('files touched', () => {
  it('lets in path-scoped rules whose patterns match a touched file and turns the rest away', () => {
    expect(rider('testing.md', '/web/')).toMatchObject({ stage: 'touch', aboard: true, match: { file: 'src/components/Cart/__tests__/Cart.test.tsx', pattern: 'src/**/__tests__/**' } });
    expect(rider('react.md').match).toEqual({ file: 'src/components/Cart/Cart.tsx', pattern: 'src/**/*.{ts,tsx}' });
    expect(rider('e2e.md')).toMatchObject({ stage: 'touch', aboard: false, match: null, patterns: ['e2e/**'] });
    expect(rider('code-comments.md', '/api/').aboard).toBe(false);
  });
});

describe('skill invoked', () => {
  it('serves the whole body of the chosen skill', () => {
    expect(rider('reviewing-prs')).toMatchObject({ role: 'skillBody', stage: 'skill', aboard: true, tokens: 120, words: 7 });
  });

  it('serves nothing when the skill is not found', () => {
    expect(simulate(inv, contents, { ...scenario, skill: 'missing' }).riders.some(r => r.stage === 'skill')).toBe(false);
  });
});

describe('totals', () => {
  it('adds up what is in context after each stage', () => {
    const start = shopSession.reduce((n, i) => n + i.tokens, 0);
    expect(sim.totals.start.tokens).toBe(start);
    expect(sim.totals.prompt.tokens).toBe(start + sim.promptTokens);
    expect(sim.totals.touch.tokens).toBe(start + sim.promptTokens + 40 + 50);
    expect(sim.totals.skill.tokens).toBe(start + sim.promptTokens + 40 + 50 + 120);
    expect(sim.promptTokens).toBe(estimateTokens(DEFAULT_PROMPT));
  });
});

describe('problems', () => {
  it('flags always-on rules whose folder only scopes rules to file types nobody touched', () => {
    expect(rider('db.md').offTopic).toBe('The rules with paths: in its own folder (api) only load for .sql files, and this session touched .tsx and .scss files.');
    expect(rider('testing.md', '/api/').offTopic).not.toBeNull();
    expect(rider('git-and-pr.md').offTopic).toBeNull();
    expect(simulate(inv, contents, { ...scenario, touched: ['db/001_init.sql'] }).riders.find(r => r.path === apiDb.path)?.offTopic).toBeNull();
  });

  it('does not call a rule a tourist just because a narrow neighbor missed', () => {
    const elsewhere = simulate(inv, contents, { ...scenario, touched: ['lib/widget.tsx'] });
    expect(elsewhere.riders.find(r => r.path === webGit.path)?.offTopic).toBeNull();
    expect(elsewhere.riders.find(r => r.path === apiDb.path)?.offTopic).not.toBeNull();
    expect(simulate(inv, contents, { ...scenario, touched: [] }).riders.some(r => r.offTopic)).toBe(false);
  });

  it('finds rule names used twice and whether both copies are aboard', () => {
    expect(sim.twins.map(t => [t.name, t.aboard])).toEqual([['code-comments.md', 1], ['testing.md', 2]]);
    expect(rider('testing.md', '/api/').twins).toEqual([webTesting.path]);
  });

  it('says when each clash starts, from the files on each side', () => {
    const when = Object.fromEntries(sim.clashes.map(c => [c.id, c.when]));
    expect(when.mergePolicy).toEqual({ order: 0, skill: null });
    expect(when.testRunner).toEqual({ order: 1, skill: null });
    expect(when.branchNaming).toEqual({ order: 3, skill: 'shipping' });
    expect(rider('git-and-pr.md').clashes).toEqual(['branchNaming', 'mergePolicy']);
  });

  it('puts the moment of each clash into words', () => {
    expect(momentText({ order: 0, skill: null })).toMatch(/session start/);
    expect(momentText({ order: 1, skill: null })).toMatch(/matching file/);
    expect(momentText({ order: 2, skill: 'reviewing-prs' })).toMatch(/\/reviewing-prs is served/);
    expect(momentText({ order: 3, skill: 'shipping' })).toMatch(/whenever \/shipping runs/);
  });

  it('gives each passenger a blurb that fits why it is there', () => {
    expect(blurb(rider('db.md'))).toMatch(/wrong bus/);
    expect(blurb(rider('e2e.md'))).toMatch(/Not tonight/);
    expect(blurb(rider('react.md'))).toMatch(/guest list/);
    expect(blurb(rider('reviewing-prs'))).toMatch(/Order up/);
    expect(blurb(rider('MEMORY.md'))).toMatch(/200 lines/);
  });

  it('ignores clashes from scoped rules that stayed outside', () => {
    const quiet = simulate(inv, { ...contents, [webE2e.path]: '---\npaths:\n  - "e2e/**"\n---\nBranch as `feature/NW-9`.\n' }, { ...scenario, skill: '' });
    expect(quiet.clashes.find(c => c.id === 'branchNaming')?.sides[0].files.map(f => f.path)).toEqual([shipping.path]);
  });
});

describe('score', () => {
  const part = (id: string) => sim.score.parts.find(p => p.id === id);

  it('takes points off for each problem and shows how', () => {
    expect(part('offTopic')).toMatchObject({ penalty: 3, basis: 'heuristic' });
    expect(part('contradictions')).toMatchObject({ penalty: 30, basis: 'pattern' });
    expect(part('twins')).toMatchObject({ penalty: 8, basis: 'heuristic' });
    expect(part('oversized')).toMatchObject({ penalty: 5, basis: 'docs', source: docs });
    expect(part('pileUp')).toMatchObject({ penalty: 2, basis: 'heuristic', source: docs });
    expect(sim.score.value).toBe(100 - 3 - 30 - 8 - 5 - 2);
  });

  it('caps each part at its maximum and never goes below zero', () => {
    for (const p of sim.score.parts) expect(p.penalty).toBeLessThanOrEqual(p.max);
    const huge = simulate(inv, { ...contents, [apiDb.path]: words(5000) }, scenario);
    expect(huge.score.parts.find(p => p.id === 'offTopic')?.penalty).toBe(25);
    expect(huge.score.value).toBeGreaterThanOrEqual(0);
  });

  it('gives a clean setup full marks', () => {
    const tiny = simulate(inv, { [globalMd.path]: '# Global\n', [tinyMd.path]: '# Tiny\n' }, { ...scenario, root: `${home}/code/tiny`, skill: '' });
    expect(tiny.score.value).toBe(100 - (tiny.score.parts.find(p => p.id === 'twins')?.penalty ?? 0));
    expect(tiny.score.parts.find(p => p.id === 'offTopic')?.penalty).toBe(0);
  });
});

describe('scenario helpers', () => {
  it('reads every file the simulation needs, once', () => {
    const paths = pathsToRead(inv, `${home}/code/shop`);
    for (const f of [globalMd, webTesting, apiComments, reviewing, shipping, shopMd, shopIndex]) expect(paths).toContain(f.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('starts on the busiest project with the default files and a review skill', () => {
    expect(defaultScenario(inv, null)).toEqual({ root: `${home}/code/shop`, prompt: DEFAULT_PROMPT, touched: DEFAULT_TOUCHED, skill: 'reviewing-prs' });
  });

  it('keeps a saved scenario while its project still exists', () => {
    const saved = { ...scenario, root: `${home}/code/tiny` };
    expect(defaultScenario(inv, saved)).toBe(saved);
    expect(defaultScenario(inv, { ...scenario, root: `${home}/gone` }).root).toBe(`${home}/code/shop`);
  });

  it('picks a review skill first, then a PR skill, then the first one', () => {
    expect(pickSkill(['shipping', 'reviewer-pass', 'reviewing-prs'])).toBe('reviewing-prs');
    expect(pickSkill(['shipping', 'reviewer-pass'])).toBe('reviewer-pass');
    expect(pickSkill(['browser', 'writing-prs'])).toBe('writing-prs');
    expect(pickSkill(['zeta', 'alpha'])).toBe('alpha');
    expect(pickSkill([])).toBe('');
    expect(skillsFor(inv, `${home}/code/shop`).map(f => f.name)).toEqual(['reviewing-prs', 'shipping']);
  });

  it('cleans up touched file lines', () => {
    expect(normalizeTouched(['  ./src/a.tsx ', '', `${home}/code/shop/src/b.scss`, '~/code/shop/src/c.ts', 'src/a.tsx'], `${home}/code/shop`, home)).toEqual(['src/a.tsx', 'src/b.scss', 'src/c.ts']);
  });

  it('counts words like wc -w and tokens like the rest of Hippo', () => {
    expect(countWords('  one two\nthree\t four ')).toBe(4);
    expect(countWords('')).toBe(0);
    expect(estimateTokens('x'.repeat(38))).toBe(11);
  });
});

describe('baseline', () => {
  const summary = summarize(sim, '2026-12-16T12:00:00.000Z');

  it('keeps the score, its parts and the scenario', () => {
    expect(summary).toMatchObject({ savedAt: '2026-12-16T12:00:00.000Z', score: sim.score.value, scenario, startTokens: sim.totals.start.tokens });
    expect(summary.parts.map(p => p.id)).toEqual(sim.score.parts.map(p => p.id));
  });

  it('round-trips through storage and rejects anything else', () => {
    expect(parseRunSummary(JSON.parse(JSON.stringify(summary)))).toEqual(summary);
    expect(parseRunSummary(null)).toBeNull();
    expect(parseRunSummary({ score: 'high' })).toBeNull();
    expect(parseRunSummary({ ...summary, parts: [{ id: 'offTopic' }] })).toBeNull();
  });

  it('compares two runs part by part', () => {
    const after = { ...summary, score: summary.score + 33, parts: summary.parts.map(p => (p.id === 'contradictions' ? { ...p, penalty: 0 } : p)) };
    const rows = compareRuns(summary, after);
    expect(rows[0]).toEqual({ id: 'score', label: 'Score', before: summary.score, after: summary.score + 33, better: true });
    expect(rows.find(r => r.id === 'contradictions')).toMatchObject({ before: 30, after: 0, better: true });
    expect(rows.find(r => r.id === 'twins')).toMatchObject({ before: 8, after: 8, better: null });
  });

  it('tells whether two runs used the same scenario', () => {
    expect(sameScenario(scenario, { ...scenario })).toBe(true);
    expect(sameScenario(scenario, { ...scenario, touched: ['src/x.ts'] })).toBe(false);
  });
});
