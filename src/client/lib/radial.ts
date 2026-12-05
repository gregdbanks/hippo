import { toolId, type SkillInfo, type ToolInfo, type TreeFile, type TreeFolder, type TreeNode, type TreeTool } from './configmap';

export interface Polar {
  angle: number;
  radius: number;
}

export interface RadialNode extends Polar {
  id: string;
  node: TreeNode;
  parentId: string | null;
  depth: number;
  span: number;
  open: boolean;
  closed: boolean;
  leaves: number;
}

export interface RadialLayout {
  nodes: RadialNode[];
  byId: Map<string, RadialNode>;
  rings: number[];
}

export interface LayoutOptions {
  ring: number;
  minArc: number;
}

export interface RadialEdge {
  from: string;
  to: string;
  kind: 'call' | 'tool';
}

const DEFAULT_LAYOUT: LayoutOptions = { ring: 150, minArc: 20 };
const CHAR_PX = 6.6;
const LABEL_RESERVE = 24;

interface Draft {
  node: TreeNode;
  parent: Draft | null;
  depth: number;
  children: Draft[];
  leaves: number;
  open: boolean;
  closed: boolean;
  angle: number;
  span: number;
}

type Predicate = (id: string) => boolean;

function draft(node: TreeNode, parent: Draft | null, depth: number, isOpen: Predicate, isVisible: Predicate): Draft {
  const d: Draft = { node, parent, depth, children: [], leaves: 1, open: false, closed: false, angle: 0, span: 0 };
  if (node.type === 'folder') {
    const kids = node.children.filter(c => isVisible(c.id));
    const open = depth === 0 || isOpen(node.id);
    d.open = open && kids.length > 0;
    d.closed = !open && kids.length > 0;
    if (open) d.children = kids.map(k => draft(k, d, depth + 1, isOpen, isVisible));
  }
  if (d.children.length) d.leaves = d.children.reduce((n, c) => n + c.leaves, 0);
  return d;
}

function spread(d: Draft, start: number, span: number): void {
  d.span = span;
  d.angle = start + span / 2;
  let at = start;
  for (const child of d.children) {
    const part = (span * child.leaves) / d.leaves;
    spread(child, at, part);
    at += part;
  }
}

function flatten(d: Draft, out: Draft[]): Draft[] {
  out.push(d);
  d.children.forEach(c => flatten(c, out));
  return out;
}

export function layoutRadial(root: TreeFolder, isOpen: Predicate, isVisible: Predicate, opts: LayoutOptions = DEFAULT_LAYOUT): RadialLayout {
  const top = draft(root, null, 0, isOpen, isVisible);
  spread(top, 0, 2 * Math.PI);
  top.angle = 0;
  const drafts = flatten(top, []);
  const minSpan: number[] = [];
  for (const d of drafts) minSpan[d.depth] = Math.min(minSpan[d.depth] ?? Infinity, d.span);
  const rings: number[] = [0];
  for (let depth = 1; depth < minSpan.length; depth += 1) {
    rings[depth] = Math.max(rings[depth - 1] + opts.ring, opts.minArc / minSpan[depth]);
  }
  const nodes = drafts.map<RadialNode>(d => ({
    id: d.node.id,
    node: d.node,
    parentId: d.parent?.node.id ?? null,
    depth: d.depth,
    angle: d.angle,
    radius: rings[d.depth],
    span: d.span,
    open: d.open,
    closed: d.closed,
    leaves: d.leaves,
  }));
  return { nodes, byId: new Map(nodes.map(n => [n.id, n])), rings };
}

export function toXY(angle: number, radius: number): { x: number; y: number } {
  return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius };
}

const angleGap = (a: number, b: number): number => {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return Math.min(d, 2 * Math.PI - d);
};

export function labelsToShow(nodes: RadialNode[], scale: number, minPx: number, forced: Iterable<string>): Set<string> {
  const must = new Set(forced);
  const shown = new Set<string>();
  const byDepth = new Map<number, RadialNode[]>();
  for (const n of nodes) {
    if (n.depth === 0) shown.add(n.id);
    else byDepth.set(n.depth, [...(byDepth.get(n.depth) ?? []), n]);
  }
  for (const ring of byDepth.values()) {
    const sorted = [...ring].sort((a, b) => a.angle - b.angle);
    const placed: RadialNode[] = sorted.filter(n => must.has(n.id));
    placed.forEach(n => shown.add(n.id));
    for (const n of sorted) {
      if (must.has(n.id)) continue;
      if (placed.every(p => angleGap(p.angle, n.angle) * n.radius * scale >= minPx)) {
        placed.push(n);
        shown.add(n.id);
      }
    }
  }
  return shown;
}

export function labelLimit(gap: number, scale: number, max: number): number {
  return Math.max(0, Math.min(max, Math.floor((gap - LABEL_RESERVE) / (CHAR_PX * scale))));
}

export interface SideLabel {
  dx: number;
  dy: number;
  anchor: 'start' | 'end';
  chars: number;
}

export function sideLabels(nodes: RadialNode[], nextRing: number | undefined, nodeR: number, scale: number, max: number): Map<string, SideLabel> {
  const out = new Map<string, SideLabel>();
  const gap = 15 * scale;
  const offset = nodeR + 8;
  for (const anchor of ['start', 'end'] as const) {
    const mine = nodes.filter(n => (n.angle < Math.PI) === (anchor === 'start')).map(n => ({ n, ...toXY(n.angle, n.radius) })).sort((a, b) => a.y - b.y);
    let floor = -Infinity;
    for (const { n, x, y } of mine) {
      const ly = Math.max(y, floor);
      floor = ly + gap;
      const room = nextRing === undefined ? Infinity : Math.sqrt(Math.max(0, nextRing ** 2 - ly ** 2)) - Math.abs(x) - offset - 6;
      out.set(n.id, { dx: anchor === 'start' ? offset : -offset, dy: ly - y, anchor, chars: Math.max(0, Math.min(max, Math.floor(room / (CHAR_PX * scale)))) });
    }
  }
  return out;
}

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export function labelBox(at: { x: number; y: number }, side: SideLabel, chars: number, scale: number): Box {
  const len = chars * CHAR_PX * scale;
  const x = at.x + side.dx;
  const y = at.y + side.dy;
  return { x0: side.anchor === 'start' ? x : x - len, x1: side.anchor === 'start' ? x + len : x, y0: y - 8 * scale, y1: y + 8 * scale };
}

export function radialRoom(angle: number, start: number, boxes: Box[], step: number): number {
  for (let t = 0; t <= start; t += step) {
    const { x, y } = toXY(angle, start - t);
    if (boxes.some(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)) return Math.max(0, t - step);
  }
  return start;
}

export function truncateLabel(name: string, max: number): string {
  return name.length <= max ? name : `${name.slice(0, max - 1)}…`;
}

export function fitTransform(points: Polar[], width: number, height: number, pad: number, [minScale, maxScale]: [number, number]): { k: number; x: number; y: number } {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    const { x, y } = toXY(p.angle, p.radius);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const k = Math.max(minScale, Math.min(maxScale, (width - 2 * pad) / (x1 - x0), (height - 2 * pad) / (y1 - y0)));
  return { k, x: width / 2 - (k * (x0 + x1)) / 2, y: height / 2 - (k * (y0 + y1)) / 2 };
}

export function enterPosition(prev: Map<string, Polar>, layout: RadialLayout, id: string): Polar {
  let n = layout.byId.get(id);
  while (n) {
    const was = prev.get(n.id);
    if (was) return was;
    n = n.parentId === null ? undefined : layout.byId.get(n.parentId);
  }
  return { angle: 0, radius: 0 };
}

function wheelFiles(root: TreeFolder): TreeFile[] {
  return root.children.flatMap(c => (c.type === 'folder' ? wheelFiles(c) : c.type === 'file' ? [c] : []));
}

export function skillEdges(skills: TreeFolder, skillByPath: Map<string, SkillInfo>): RadialEdge[] {
  const files = wheelFiles(skills);
  const idByPath = new Map<string, string>();
  for (const f of files) if (!idByPath.has(f.file.path)) idByPath.set(f.file.path, f.id);
  return files.flatMap(f =>
    (skillByPath.get(f.file.path)?.calls ?? [])
      .map(call => idByPath.get(call.path))
      .filter((to): to is string => to !== undefined)
      .map(to => ({ from: f.id, to, kind: 'call' as const })),
  );
}

function wheelTools(root: TreeFolder): TreeTool[] {
  return root.children.flatMap(c => (c.type === 'folder' ? wheelTools(c) : c.type === 'tool' ? [c] : []));
}

export function withToolRing(skills: TreeFolder, tools: TreeFolder): TreeFolder {
  const leaves = wheelTools(tools);
  if (leaves.length === 0) return skills;
  return { ...skills, children: [...skills.children, { ...tools, children: leaves }] };
}

export function toolEdges(skills: TreeFolder, tools: ToolInfo[]): RadialEdge[] {
  const fromSkills = wheelFiles(skills).flatMap(f => f.file.uses.filter(u => u.via === null).map(u => ({ from: f.id, to: toolId(u.path), kind: 'tool' as const })));
  const fromScripts = tools.flatMap(t => t.uses.map(path => ({ from: toolId(t.path), to: toolId(path), kind: 'tool' as const })));
  return [...fromSkills, ...fromScripts];
}

function chain(layout: RadialLayout, id: string): RadialNode[] {
  const out: RadialNode[] = [];
  for (let n = layout.byId.get(id); n; n = n.parentId === null ? undefined : layout.byId.get(n.parentId)) out.push(n);
  return out;
}

export function bundleRoute(layout: RadialLayout, from: string, to: string): RadialNode[] | null {
  const up = chain(layout, from);
  const down = chain(layout, to);
  if (up.length === 0 || down.length === 0) return null;
  const downIds = new Set(down.map(n => n.id));
  const meet = up.findIndex(n => downIds.has(n.id));
  const tail = down.slice(0, down.findIndex(n => n.id === up[meet].id)).reverse();
  return [...up.slice(0, meet + 1), ...tail];
}

export const CATEGORY_COLORS = ['#6ea8fe', '#2ec4b6', '#f472b6', '#f9a8d4', '#fbbf24', '#b07cff', '#9aa3b5', '#27ae60', '#fb923c'];

export const categoryColor = (index: number): string => CATEGORY_COLORS[index % CATEGORY_COLORS.length];

export const TOOL_COLOR = '#e3c56d';
export const MISSING_COLOR = '#f87171';

export function panToShow(point: { x: number; y: number }, view: { k: number; x: number; y: number }, width: number, height: number, margin: number): { x: number; y: number } | null {
  const sx = view.k * point.x + view.x;
  const sy = view.k * point.y + view.y;
  const dx = sx < margin ? margin - sx : sx > width - margin ? width - margin - sx : 0;
  const dy = sy < margin ? margin - sy : sy > height - margin ? height - margin - sy : 0;
  return dx === 0 && dy === 0 ? null : { x: view.x + dx, y: view.y + dy };
}
