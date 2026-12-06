import { polygonHull } from 'd3-polygon';
import { toolId, type SkillInfo, type ToolInfo, type TreeFile, type TreeFolder, type TreeNode, type TreeTool } from './configmap';
import { MISSING_COLOR, TOOL_COLOR, categoryColor } from './radial';
import type { ConfigFile } from './types';
import type { SizeBy } from './usage';

export type StarKind = 'skill' | 'tool' | 'file' | 'category';
export type BeamKind = 'call' | 'trigger' | 'tool';
export type ChipKind = Exclude<StarKind, 'category'>;

export interface Star {
  id: string;
  kind: StarKind;
  name: string;
  category: string | null;
  color: string;
  node: TreeNode;
  degree: number;
  members: number;
  usage: number;
  weight: number;
}

export interface Beam {
  from: string;
  to: string;
  kind: BeamKind;
}

export interface CategoryRef {
  id: string;
  name: string;
  color: string;
}

export interface Graph {
  stars: Star[];
  beams: Beam[];
  byId: Map<string, Star>;
  categories: CategoryRef[];
}

export interface GraphInput {
  skills: TreeFolder;
  tools: TreeFolder;
  skillByPath: Map<string, SkillInfo>;
  toolByPath: Map<string, ToolInfo>;
  usage?: Map<string, number>;
}

export interface XY {
  x: number;
  y: number;
}

export interface Seed extends XY {
  ax: number;
  ay: number;
}

export const FILE_COLOR = '#27ae60';

export const TYPE_CHIPS: { kind: ChipKind; label: string }[] = [
  { kind: 'skill', label: 'Skills' },
  { kind: 'tool', label: 'Tools' },
  { kind: 'file', label: 'Instructions & rules' },
];

export const BEAM_LEGEND: { kind: BeamKind; label: string }[] = [
  { kind: 'call', label: 'calls' },
  { kind: 'trigger', label: 'triggers' },
  { kind: 'tool', label: 'uses tool' },
];

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const SPREAD = 16;

const skillFiles = (cat: TreeFolder): TreeFile[] => cat.children.filter((c): c is TreeFile => c.type === 'file');

const toolLeaves = (root: TreeFolder): TreeTool[] => root.children.flatMap(c => (c.type === 'folder' ? toolLeaves(c) : c.type === 'tool' ? [c] : []));

const toolBeams = (from: string, f: ConfigFile): Beam[] => f.uses.filter(u => u.via === null).map(u => ({ from, to: toolId(u.path), kind: 'tool' }));

const fileStar = (f: ConfigFile): Star => ({ id: f.path, kind: 'file', name: f.path.split('/').slice(-2).join('/'), category: null, color: FILE_COLOR, node: { type: 'file', id: f.path, name: f.name, file: f, copyOf: null }, degree: 0, members: 0, usage: 0, weight: 0 });

export function buildGraph(input: GraphInput, folded: Set<string>, sizeBy: SizeBy = 'links'): Graph {
  const categories = input.skills.children.filter((c): c is TreeFolder => c.type === 'folder');
  const stars: Star[] = [];
  const idByPath = new Map<string, string>();
  const aliases = new Map<string, string>();
  const usageOf = (f: TreeFile): number => input.usage?.get(f.file.path) ?? 0;
  categories.forEach((cat, i) => {
    const color = categoryColor(i);
    const files = skillFiles(cat);
    for (const f of files) {
      if (!idByPath.has(f.file.path)) idByPath.set(f.file.path, f.id);
      aliases.set(f.id, folded.has(cat.id) ? cat.id : f.id);
    }
    if (folded.has(cat.id)) stars.push({ id: cat.id, kind: 'category', name: cat.name, category: cat.id, color, node: cat, degree: 0, members: files.length, usage: files.reduce((n, f) => n + usageOf(f), 0), weight: 0 });
    else for (const f of files) stars.push({ id: f.id, kind: 'skill', name: f.name, category: cat.id, color, node: f, degree: 0, members: 0, usage: usageOf(f), weight: 0 });
  });
  for (const t of toolLeaves(input.tools)) stars.push({ id: t.id, kind: 'tool', name: t.name, category: null, color: t.tool.exists ? TOOL_COLOR : MISSING_COLOR, node: t, degree: 0, members: 0, usage: 0, weight: 0 });
  const triggerFiles = new Map<string, ConfigFile>();
  for (const cat of categories) for (const f of skillFiles(cat)) for (const t of input.skillByPath.get(f.file.path)?.triggers ?? []) triggerFiles.set(t.path, t);
  for (const f of triggerFiles.values()) stars.push(fileStar(f));

  const raw: Beam[] = [];
  for (const cat of categories) {
    for (const f of skillFiles(cat)) {
      const info = input.skillByPath.get(f.file.path);
      for (const call of info?.calls ?? []) {
        const to = idByPath.get(call.path);
        if (to) raw.push({ from: f.id, to, kind: 'call' });
      }
      for (const t of info?.triggers ?? []) raw.push({ from: t.path, to: f.id, kind: 'trigger' });
      raw.push(...toolBeams(f.id, f.file));
    }
  }
  for (const f of triggerFiles.values()) raw.push(...toolBeams(f.path, f));
  for (const t of input.toolByPath.values()) for (const path of t.uses) raw.push({ from: toolId(t.path), to: toolId(path), kind: 'tool' });

  const byId = new Map(stars.map(s => [s.id, s]));
  const seen = new Set<string>();
  const beams: Beam[] = [];
  for (const b of raw) {
    const from = aliases.get(b.from) ?? b.from;
    const to = aliases.get(b.to) ?? b.to;
    const key = `${from}>${to}>${b.kind}`;
    if (from === to || seen.has(key) || !byId.has(from) || !byId.has(to)) continue;
    seen.add(key);
    beams.push({ from, to, kind: b.kind });
    (byId.get(from) as Star).degree += 1;
    (byId.get(to) as Star).degree += 1;
  }
  for (const s of stars) s.weight = sizeBy === 'usage' ? s.usage : s.degree;
  return { stars, beams, byId, categories: categories.map((c, i) => ({ id: c.id, name: c.name, color: categoryColor(i) })) };
}

export const labelFor = (star: Star): string => (star.kind === 'skill' ? `/${star.name}` : star.name);

export function neighbours(graph: Graph, id: string): Set<string> {
  const out = new Set<string>();
  for (const b of graph.beams) {
    if (b.from === id) out.add(b.to);
    if (b.to === id) out.add(b.from);
  }
  return out;
}

const spiral = (ax: number, ay: number, j: number): XY => ({ x: ax + SPREAD * Math.sqrt(j) * Math.cos(j * GOLDEN), y: ay + SPREAD * Math.sqrt(j) * Math.sin(j * GOLDEN) });

function meanAnchor(graph: Graph, anchors: Map<string, XY>, id: string, shrink: number): XY | null {
  const near = [...neighbours(graph, id)].map(n => anchors.get(n)).filter((a): a is XY => a !== undefined);
  if (near.length === 0) return null;
  return { x: (near.reduce((s, a) => s + a.x, 0) / near.length) * shrink, y: (near.reduce((s, a) => s + a.y, 0) / near.length) * shrink };
}

export const anchorRadius = (stars: number): number => Math.min(420, Math.max(180, 120 + 6 * stars));

export function seedPositions(graph: Graph, radius = anchorRadius(graph.stars.length)): Map<string, Seed> {
  const anchors = new Map<string, XY>();
  const n = graph.categories.length;
  graph.categories.forEach((cat, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
    const at = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius * 0.8 };
    for (const s of graph.stars) if (s.category === cat.id) anchors.set(s.id, at);
  });
  const rest = graph.stars.filter(s => s.category === null);
  for (const pass of [0, 1]) {
    const found = new Map<string, XY>();
    for (const s of rest) {
      if (anchors.has(s.id)) continue;
      const at = meanAnchor(graph, anchors, s.id, pass === 0 ? (s.kind === 'tool' ? 0.55 : 0.4) : 1);
      if (at) found.set(s.id, at);
    }
    found.forEach((at, id) => anchors.set(id, at));
  }
  const seeds = new Map<string, Seed>();
  const counts = new Map<string, number>();
  for (const s of graph.stars) {
    const a = anchors.get(s.id) ?? { x: 0, y: 0 };
    const group = s.category ?? s.kind;
    const j = s.kind === 'category' ? 0 : counts.get(group) ?? 0;
    counts.set(group, j + 1);
    seeds.set(s.id, { ...spiral(a.x, a.y, j), ax: a.x, ay: a.y });
  }
  return seeds;
}

export function entryPoint(star: Star, seed: Seed, prev: Map<string, XY>, prevStars: Star[]): XY {
  const was = prev.get(star.id);
  if (was) return was;
  if (star.kind === 'category') {
    const members = prevStars.filter(s => s.kind === 'skill' && s.category === star.id).map(s => prev.get(s.id)).filter((p): p is XY => p !== undefined);
    if (members.length) return { x: members.reduce((s, p) => s + p.x, 0) / members.length, y: members.reduce((s, p) => s + p.y, 0) / members.length };
  }
  const cat = star.category ? prev.get(star.category) : undefined;
  if (star.kind === 'skill' && cat) return { x: cat.x + seed.x - seed.ax, y: cat.y + seed.y - seed.ay };
  return { x: seed.x, y: seed.y };
}

export function starIdFor(graph: Graph, selected: string | null): string | null {
  if (selected === null) return null;
  if (graph.byId.has(selected)) return selected;
  const byPath = graph.stars.find(s => s.node.type === 'file' && s.node.file.path === selected);
  if (byPath) return byPath.id;
  const cat = graph.stars.find(s => s.kind === 'category' && s.node.type === 'folder' && s.node.children.some(c => c.id === selected || (c.type === 'file' && c.file.path === selected)));
  return cat?.id ?? null;
}

export const labelBudget = (width: number, height: number): number => Math.min(40, Math.max(6, Math.floor((width * height) / 20000)));

export function labelThreshold(degrees: number[], max: number): number {
  if (degrees.length <= max) return 0;
  const sorted = [...degrees].sort((a, b) => b - a);
  const edge = sorted[max - 1];
  return sorted.filter(d => d >= edge).length <= max ? edge : edge + 1;
}

export const starRadius = (star: Star): number => (star.kind === 'category' ? 14 + 2 * Math.sqrt(star.members) : 4.5 + 2.2 * Math.sqrt(star.weight));

export const settleTicks = (alphaMin: number, alphaDecay: number): number => Math.ceil(Math.log(alphaMin) / Math.log(1 - alphaDecay));

export interface Disc extends XY {
  r: number;
}

export function hullPath(points: Disc[], pad: number): string | null {
  const corners = points.flatMap<[number, number]>(p => [[p.x - p.r - pad, p.y - p.r - pad], [p.x + p.r + pad, p.y - p.r - pad], [p.x - p.r - pad, p.y + p.r + pad], [p.x + p.r + pad, p.y + p.r + pad]]);
  const hull = polygonHull(corners);
  return hull ? `M${hull.map(([x, y]) => `${x},${y}`).join('L')}Z` : null;
}

export function hullLabelAt(points: Disc[]): XY {
  return { x: points.reduce((s, p) => s + p.x, 0) / points.length, y: Math.min(...points.map(p => p.y - p.r)) - 22 };
}

export interface Extent {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function screenBounds(items: Extent[], k: number): { x0: number; x1: number; y0: number; y1: number } {
  return {
    x0: Math.min(...items.map(e => k * e.x0 - e.left)),
    x1: Math.max(...items.map(e => k * e.x1 + e.right)),
    y0: Math.min(...items.map(e => k * e.y0 - e.top)),
    y1: Math.max(...items.map(e => k * e.y1 + e.bottom)),
  };
}

export function fitExtents(items: Extent[], width: number, height: number, pad: number, [minScale, maxScale]: [number, number]): { k: number; x: number; y: number } {
  if (items.length === 0) return { k: 1, x: width / 2, y: height / 2 };
  let k = maxScale;
  for (let i = 0; i < 60; i += 1) {
    const b = screenBounds(items, k);
    const next = Math.max(minScale, Math.min(maxScale, k * Math.min((width - 2 * pad) / (b.x1 - b.x0), (height - 2 * pad) / (b.y1 - b.y0))));
    if (Math.abs(next - k) < 1e-9) break;
    k = next;
  }
  const b = screenBounds(items, k);
  return { k, x: width / 2 - (b.x0 + b.x1) / 2, y: height / 2 - (b.y0 + b.y1) / 2 };
}
