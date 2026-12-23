import { describe, expect, it } from 'vitest';
import type { ConfigFile } from '../types';
import type { FileSource, SkillInfo } from '../configmap';
import type { SkillUsage } from '../usage';
import { SHARED_ID, callsOf, compose, layoutComposition, masterSkills, usesLabel } from '../composer';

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
const levels = (c: ReturnType<typeof build>) => Object.fromEntries(c.nodes.map(n => [n.name, n.level]));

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
  it('puts a skill on its deepest level and counts its parents', () => {
    const infos = [skill('ship', ['test', 'review']), skill('review', ['test']), skill('test')];
    const c = build('ship', infos);
    expect(levels(c)).toEqual({ ship: 1, review: 2, test: 3 });
    expect(c.depth).toBe(3);
    expect(c.nodes.find(n => n.name === 'test')?.parents).toBe(2);
  });

  it('flags only what sits past level four', () => {
    const infos = [skill('a', ['b']), skill('b', ['c']), skill('c', ['d']), skill('d', ['e']), skill('e')];
    const c = build('a', infos);
    expect(c.depth).toBe(5);
    expect(c.nodes.filter(n => n.overLimit).map(n => n.name)).toEqual(['e']);
  });

  it('reports a loop and still finishes', () => {
    const infos = [skill('a', ['b']), skill('b', ['c']), skill('c', ['b'])];
    const c = build('a', infos);
    expect(levels(c)).toEqual({ a: 1, b: 2, c: 3 });
    expect(c.loops).toEqual([['b', 'c', 'b']]);
    expect(c.edges.filter(e => e.loop)).toEqual([{ from: pathOf('c'), to: pathOf('b'), loop: true }]);
  });

  it('folds skills from other people into one node and does not follow their calls', () => {
    const infos = [skill('ship', ['router', 'api']), skill('router', ['deep']), skill('api'), skill('deep')];
    const sam = { label: 'Sam', note: '' };
    const sources = new Map(['router', 'api', 'deep'].map((n): [string, FileSource] => [pathOf(n), sam]));
    const c = build('ship', infos, sources, new Map([[pathOf('router'), used(2)], [pathOf('api'), used(1)]]));
    const shared = c.nodes.find(n => n.id === SHARED_ID);
    expect(shared).toMatchObject({ level: 2, uses: 3, parents: 1 });
    expect(shared?.members.map(m => m.name)).toEqual(['api', 'router']);
    expect(c.depth).toBe(2);
    expect(c.edges).toHaveLength(1);
  });

  it('lists names that match no skill', () => {
    expect(build('ship', [skill('ship', ['gone'])]).missing).toEqual([{ from: 'ship', name: 'gone' }]);
  });
});

describe('layoutComposition', () => {
  it('gives each level a column, makes busier skills taller and never overlaps boxes', () => {
    const infos = [skill('ship', ['review', 'test']), skill('review'), skill('test')];
    const layout = layoutComposition(build('ship', infos, noSources, new Map([[pathOf('test'), used(9)]])));
    const box = (name: string) => layout.boxes.get(pathOf(name)) as { x: number; y: number; w: number; h: number };
    expect(box('review').x).toBe(box('test').x);
    expect(box('ship').x).toBeLessThan(box('test').x);
    expect(box('test').h).toBeGreaterThan(box('review').h);
    const [top, bottom] = [box('review'), box('test')].sort((a, b) => a.y - b.y);
    expect(top.y + top.h).toBeLessThan(bottom.y);
    expect(layout.height).toBeGreaterThanOrEqual(bottom.y + bottom.h);
  });
});

describe('usesLabel', () => {
  it('drops the plural for one', () => {
    expect([0, 1, 2].map(usesLabel)).toEqual(['0 uses', '1 use', '2 uses']);
  });
});
