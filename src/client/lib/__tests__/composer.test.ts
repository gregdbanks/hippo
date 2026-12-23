import { describe, expect, it } from 'vitest';
import type { ConfigFile } from '../types';
import type { FileSource, SkillInfo } from '../configmap';
import type { SkillUsage } from '../usage';
import type { Box } from '../layers';
import { callsOf, compose, layoutComposition, masterSkills, usesLabel } from '../composer';

const pathOf = (name: string) => `/h/.claude/skills/${name}/SKILL.md`;

const skill = (name: string, declaredCalls: string[] | null = null, over: Partial<SkillInfo> = {}): SkillInfo => {
  const file: ConfigFile = {
    path: pathOf(name), name, kind: 'skill', loading: 'onDemand', loadingNote: '', description: '', lines: 1, bytes: 1, tokens: 1,
    modified: '', budgets: [], issues: [], linkTarget: null, references: [], uses: [], declaredCalls, addedBy: null,
  };
  return { file, name, category: 'other', origin: 'personal', plugin: null, calls: [], calledBy: [], triggers: [], copyOf: null, ...over };
};

const used = (total: number): SkillUsage => ({ total, typed: 0, loaded: total, recent: total, last: null, days: [] });
const noSources = new Map<string, FileSource>();
const noUsage = new Map<string, SkillUsage>();
const build = (root: string, infos: SkillInfo[], sources = noSources, usage = noUsage) => compose(infos.find(i => i.name === root) as SkillInfo, infos, sources, usage);
const outline = (c: ReturnType<typeof build>) => c.nodes.map(n => n.id.split('>').map(p => p.split('/').at(-2)).join(' > '));

describe('callsOf', () => {
  it('uses the calls list and reports names that match no skill', () => {
    const infos = [skill('ship', ['review', 'gone']), skill('review')];
    const calls = callsOf(infos[0], infos);
    expect(calls.listed).toBe(true);
    expect(calls.skills.map(s => s.name)).toEqual(['review']);
    expect(calls.missing).toEqual(['gone']);
  });

  it('falls back to skills named in the text when there is no list', () => {
    const review = skill('review');
    const ship = skill('ship', null, { calls: [review.file] });
    const calls = callsOf(ship, [ship, review]);
    expect(calls.listed).toBe(false);
    expect(calls.skills.map(s => s.name)).toEqual(['review']);
  });

  it('treats an empty list as calling nothing, but still reports what the text names', () => {
    const review = skill('review');
    const ship = skill('ship', [], { calls: [review.file] });
    const calls = callsOf(ship, [ship, review]);
    expect(calls.skills).toEqual([]);
    expect(calls.unlisted.map(s => s.name)).toEqual(['review']);
  });

  it('prefers your own skill over a project skill with the same name', () => {
    const other = skill('review', null, { origin: 'project' });
    other.file.path = '/h/code/app/.claude/skills/review/SKILL.md';
    const infos = [skill('ship', ['review']), other, skill('review')];
    expect(callsOf(infos[0], infos).skills.map(s => s.file.path)).toEqual([pathOf('review')]);
  });
});

describe('masterSkills', () => {
  it('returns your skills that call others and that none of your skills call, most used first', () => {
    const infos = [skill('ship', ['review']), skill('review', ['test']), skill('test'), skill('triage', ['test'])];
    const usage = new Map([[pathOf('triage'), used(5)]]);
    expect(masterSkills(infos, noSources, usage).map(s => s.name)).toEqual(['triage', 'ship']);
  });

  it('leaves out skills from someone else', () => {
    const infos = [skill('router', ['api']), skill('api')];
    expect(masterSkills(infos, new Map([[pathOf('router'), { label: 'Sam', note: '' }]]), noUsage)).toEqual([]);
  });

  it('still shows a loop that has no top', () => {
    const infos = [skill('a', ['b']), skill('b', ['a'])];
    expect(masterSkills(infos, noSources, noUsage).map(s => s.name)).toEqual(['a']);
  });
});

describe('compose', () => {
  it('repeats a skill under every parent that calls it', () => {
    const infos = [skill('ship', ['test', 'review']), skill('review', ['test']), skill('test')];
    const c = build('ship', infos);
    expect(outline(c)).toEqual(['ship', 'ship > test', 'ship > review', 'ship > review > test']);
    expect(c.depth).toBe(3);
    expect(c.nodes.filter(n => n.name === 'test').map(n => [n.key, n.level, n.copies])).toEqual([[pathOf('test'), 2, 2], [pathOf('test'), 3, 2]]);
  });

  it('flags only what sits past level four', () => {
    const infos = [skill('a', ['b']), skill('b', ['c']), skill('c', ['d']), skill('d', ['e']), skill('e')];
    const c = build('a', infos);
    expect(c.depth).toBe(5);
    expect(c.nodes.filter(n => n.overLimit).map(n => n.name)).toEqual(['e']);
  });

  it('ends a loop at the skill that comes back around, without counting it as a level', () => {
    const infos = [skill('a', ['b']), skill('b', ['c']), skill('c', ['b'])];
    const c = build('a', infos);
    expect(outline(c)).toEqual(['a', 'a > b', 'a > b > c', 'a > b > c > b']);
    expect(c.nodes.filter(n => n.loop).map(n => n.level)).toEqual([4]);
    expect(c.depth).toBe(3);
    expect(c.loops).toEqual([['b', 'c', 'b']]);
  });

  it('reports a loop and a missing name once, however many parents reach them', () => {
    const infos = [skill('top', ['x', 'y']), skill('x', ['b']), skill('y', ['b']), skill('b', ['c', 'gone']), skill('c', ['b'])];
    const c = build('top', infos);
    expect(c.loops).toEqual([['b', 'c', 'b']]);
    expect(c.missing).toEqual([{ from: 'b', name: 'gone' }]);
  });

  it('reports one loop once when parents enter it at different skills', () => {
    const infos = [skill('top', ['a', 'b', 'c']), skill('a', ['b']), skill('b', ['c']), skill('c', ['a'])];
    expect(build('top', infos).loops).toEqual([['a', 'b', 'c', 'a']]);
  });

  it('folds skills from other people into one box per parent and does not follow their calls', () => {
    const infos = [skill('ship', ['router', 'api', 'review']), skill('review', ['api']), skill('router', ['deep']), skill('api'), skill('deep')];
    const sam = { label: 'Sam', note: '' };
    const sources = new Map(['router', 'api', 'deep'].map((n): [string, FileSource] => [pathOf(n), sam]));
    const c = build('ship', infos, sources, new Map([[pathOf('router'), used(2)], [pathOf('api'), used(1)]]));
    const shared = c.nodes.filter(n => n.skill === null);
    expect(shared.map(n => [n.level, n.uses, n.members.map(m => m.name)])).toEqual([[3, 1, ['api']], [2, 3, ['api', 'router']]]);
    expect(new Set(shared.map(n => n.key)).size).toBe(2);
    expect(c.depth).toBe(3);
  });
});

describe('layoutComposition', () => {
  const infos = [skill('ship', ['review', 'fix']), skill('review', ['test', 'lint']), skill('fix', ['test']), skill('test'), skill('lint')];
  const c = build('ship', infos, noSources, new Map([[pathOf('test'), used(9)]]));
  const layout = layoutComposition(c);
  const box = (...names: string[]) => layout.boxes.get(names.map(pathOf).join('>')) as Box;

  it('gives each level a column and makes busier skills taller', () => {
    expect(box('ship', 'review').x).toBe(box('ship', 'fix').x);
    expect(box('ship').x).toBeLessThan(box('ship', 'fix').x);
    expect(box('ship', 'review', 'test').h).toBeGreaterThan(box('ship', 'review', 'lint').h);
  });

  it('keeps each parent beside its own children, apart from the next family', () => {
    const [test, lint] = [box('ship', 'review', 'test'), box('ship', 'review', 'lint')];
    const review = box('ship', 'review');
    expect(review.y + review.h / 2).toBeGreaterThan(test.y);
    expect(review.y + review.h / 2).toBeLessThan(lint.y + lint.h);
    expect(lint.y + lint.h).toBeLessThan(box('ship', 'fix', 'test').y);
  });

  it('lines a busy skill up with its only child', () => {
    const pair = [skill('ship', ['test']), skill('test')];
    const { boxes } = layoutComposition(build('ship', pair, noSources, new Map([[pathOf('ship'), used(9)]])));
    const [ship, test] = [...boxes.values()].sort((a, b) => a.x - b.x);
    expect(ship.y + ship.h / 2).toBe(test.y + test.h / 2);
  });

  it('never overlaps boxes and fits them all inside', () => {
    const boxes = [...layout.boxes.values()];
    expect(boxes).toHaveLength(c.nodes.length);
    for (const a of boxes) {
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.y + a.h).toBeLessThanOrEqual(layout.height);
      for (const b of boxes) if (a !== b && a.x === b.x) expect(a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
    }
  });
});

describe('usesLabel', () => {
  it('drops the plural for one', () => {
    expect([0, 1, 2].map(usesLabel)).toEqual(['0 uses', '1 use', '2 uses']);
  });
});
