import { describe, expect, it } from 'vitest';
import type { ConfigFile } from '../types';
import { toolId, type SkillInfo, type ToolInfo, type TreeFile, type TreeFolder, type TreeTool } from '../configmap';
import {
  anchorRadius,
  buildGraph,
  entryPoint,
  fitExtents,
  hullLabelAt,
  hullPath,
  labelBudget,
  labelFor,
  labelThreshold,
  neighbours,
  seedPositions,
  settleTicks,
  starIdFor,
  starRadius,
  type Graph,
  type Star,
} from '../constellation';

function file(path: string, over: Partial<ConfigFile> = {}): ConfigFile {
  const parts = path.split('/');
  return {
    path,
    name: parts[parts.length - 1],
    tool: 'claude',
    kind: 'instructions',
    loading: 'always',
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

function folder(id: string, children: TreeFolder['children']): TreeFolder {
  return { type: 'folder', id, name: id.split('/').pop() ?? id, path: null, icon: 'folder', blurb: '', project: null, children, counts: {}, alwaysLoaded: 0, fileCount: children.length };
}

const home = '/h';
const shipIt = file(`${home}/.claude/skills/ship-it/SKILL.md`, { kind: 'skill', name: 'ship-it' });
const review = file(`${home}/.claude/skills/review/SKILL.md`, { kind: 'skill', name: 'review', uses: [{ path: `${home}/bin/lint.sh`, exists: true, kind: 'script', via: null }] });
const testIt = file(`${home}/.claude/skills/test-it/SKILL.md`, { kind: 'skill', name: 'test-it' });
const claudeMd = file(`${home}/.claude/CLAUDE.md`);

const skillLeaf = (cat: string, f: ConfigFile): TreeFile => ({ type: 'file', id: `skills/${cat}/${f.path}`, name: f.name, file: f, copyOf: null });

const info = (f: ConfigFile, category: string, over: Partial<SkillInfo> = {}): SkillInfo => ({ file: f, name: f.name, category, origin: 'personal', plugin: null, calls: [], calledBy: [], triggers: [], copyOf: null, ...over });

const lint = `${home}/bin/lint.sh`;
const rules = `${home}/bin/rules.json`;
const toolInfo = (path: string, over: Partial<ToolInfo> = {}): ToolInfo => ({ path, name: path.split('/').pop() ?? path, folder: `${home}/bin`, kind: 'script', exists: true, usedBy: [], usedByTools: [], uses: [], ...over });
const toolLeaf = (t: ToolInfo): TreeTool => ({ type: 'tool', id: toolId(t.path), name: t.name, tool: t });
const lintInfo = toolInfo(lint, { usedBy: [review], uses: [rules] });
const rulesInfo = toolInfo(rules, { kind: 'data', usedByTools: [lint] });

const skills = folder('skills', [
  folder('skills/ship', [skillLeaf('ship', shipIt), skillLeaf('ship', review)]),
  folder('skills/verify', [skillLeaf('verify', testIt)]),
]);
const tools = folder('tools', [folder(`tools/${home}/bin`, [toolLeaf(lintInfo), toolLeaf(rulesInfo)])]);
const skillByPath = new Map<string, SkillInfo>([
  [shipIt.path, info(shipIt, 'ship', { calls: [review], triggers: [claudeMd] })],
  [review.path, info(review, 'ship', { calledBy: [shipIt], triggers: [claudeMd] })],
  [testIt.path, info(testIt, 'verify')],
]);
const toolByPath = new Map<string, ToolInfo>([[lint, lintInfo], [rules, rulesInfo]]);
const input = { skills, tools, skillByPath, toolByPath };

const SHIP_IT = `skills/ship/${shipIt.path}`;
const REVIEW = `skills/ship/${review.path}`;
const TEST_IT = `skills/verify/${testIt.path}`;

const unfolded = () => buildGraph(input, new Set());

const degrees = (g: Graph) => Object.fromEntries(g.stars.map(s => [s.id, s.degree]));

describe('buildGraph', () => {
  it('makes a star for every skill, tool and triggering file', () => {
    const g = unfolded();
    expect(g.stars.map(s => [s.id, s.kind])).toEqual([
      [SHIP_IT, 'skill'],
      [REVIEW, 'skill'],
      [TEST_IT, 'skill'],
      [toolId(lint), 'tool'],
      [toolId(rules), 'tool'],
      [claudeMd.path, 'file'],
    ]);
    expect(g.categories.map(c => [c.id, c.name])).toEqual([['skills/ship', 'ship'], ['skills/verify', 'verify']]);
    expect(g.categories[0].color).toBe(g.byId.get(SHIP_IT)?.color);
    expect(g.byId.get(SHIP_IT)?.category).toBe('skills/ship');
    expect(g.byId.get(toolId(lint))?.category).toBeNull();
  });

  it('draws calls, triggers and tool uses as distinct beams', () => {
    expect(unfolded().beams).toEqual([
      { from: SHIP_IT, to: REVIEW, kind: 'call' },
      { from: claudeMd.path, to: SHIP_IT, kind: 'trigger' },
      { from: claudeMd.path, to: REVIEW, kind: 'trigger' },
      { from: REVIEW, to: toolId(lint), kind: 'tool' },
      { from: toolId(lint), to: toolId(rules), kind: 'tool' },
    ]);
  });

  it('counts in and out degree so hubs and orphans stand out', () => {
    expect(degrees(unfolded())).toEqual({ [SHIP_IT]: 2, [REVIEW]: 3, [TEST_IT]: 0, [toolId(lint)]: 2, [toolId(rules)]: 1, [claudeMd.path]: 2 });
  });

  it('folds a category into one star and merges its beams', () => {
    const g = buildGraph(input, new Set(['skills/ship']));
    expect(g.stars.map(s => s.id)).toEqual(['skills/ship', TEST_IT, toolId(lint), toolId(rules), claudeMd.path]);
    const cat = g.byId.get('skills/ship');
    expect(cat?.kind).toBe('category');
    expect(cat?.members).toBe(2);
    expect(cat?.name).toBe('ship');
    expect(g.beams).toEqual([
      { from: claudeMd.path, to: 'skills/ship', kind: 'trigger' },
      { from: 'skills/ship', to: toolId(lint), kind: 'tool' },
      { from: toolId(lint), to: toolId(rules), kind: 'tool' },
    ]);
    expect(cat?.degree).toBe(2);
  });

  it('colours skills by category index and tools by whether they exist', () => {
    const missing = { ...lintInfo, exists: false };
    const g = buildGraph({ ...input, tools: folder('tools', [folder(`tools/${home}/bin`, [toolLeaf(missing), toolLeaf(rulesInfo)])]) }, new Set());
    expect(g.byId.get(SHIP_IT)?.color).toBe(g.byId.get(REVIEW)?.color);
    expect(g.byId.get(SHIP_IT)?.color).not.toBe(g.byId.get(TEST_IT)?.color);
    expect(g.byId.get(toolId(lint))?.color).not.toBe(g.byId.get(toolId(rules))?.color);
  });
});

describe('labelFor', () => {
  it('names skills with a slash, files with their parent folder and tools by file name', () => {
    const g = unfolded();
    expect(labelFor(g.byId.get(SHIP_IT) as Star)).toBe('/ship-it');
    expect(labelFor(g.byId.get(claudeMd.path) as Star)).toBe('.claude/CLAUDE.md');
    expect(labelFor(g.byId.get(toolId(lint)) as Star)).toBe('lint.sh');
  });
});

describe('neighbours', () => {
  it('lists every star one beam away', () => {
    expect(neighbours(unfolded(), REVIEW)).toEqual(new Set([SHIP_IT, claudeMd.path, toolId(lint)]));
    expect(neighbours(unfolded(), TEST_IT)).toEqual(new Set());
  });
});

describe('seedPositions', () => {
  it('is deterministic', () => {
    const g = unfolded();
    expect(seedPositions(g)).toEqual(seedPositions(g));
  });

  it('anchors skills of one category together and apart from other categories', () => {
    const seeds = seedPositions(unfolded());
    const a = seeds.get(SHIP_IT);
    const b = seeds.get(REVIEW);
    const c = seeds.get(TEST_IT);
    expect([a?.ax, a?.ay]).toEqual([b?.ax, b?.ay]);
    expect([a?.ax, a?.ay]).not.toEqual([c?.ax, c?.ay]);
    expect([a?.x, a?.y]).not.toEqual([b?.x, b?.y]);
  });

  it('pulls tools and files toward the categories that use them, nearer the centre', () => {
    const seeds = seedPositions(unfolded());
    const ship = seeds.get(SHIP_IT);
    const tool = seeds.get(toolId(lint));
    const data = seeds.get(toolId(rules));
    const trigger = seeds.get(claudeMd.path);
    const dist = (p: { ax: number; ay: number } | undefined, q: { ax: number; ay: number } | undefined) => Math.hypot((p?.ax ?? 0) - (q?.ax ?? 0), (p?.ay ?? 0) - (q?.ay ?? 0));
    expect(dist(tool, ship)).toBeLessThan(dist(tool, seeds.get(TEST_IT)));
    expect(Math.hypot(tool?.ax ?? 0, tool?.ay ?? 0)).toBeLessThan(Math.hypot(ship?.ax ?? 0, ship?.ay ?? 0));
    expect([data?.ax, data?.ay]).toEqual([tool?.ax, tool?.ay]);
    expect(Math.hypot(trigger?.ax ?? 0, trigger?.ay ?? 0)).toBeLessThan(Math.hypot(tool?.ax ?? 0, tool?.ay ?? 0));
  });

  it('puts a folded category at its anchor', () => {
    const g = buildGraph(input, new Set(['skills/ship']));
    const cat = seedPositions(g).get('skills/ship');
    expect([cat?.x, cat?.y]).toEqual([cat?.ax, cat?.ay]);
  });
});

describe('entryPoint', () => {
  const seed = { x: 10, y: 20, ax: 100, ay: 200 };

  it('keeps a remembered position', () => {
    const star = unfolded().byId.get(SHIP_IT) as Star;
    expect(entryPoint(star, seed, new Map([[SHIP_IT, { x: 1, y: 2 }]]), [])).toEqual({ x: 1, y: 2 });
  });

  it('starts a folded category where its members were', () => {
    const before = unfolded();
    const cat = buildGraph(input, new Set(['skills/ship'])).byId.get('skills/ship') as Star;
    const prev = new Map([[SHIP_IT, { x: 0, y: 0 }], [REVIEW, { x: 40, y: 20 }]]);
    expect(entryPoint(cat, seed, prev, before.stars)).toEqual({ x: 20, y: 10 });
  });

  it('unfolds skills around where the category star was, keeping the seed spread', () => {
    const star = unfolded().byId.get(SHIP_IT) as Star;
    expect(entryPoint(star, seed, new Map([['skills/ship', { x: 5, y: 5 }]]), [])).toEqual({ x: -85, y: -175 });
  });

  it('falls back to the seed', () => {
    const star = unfolded().byId.get(SHIP_IT) as Star;
    expect(entryPoint(star, seed, new Map(), [])).toEqual({ x: 10, y: 20 });
  });
});

describe('starIdFor', () => {
  it('finds the star for a tree id, a bare file path or a tool', () => {
    const g = unfolded();
    expect(starIdFor(g, REVIEW)).toBe(REVIEW);
    expect(starIdFor(g, review.path)).toBe(REVIEW);
    expect(starIdFor(g, toolId(lint))).toBe(toolId(lint));
    expect(starIdFor(g, claudeMd.path)).toBe(claudeMd.path);
    expect(starIdFor(g, '/nowhere')).toBeNull();
    expect(starIdFor(g, null)).toBeNull();
  });

  it('points at the folded category when the skill is inside it', () => {
    const g = buildGraph(input, new Set(['skills/ship']));
    expect(starIdFor(g, REVIEW)).toBe('skills/ship');
    expect(starIdFor(g, review.path)).toBe('skills/ship');
  });
});

describe('labelBudget', () => {
  it('allows more labels on a bigger canvas, within bounds', () => {
    expect(labelBudget(358, 500)).toBe(8);
    expect(labelBudget(700, 560)).toBe(19);
    expect(labelBudget(100, 100)).toBe(6);
    expect(labelBudget(4000, 3000)).toBe(40);
  });
});

describe('labelThreshold', () => {
  it('is zero when every label fits', () => {
    expect(labelThreshold([3, 1, 0], 5)).toBe(0);
  });

  it('is the smallest degree that keeps the label count within the budget', () => {
    expect(labelThreshold([5, 3, 3, 1, 0], 2)).toBe(4);
    expect(labelThreshold([5, 3, 3, 1, 0], 3)).toBe(3);
    expect(labelThreshold([5, 3, 3, 1, 0], 4)).toBe(1);
  });
});

describe('starRadius', () => {
  it('grows with degree and is largest for folded categories', () => {
    const g = unfolded();
    const orphan = starRadius(g.byId.get(TEST_IT) as Star);
    const hub = starRadius(g.byId.get(REVIEW) as Star);
    expect(orphan).toBe(4.5);
    expect(hub).toBeGreaterThan(orphan);
    const cat = buildGraph(input, new Set(['skills/ship'])).byId.get('skills/ship') as Star;
    expect(starRadius(cat)).toBeGreaterThan(hub);
  });
});

describe('anchorRadius', () => {
  it('grows with the number of stars inside sane bounds', () => {
    expect(anchorRadius(5)).toBe(180);
    expect(anchorRadius(20)).toBe(240);
    expect(anchorRadius(500)).toBe(420);
  });
});

describe('settleTicks', () => {
  it('is how many ticks alpha takes to decay below the minimum', () => {
    expect(settleTicks(0.001, 0.03)).toBe(227);
    expect(0.97 ** 227).toBeLessThan(0.001);
    expect(0.97 ** 226).toBeGreaterThan(0.001);
  });
});

describe('hullPath', () => {
  it('wraps the points with padding and is null for none', () => {
    expect(hullPath([], 10)).toBeNull();
    const d = hullPath([{ x: 0, y: 0, r: 5 }], 10);
    expect(d?.startsWith('M')).toBe(true);
    expect(d?.endsWith('Z')).toBe(true);
  });
});

describe('hullLabelAt', () => {
  it('sits centred above the topmost star', () => {
    expect(hullLabelAt([{ x: 0, y: 0, r: 5 }, { x: 40, y: 30, r: 10 }])).toEqual({ x: 20, y: -27 });
  });
});

describe('fitExtents', () => {
  const plain = (x0: number, x1: number, y0: number, y1: number) => ({ x0, x1, y0, y1, left: 0, right: 0, top: 0, bottom: 0 });

  it('centres a lone point at the largest allowed scale', () => {
    expect(fitExtents([plain(0, 0, 0, 0)], 800, 600, 50, [0.5, 1.5])).toEqual({ k: 1.5, x: 400, y: 300 });
  });

  it('scales the drawing down to fit inside the margin', () => {
    const t = fitExtents([plain(-300, 300, 0, 0)], 400, 600, 50, [0.25, 1.5]);
    expect(t.k).toBeCloseTo(300 / 600);
    expect(t.x).toBeCloseTo(200);
    expect(t.y).toBeCloseTo(300);
  });

  it('keeps screen pixel margins such as labels inside the frame without scaling them', () => {
    const t = fitExtents([{ ...plain(-100, 100, 0, 0), right: 100 }], 400, 600, 50, [0.25, 1.5]);
    expect(t.k).toBeCloseTo(1);
    expect(t.k * -100 + t.x).toBeCloseTo(50);
    expect(t.k * 100 + t.x + 100).toBeCloseTo(350);
  });

  it('accounts for labels hanging below and above', () => {
    const t = fitExtents([{ ...plain(0, 0, -100, 100), top: 20, bottom: 30 }], 800, 300, 25, [0.25, 1.5]);
    expect(t.k).toBeCloseTo(1);
    expect(t.k * -100 + t.y - 20).toBeCloseTo(25);
    expect(t.k * 100 + t.y + 30).toBeCloseTo(275);
  });

  it('is the identity for nothing', () => {
    expect(fitExtents([], 800, 600, 50, [0.5, 1.5])).toEqual({ k: 1, x: 400, y: 300 });
  });
});

describe('size by usage', () => {
  it('weights stars by links unless usage is asked for', () => {
    const usage = new Map([[review.path, 9], [testIt.path, 4]]);
    const byLinks = buildGraph({ ...input, usage }, new Set(), 'links');
    expect(byLinks.byId.get(REVIEW)?.weight).toBe(3);
    expect(byLinks.byId.get(TEST_IT)?.weight).toBe(0);
    const byUsage = buildGraph({ ...input, usage }, new Set(), 'usage');
    expect(byUsage.byId.get(REVIEW)?.weight).toBe(9);
    expect(byUsage.byId.get(TEST_IT)?.weight).toBe(4);
    expect(byUsage.byId.get(SHIP_IT)?.weight).toBe(0);
    expect(byUsage.byId.get(toolId(lint))?.weight).toBe(0);
    expect(starRadius(byUsage.byId.get(TEST_IT) as Star)).toBeGreaterThan(starRadius(byLinks.byId.get(TEST_IT) as Star));
  });

  it('gives a folded category the usage of its members', () => {
    const usage = new Map([[review.path, 9], [shipIt.path, 1]]);
    const g = buildGraph({ ...input, usage }, new Set(['skills/ship']), 'usage');
    expect(g.byId.get('skills/ship')?.weight).toBe(10);
  });
});
