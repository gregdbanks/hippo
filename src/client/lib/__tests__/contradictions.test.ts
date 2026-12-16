import { describe, expect, it } from 'vitest';
import { CHECKS, findContradictions } from '../contradictions';

const ruleText = `# Git and pull requests

## Branch

- Name: \`<TICKET>_snake_case_words\`, for example \`NW-212_cart_badge\`.
- No other prefix (no \`feature/\`, no tool prefix).

## Pull request

- Never merge; the person who owns the repo merges.
`;

const skillText = `---
name: shipping
description: Use when committing or opening a PR.
---

Fetch and branch from main: \`fix/NW-12\`, \`feature/...\`.

Merge only when CI is green. Always squash merge (\`gh pr merge --squash\`).
`;

const claudeMd = '# Global\n\n- Always squash merge PRs (`gh pr merge <n> --squash`), never a merge commit.\n';

const ids = (files: { path: string; text: string }[]) => findContradictions(files).map(c => c.id);

describe('contradiction checks', () => {
  it('is a small explicit list of pattern checks', () => {
    expect(CHECKS.map(c => c.id)).toEqual(['branchNaming', 'mergePolicy', 'testRunner']);
    for (const check of CHECKS) expect(check.voices).toHaveLength(2);
  });

  it('finds the branch naming clash between a prefix and a ticket-first name', () => {
    const [clash] = findContradictions([{ path: '/r/git.md', text: ruleText }, { path: '/s/SKILL.md', text: skillText }]).filter(c => c.id === 'branchNaming');
    expect(clash.sides[0].files.map(f => f.path)).toEqual(['/s/SKILL.md']);
    expect(clash.sides[1].files.map(f => f.path)).toEqual(['/r/git.md']);
    expect(clash.sides[0].files[0].quotes[0]).toEqual({ line: 6, text: 'Fetch and branch from main: `fix/NW-12`, `feature/...`.' });
    expect(clash.sides[1].files[0].quotes.map(q => q.line)).toEqual([5, 6]);
  });

  it('reads "no feature/ prefix" as the ticket-first voice, not the prefix voice', () => {
    const banned = '## Branch\n\n- No other prefix (no `feature/`).\n';
    const prefixed = 'Branch as `feature/NW-1`.\n';
    expect(ids([{ path: 'a', text: banned }, { path: 'b', text: prefixed }])).toEqual(['branchNaming']);
    expect(ids([{ path: 'a', text: banned }])).toEqual([]);
  });

  it('only reads branch names in lines or sections about branches', () => {
    const prTitle = '## Pull request\n\n- Title: `NW-1_fix_cart` style keys.\n';
    expect(ids([{ path: 'a', text: prTitle }, { path: 'b', text: 'Branch as `feature/NW-1`.\n' }])).toEqual([]);
  });

  it('finds the merge policy clash between never merge and squash merge', () => {
    const clashes = findContradictions([{ path: '/r/git.md', text: ruleText }, { path: '/c/CLAUDE.md', text: claudeMd }]);
    expect(clashes.map(c => c.id)).toEqual(['mergePolicy']);
    expect(clashes[0].sides[0].files[0].path).toBe('/r/git.md');
    expect(clashes[0].sides[1].files[0].path).toBe('/c/CLAUDE.md');
  });

  it('does not count a story about a past squash-merge as a merge instruction', () => {
    expect(ids([{ path: 'a', text: 'Never merge.\n' }, { path: 'b', text: 'PR #22 got squash-merged by mistake.\n' }])).toEqual([]);
  });

  it('finds the test runner clash between Jest and Vitest, ignoring jest-dom', () => {
    expect(ids([{ path: 'a', text: 'Run the related Jest specs.\n' }, { path: 'b', text: 'Tests use Vitest.\n' }])).toEqual(['testRunner']);
    expect(ids([{ path: 'a', text: 'Add @testing-library/jest-dom matchers.\n' }, { path: 'b', text: 'Tests use Vitest.\n' }])).toEqual([]);
  });

  it('leaves out a file that already holds both voices', () => {
    expect(ids([{ path: 'a', text: 'Use Vitest, not Jest.\n' }, { path: 'b', text: 'Tests use Vitest.\n' }])).toEqual([]);
  });

  it('needs two different files to disagree', () => {
    expect(ids([{ path: 'a', text: ruleText + skillText }])).toEqual([]);
    expect(ids([])).toEqual([]);
  });

  it('keeps long quotes short', () => {
    const long = `Branch as \`feature/NW-1\` ${'and more words '.repeat(30)}\n`;
    const [clash] = findContradictions([{ path: 'a', text: long }, { path: 'b', text: ruleText }]);
    expect(clash.sides[0].files[0].quotes[0].text.length).toBeLessThanOrEqual(200);
  });
});
