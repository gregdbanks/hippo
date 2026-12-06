import { describe, expect, it } from 'vitest';
import type { ConfigFile } from '../types';
import type { SkillInfo } from '../configmap';
import { placeCard, resolveSkillRef, skillRefsOf, splitSkillText } from '../skillrefs';
import { renderMarkdown } from '../markdown';

const known = new Set(['browser-testing', 'review']);

const file = (path: string, over: Partial<ConfigFile> = {}): ConfigFile => ({
  path, name: path.split('/').slice(-2)[0], tool: 'claude', kind: 'skill', loading: 'onDemand', loadingNote: '', description: '',
  lines: 1, bytes: 1, tokens: 1, modified: '', budgets: [], issues: [], linkTarget: null, mirroredFrom: null, references: [], uses: [], addedBy: null, ...over,
});

const info = (path: string, over: Partial<SkillInfo> = {}): SkillInfo => {
  const f = file(path);
  return { file: f, name: f.name, category: 'other', origin: 'personal', plugin: null, calls: [], calledBy: [], triggers: [], copyOf: null, ...over };
};

describe('splitSkillText', () => {
  it('links /name at the start or after a space and keeps the rest as text', () => {
    expect(splitSkillText('Run /browser-testing first.', known)).toEqual([
      { type: 'text', raw: 'Run ', text: 'Run ' },
      { type: 'skillref', raw: '/browser-testing', text: '/browser-testing', name: 'browser-testing', code: false },
      { type: 'text', raw: ' first.', text: ' first.' },
    ]);
    expect(splitSkillText('/review then stop', known)[0]).toMatchObject({ type: 'skillref', name: 'review' });
  });

  it('links "the X skill" phrasing', () => {
    expect(splitSkillText('Load the review skill before diagnosing.', known)).toEqual([
      { type: 'text', raw: 'Load the ', text: 'Load the ' },
      { type: 'skillref', raw: 'review', text: 'review', name: 'review', code: false },
      { type: 'text', raw: ' skill before diagnosing.', text: ' skill before diagnosing.' },
    ]);
  });

  it('leaves bare names, unknown skills and names inside paths alone', () => {
    for (const text of ['Do a review of the code.', 'Run /unknown-skill now.', 'see docs/browser-testing for more', 'review skills are great']) {
      expect(splitSkillText(text, known)).toEqual([{ type: 'text', raw: text, text }]);
    }
  });
});

describe('renderMarkdown with known skills', () => {
  const button = (name: string, inner: string) => `<button type="button" class="skill-ref" data-skill="${name}">${inner}</button>`;

  it('renders plain markdown unchanged when no skills are given', () => {
    expect(renderMarkdown('Run /browser-testing.')).toBe('<p>Run /browser-testing.</p>\n');
  });

  it('links a backticked slash command', () => {
    expect(renderMarkdown('- Test in the browser: `/browser-testing` (ports).', known)).toContain(`${button('browser-testing', '<code>/browser-testing</code>')} (ports).`);
  });

  it('links a backticked name followed by the word skill', () => {
    expect(renderMarkdown('Use the `review` skill.', known)).toBe(`<p>Use the ${button('review', '<code>review</code>')} skill.</p>\n`);
  });

  it('leaves a bare backticked name alone', () => {
    expect(renderMarkdown('Do a `review` of the code.', known)).toBe('<p>Do a <code>review</code> of the code.</p>\n');
  });

  it('links slash commands and prose inside list items and headings', () => {
    const html = renderMarkdown('# Steps\n\n1. Run /browser-testing.\n2. Load the review skill.\n', known);
    expect(html).toContain(button('browser-testing', '/browser-testing'));
    expect(html).toContain(`${button('review', 'review')} skill.`);
  });

  it('never links an unknown skill or raw html', () => {
    const html = renderMarkdown('Run /nope and <button class="skill-ref" data-skill="x">x</button>', known);
    expect(html).not.toContain('<button');
    expect(html).toContain('&lt;button');
  });
});

describe('skillRefsOf', () => {
  it('maps referenced skill names to their paths and skips file references', () => {
    const f = file('/h/.claude/CLAUDE.md', { kind: 'instructions', references: [
      { label: 'browser-testing', path: '/h/.claude/skills/browser-testing/SKILL.md', kind: 'skill' },
      { label: 'docs/arch.md', path: '/h/docs/arch.md', kind: 'file' },
    ] });
    expect([...skillRefsOf(f)]).toEqual([['browser-testing', '/h/.claude/skills/browser-testing/SKILL.md']]);
  });
});

describe('resolveSkillRef', () => {
  const original = info('/h/code/shop/.claude/skills/checkout/SKILL.md');
  const copy = info('/h/code/shop-pr12/.claude/skills/checkout/SKILL.md', { copyOf: original.file.path });
  const other = info('/h/.claude/skills/review/SKILL.md');
  const infos = [original, copy, other];

  it('finds a skill by path and counts the other skills with the same name', () => {
    expect(resolveSkillRef(original.file.path, infos)).toEqual({ info: original, copies: 1 });
    expect(resolveSkillRef(other.file.path, infos)).toEqual({ info: other, copies: 0 });
  });

  it('prefers the original over a worktree copy', () => {
    expect(resolveSkillRef(copy.file.path, infos)).toEqual({ info: original, copies: 1 });
  });

  it('returns null for an unknown path', () => {
    expect(resolveSkillRef('/h/nope/SKILL.md', infos)).toBeNull();
  });
});

describe('placeCard', () => {
  const viewport = { width: 1280, height: 800 };
  const card = { width: 320, height: 300 };

  it('opens below the trigger when there is room', () => {
    expect(placeCard({ top: 100, bottom: 120, left: 200, right: 260 }, viewport, card)).toEqual({ top: 126, bottom: null, left: 200, maxHeight: 300 });
  });

  it('opens above when there is no room below', () => {
    expect(placeCard({ top: 700, bottom: 720, left: 200, right: 260 }, viewport, card)).toEqual({ top: null, bottom: 106, left: 200, maxHeight: 300 });
  });

  it('caps the height to the roomier side when the card fits nowhere', () => {
    expect(placeCard({ top: 220, bottom: 240, left: 200, right: 260 }, { width: 1280, height: 420 }, card)).toEqual({ top: null, bottom: 206, left: 200, maxHeight: 206 });
    expect(placeCard({ top: 100, bottom: 120, left: 200, right: 260 }, { width: 1280, height: 420 }, card)).toEqual({ top: 126, bottom: null, left: 200, maxHeight: 286 });
  });

  it('keeps the card inside the viewport', () => {
    expect(placeCard({ top: 100, bottom: 120, left: 1100, right: 1160 }, viewport, card).left).toBe(952);
    expect(placeCard({ top: 100, bottom: 120, left: 2, right: 60 }, viewport, card).left).toBe(8);
  });
});
