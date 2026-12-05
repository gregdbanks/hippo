import { describe, expect, it } from 'vitest';
import type { ConfigFile } from '../types';
import type { SkillInfo, ToolInfo, TreeFile, TreeFolder, TreeTool } from '../configmap';
import { toolId } from '../configmap';
import type { RadialNode } from '../radial';
import {
  bundleRoute,
  enterPosition,
  fitTransform,
  labelBox,
  labelLimit,
  labelsToShow,
  layoutRadial,
  panToShow,
  radialRoom,
  sideLabels,
  skillEdges,
  toXY,
  toolEdges,
  truncateLabel,
  withToolRing,
} from '../radial';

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

const leaf = (id: string, over: Partial<ConfigFile> = {}): TreeFile => ({ type: 'file', id, name: id.split('/').pop() ?? id, file: file(id, over), copyOf: null });

function folder(id: string, children: TreeFolder['children']): TreeFolder {
  return { type: 'folder', id, name: id.split('/').pop() ?? id, path: id, icon: 'folder', blurb: '', project: null, children, counts: {}, alwaysLoaded: 0, fileCount: 0 };
}

const all = () => true;
const none = () => false;
const openOnly = (...ids: string[]) => (id: string) => ids.includes(id);

describe('layoutRadial', () => {
  it('puts the root in the centre and always shows its children', () => {
    const root = folder('~', [leaf('~/a'), leaf('~/b')]);
    const { nodes, byId } = layoutRadial(root, none, all);
    expect(nodes.map(n => n.id)).toEqual(['~', '~/a', '~/b']);
    expect(byId.get('~')).toMatchObject({ depth: 0, angle: 0, radius: 0, parentId: null });
  });

  it('hides the children of a closed folder and marks it closed', () => {
    const root = folder('~', [folder('~/x', [leaf('~/x/1')]), leaf('~/b')]);
    const closed = layoutRadial(root, none, all);
    expect(closed.byId.has('~/x/1')).toBe(false);
    expect(closed.byId.get('~/x')).toMatchObject({ closed: true, open: false });
    const opened = layoutRadial(root, openOnly('~/x'), all);
    expect(opened.byId.has('~/x/1')).toBe(true);
    expect(opened.byId.get('~/x')).toMatchObject({ closed: false, open: true });
  });

  it('shares the circle between children by how many leaves each shows', () => {
    const root = folder('~', [folder('~/x', [leaf('~/x/1'), leaf('~/x/2'), leaf('~/x/3')]), leaf('~/b')]);
    const even = layoutRadial(root, none, all);
    expect(even.byId.get('~/x')?.angle).toBeCloseTo(Math.PI / 2);
    expect(even.byId.get('~/b')?.angle).toBeCloseTo((3 * Math.PI) / 2);
    const weighted = layoutRadial(root, openOnly('~/x'), all);
    expect(weighted.byId.get('~/x')?.angle).toBeCloseTo(0.75 * Math.PI);
    expect(weighted.byId.get('~/b')?.angle).toBeCloseTo(1.75 * Math.PI);
    expect(weighted.byId.get('~/x/1')?.angle).toBeCloseTo(0.25 * Math.PI);
    expect(weighted.byId.get('~/x/3')?.angle).toBeCloseTo(1.25 * Math.PI);
  });

  it('keeps rings at least a step apart and widens them when a ring is crowded', () => {
    const few = folder('~', [folder('~/x', [leaf('~/x/1')])]);
    const calm = layoutRadial(few, all, all, { ring: 100, minArc: 16 });
    expect(calm.byId.get('~/x')?.radius).toBe(100);
    expect(calm.byId.get('~/x/1')?.radius).toBe(200);
    const many = folder('~', Array.from({ length: 100 }, (_, i) => leaf(`~/f${i}`)));
    const crowded = layoutRadial(many, all, all, { ring: 100, minArc: 16 });
    expect(crowded.byId.get('~/f0')?.radius).toBeGreaterThanOrEqual((100 * 16) / (2 * Math.PI));
  });

  it('drops filtered out nodes and does not count them as leaves', () => {
    const root = folder('~', [folder('~/x', [leaf('~/x/1'), leaf('~/x/2')]), leaf('~/b')]);
    const visible = (id: string) => id !== '~/x/2';
    const { byId } = layoutRadial(root, all, visible);
    expect(byId.has('~/x/2')).toBe(false);
    expect(byId.get('~/x')?.leaves).toBe(1);
    expect(byId.get('~/x')?.angle).toBeCloseTo(Math.PI / 2);
  });
});

describe('toXY', () => {
  it('measures angles clockwise from the top', () => {
    expect(toXY(0, 10).x).toBeCloseTo(0);
    expect(toXY(0, 10).y).toBeCloseTo(-10);
    expect(toXY(Math.PI / 2, 10).x).toBeCloseTo(10);
    expect(toXY(Math.PI / 2, 10).y).toBeCloseTo(0);
  });
});

describe('labelsToShow', () => {
  const ring = (count: number, radius: number) => {
    const root = folder('~', Array.from({ length: count }, (_, i) => leaf(`~/f${i}`)));
    return layoutRadial(root, all, all, { ring: radius, minArc: 0 });
  };

  it('shows every label when there is room', () => {
    const { nodes } = ring(4, 100);
    expect(labelsToShow(nodes, 1, 14, []).size).toBe(5);
  });

  it('skips labels that would sit on top of a neighbour at the current zoom', () => {
    const { nodes } = ring(60, 100);
    const shown = labelsToShow(nodes, 1, 14, []);
    expect(shown.size).toBeLessThan(61);
    expect(shown.has('~')).toBe(true);
    const zoomed = labelsToShow(nodes, 3, 14, []);
    expect(zoomed.size).toBe(61);
  });

  it('always keeps the forced labels and hides the neighbours that would overlap them', () => {
    const { nodes } = ring(60, 100);
    const shown = labelsToShow(nodes, 1, 14, ['~/f1']);
    expect(shown.has('~/f1')).toBe(true);
    expect(shown.has('~/f0')).toBe(false);
    expect(shown.has('~/f2')).toBe(false);
  });
});

describe('sideLabels', () => {
  const nodeAt = (id: string, angle: number, radius: number): RadialNode => ({ id, node: leaf(id), parentId: '~', depth: 1, angle, radius, span: 1, open: true, closed: false, leaves: 1 });

  it('puts labels beside the node on the side facing away from the centre', () => {
    const right = nodeAt('r', Math.PI / 2, 150);
    const left = nodeAt('l', (3 * Math.PI) / 2, 150);
    const placed = sideLabels([right, left], 300, 11, 1, 26);
    expect(placed.get('r')).toMatchObject({ dx: 19, dy: 0, anchor: 'start' });
    expect(placed.get('l')).toMatchObject({ dx: -19, dy: 0, anchor: 'end' });
  });

  it('limits a label to the room before the next ring, scaled with the label size', () => {
    const right = nodeAt('r', Math.PI / 2, 150);
    expect(sideLabels([right], 300, 11, 1, 26).get('r')?.chars).toBe(18);
    expect(sideLabels([right], 300, 11, 2, 26).get('r')?.chars).toBe(9);
    expect(sideLabels([nodeAt('t', 0, 150)], 300, 11, 1, 26).get('t')?.chars).toBe(26);
    expect(sideLabels([right], undefined, 11, 1, 26).get('r')?.chars).toBe(26);
  });

  it('pushes labels on the same side apart so they do not stack', () => {
    const a = nodeAt('a', 0.1, 150);
    const b = nodeAt('b', 0.2, 150);
    const placed = sideLabels([b, a], 300, 11, 1, 26);
    expect(placed.get('a')?.dy).toBe(0);
    expect(placed.get('b')?.dy).toBeCloseTo(15 - (toXY(0.2, 150).y - toXY(0.1, 150).y));
  });
});

describe('radialRoom', () => {
  it('measures how far an inward label can run before it hits a horizontal label box', () => {
    expect(radialRoom(Math.PI / 2, 200, [], 6)).toBe(200);
    const box = { x0: 100, x1: 150, y0: -8, y1: 8 };
    expect(radialRoom(Math.PI / 2, 200, [box], 6)).toBe(48);
    expect(radialRoom(0, 200, [box], 6)).toBe(200);
  });
});

describe('labelBox', () => {
  it('turns a placed side label into the box its text covers', () => {
    expect(labelBox({ x: 100, y: 0 }, { dx: 19, dy: 5, anchor: 'start', chars: 26 }, 4, 1)).toEqual({ x0: 119, x1: 119 + 4 * 6.6, y0: -3, y1: 13 });
    expect(labelBox({ x: -100, y: 0 }, { dx: -19, dy: 0, anchor: 'end', chars: 26 }, 4, 2)).toEqual({ x0: -119 - 8 * 6.6, x1: -119, y0: -16, y1: 16 });
  });
});

describe('truncateLabel', () => {
  it('leaves short names alone and shortens long ones with an ellipsis', () => {
    expect(truncateLabel('CLAUDE.md', 20)).toBe('CLAUDE.md');
    expect(truncateLabel('a-very-long-skill-name-indeed', 12)).toBe('a-very-long…');
  });
});

describe('labelLimit', () => {
  it('fits as many characters as the ring gap allows at the current label scale', () => {
    expect(labelLimit(150, 1, 26)).toBe(19);
    expect(labelLimit(150, 1.6, 26)).toBe(11);
    expect(labelLimit(30, 1, 26)).toBe(0);
    expect(labelLimit(1000, 1, 26)).toBe(26);
  });
});

describe('fitTransform', () => {
  it('centres a lone node at the largest allowed scale', () => {
    expect(fitTransform([{ angle: 0, radius: 0 }], 800, 600, 50, [0.5, 1.5])).toEqual({ k: 1.5, x: 400, y: 300 });
  });

  it('scales the drawing down so it fits inside a screen pixel margin', () => {
    const t = fitTransform([{ angle: Math.PI / 2, radius: 300 }, { angle: (3 * Math.PI) / 2, radius: 300 }], 400, 600, 50, [0.25, 1.5]);
    expect(t.k).toBeCloseTo(300 / 600);
    expect(t.x).toBeCloseTo(200);
    expect(t.y).toBeCloseTo(300);
  });

  it('never shrinks below the minimum scale, letting a huge drawing overflow instead', () => {
    const t = fitTransform([{ angle: Math.PI / 2, radius: 3000 }, { angle: (3 * Math.PI) / 2, radius: 3000 }], 400, 600, 50, [0.5, 1.5]);
    expect(t.k).toBe(0.5);
    expect(t.x).toBeCloseTo(200);
    expect(t.y).toBeCloseTo(300);
  });
});

describe('enterPosition', () => {
  it('starts a new node where its nearest remembered ancestor was', () => {
    const root = folder('~', [folder('~/x', [folder('~/x/y', [leaf('~/x/y/1')])])]);
    const layout = layoutRadial(root, all, all);
    const prev = new Map([['~/x', { angle: 1, radius: 100 }]]);
    expect(enterPosition(prev, layout, '~/x/y/1')).toEqual({ angle: 1, radius: 100 });
    expect(enterPosition(new Map(), layout, '~/x/y/1')).toEqual({ angle: 0, radius: 0 });
  });
});

describe('skill wheel', () => {
  const a = '/h/.claude/skills/a/SKILL.md';
  const b = '/h/.claude/skills/b/SKILL.md';
  const c = '/h/.claude/skills/c/SKILL.md';
  const skillFile = (path: string): TreeFile => ({ type: 'file', id: `skills/${path.includes('/a/') || path.includes('/b/') ? 'ship' : 'verify'}/${path}`, name: path.split('/')[4], file: file(path, { kind: 'skill' }), copyOf: null });
  const skills: TreeFolder = { ...folder('skills', [
    { ...folder('skills/ship', [skillFile(a), skillFile(b)]), path: null },
    { ...folder('skills/verify', [skillFile(c)]), path: null },
  ]), path: null };
  const info = (path: string, calls: string[]): SkillInfo => ({ file: file(path, { kind: 'skill' }), name: path.split('/')[4], category: 'ship', origin: 'personal', plugin: null, calls: calls.map(p => file(p, { kind: 'skill' })), calledBy: [], triggers: [], copyOf: null });
  const byPath = new Map<string, SkillInfo>([[a, info(a, [b, c])], [b, info(b, [])], [c, info(c, ['/h/elsewhere/SKILL.md'])]]);

  it('turns skill calls into edges between wheel nodes and drops calls to skills not on the wheel', () => {
    expect(skillEdges(skills, byPath)).toEqual([
      { from: `skills/ship/${a}`, to: `skills/ship/${b}`, kind: 'call' },
      { from: `skills/ship/${a}`, to: `skills/verify/${c}`, kind: 'call' },
    ]);
  });

  const lint = '/h/notes-tools/lint_notes.py';
  const rules = '/h/notes-tools/lint-rules.json';
  const toolInfo = (path: string, over: Partial<ToolInfo> = {}): ToolInfo => ({ path, name: path.split('/').pop() ?? path, folder: '/h/notes-tools', kind: 'script', exists: true, usedBy: [], usedByTools: [], uses: [], ...over });
  const toolLeaf = (info: ToolInfo): TreeTool => ({ type: 'tool', id: toolId(info.path), name: info.name, tool: info });
  const tools: TreeFolder = { ...folder('tools', [{ ...folder('tools//h/notes-tools', [toolLeaf(toolInfo(rules, { kind: 'data' })), toolLeaf(toolInfo(lint, { uses: [rules] }))]), path: null }]), path: null, fileCount: 2 };
  const skillsUsingTools: TreeFolder = { ...skills, children: [{ ...folder('skills/ship', [{ ...skillFile(a), file: file(a, { kind: 'skill', uses: [{ path: lint, exists: true, kind: 'script', via: null }, { path: rules, exists: true, kind: 'data', via: lint }, { path: '/h/elsewhere.sh', exists: false, kind: 'script', via: null }] }) }]), path: null }] };

  it('adds the tools as one flat outer group on the skills wheel', () => {
    const wheel = withToolRing(skillsUsingTools, tools);
    expect(wheel.children.map(c => c.id)).toEqual(['skills/ship', 'tools']);
    const ring = wheel.children[1];
    expect(ring.type === 'folder' && ring.children.map(c => c.id)).toEqual([toolId(rules), toolId(lint)]);
    expect(withToolRing(skills, { ...tools, children: [] })).toBe(skills);
  });

  it('draws tool arcs from a skill to the tools it uses directly and from a script to what it reads', () => {
    expect(toolEdges(skillsUsingTools, [toolInfo(rules, { kind: 'data' }), toolInfo(lint, { uses: [rules] })])).toEqual([
      { from: `skills/ship/${a}`, to: toolId(lint), kind: 'tool' },
      { from: `skills/ship/${a}`, to: toolId('/h/elsewhere.sh'), kind: 'tool' },
      { from: toolId(lint), to: toolId(rules), kind: 'tool' },
    ]);
    const layout = layoutRadial(withToolRing(skillsUsingTools, tools), all, all);
    expect(bundleRoute(layout, `skills/ship/${a}`, toolId(lint))?.map(n => n.id)).toEqual([`skills/ship/${a}`, 'skills/ship', 'skills', 'tools', toolId(lint)]);
  });

  it('routes an edge through the shared ancestors so arcs bundle', () => {
    const layout = layoutRadial(skills, all, all);
    expect(bundleRoute(layout, `skills/ship/${a}`, `skills/ship/${b}`)?.map(n => n.id)).toEqual([`skills/ship/${a}`, 'skills/ship', `skills/ship/${b}`]);
    expect(bundleRoute(layout, `skills/ship/${a}`, `skills/verify/${c}`)?.map(n => n.id)).toEqual([`skills/ship/${a}`, 'skills/ship', 'skills', 'skills/verify', `skills/verify/${c}`]);
    expect(bundleRoute(layoutRadial(skills, none, all), `skills/ship/${a}`, `skills/ship/${b}`)).toBeNull();
  });
});

describe('panToShow', () => {
  it('leaves the view alone when the point is already on screen', () => {
    expect(panToShow({ x: 0, y: 0 }, { k: 1, x: 400, y: 300 }, 800, 600, 60)).toBeNull();
  });

  it('pans just enough to bring an off screen point inside the margin', () => {
    expect(panToShow({ x: 1000, y: 0 }, { k: 1, x: 400, y: 300 }, 800, 600, 60)).toEqual({ x: -260, y: 300 });
    expect(panToShow({ x: 0, y: -500 }, { k: 0.5, x: 400, y: 300 }, 800, 600, 60)).toEqual({ x: 400, y: 310 });
  });
});
