import { select, type Selection } from 'd3-selection';
import { linkVertical } from 'd3-shape';
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import type { GraphLayout, LayoutEdge, LayoutNode, RunProgress } from '../lib/chain';

export interface ChainScene {
  layout: GraphLayout;
  progress: RunProgress;
  selected: string | null;
}

type G = Selection<SVGGElement, unknown, null, undefined>;

interface Controller {
  host: HTMLElement;
  svg: Selection<SVGSVGElement, unknown, null, undefined>;
  stage: G;
  edges: G;
  nodes: G;
  zoom: ZoomBehavior<SVGSVGElement, unknown>;
  transform: ZoomTransform;
  fitted: string | null;
  scene: ChainScene | null;
  select: (id: string) => void;
}

const controllers = new WeakMap<HTMLElement, Controller>();
const noop = () => undefined;
const FIT_PAD = 24;
const BRANCH_W = 112;
const BRANCH_H = 18;
const BRANCH_GAP = 4;

const link = linkVertical<unknown, [number, number]>().source(d => (d as unknown as { s: [number, number] }).s).target(d => (d as unknown as { t: [number, number] }).t);

function create(host: HTMLElement): Controller {
  const svg = select(host).append('svg').attr('class', 'chain-svg');
  const defs = svg.append('defs');
  for (const kind of ['plain', 'taken', 'dim']) {
    defs
      .append('marker')
      .attr('id', `chain-arrow-${kind}`)
      .attr('class', `chain-arrow ${kind}`)
      .attr('viewBox', '0 0 10 10')
      .attr('refX', 9)
      .attr('refY', 5)
      .attr('markerWidth', 7)
      .attr('markerHeight', 7)
      .attr('orient', 'auto-start-reverse')
      .append('path')
      .attr('d', 'M 0 0 L 10 5 L 0 10 z');
  }
  const stage = svg.append('g').attr('class', 'chain-stage');
  const edges = stage.append('g').attr('class', 'chain-edges');
  const nodes = stage.append('g').attr('class', 'chain-nodes');
  const c: Controller = { host, svg, stage, edges, nodes, zoom: zoom<SVGSVGElement, unknown>(), transform: zoomIdentity, fitted: null, scene: null, select: noop };
  c.zoom
    .scaleExtent([0.3, 2.5])
    .on('zoom', event => {
      c.transform = event.transform;
      stage.attr('transform', c.transform.toString());
    });
  svg.call(c.zoom);
  svg.on('dblclick.zoom', null);
  controllers.set(host, c);
  return c;
}

function fit(c: Controller, animate: boolean): void {
  if (!c.scene) return;
  const { width, height } = c.scene.layout;
  const w = c.host.clientWidth || width;
  const h = c.host.clientHeight || height;
  const k = Math.min(1.1, (w - FIT_PAD * 2) / width, (h - FIT_PAD * 2) / height);
  const t = zoomIdentity.translate((w - width * k) / 2, (h - height * k) / 2).scale(k);
  const target = animate ? c.svg.transition().duration(350) : c.svg;
  (target as Selection<SVGSVGElement, unknown, null, undefined>).call(c.zoom.transform, t);
}

const edgeState = (e: LayoutEdge, p: RunProgress): string => {
  if (p.takenEdges.has(e.id)) return 'taken';
  const from = p.statuses[e.from];
  if (from === 'done' && p.takenEdges.size) return 'dim';
  return 'plain';
};

function edgePath(e: LayoutEdge, by: Map<string, LayoutNode>): string {
  const a = by.get(e.from);
  const b = by.get(e.to);
  if (!a || !b) return '';
  if (e.from === e.to) {
    const side = loopSide(a, by);
    const x = a.x + (a.w / 2) * side;
    const y = a.y;
    return `M ${x} ${y - 10} C ${x + 44 * side} ${y - 34}, ${x + 44 * side} ${y + 34}, ${x} ${y + 10}`;
  }
  if (e.loop) {
    const sx = a.x + a.w / 2;
    const tx = b.x + b.w / 2;
    const bulge = Math.max(sx, tx) + 60;
    return `M ${sx} ${a.y} C ${bulge} ${a.y}, ${bulge} ${b.y}, ${tx} ${b.y}`;
  }
  if (a.y === b.y) {
    const dir = b.x > a.x ? 1 : -1;
    const sx = a.x + (a.w / 2) * dir;
    const tx = b.x - (b.w / 2) * dir;
    if (Math.abs(b.x - a.x) <= COL_GAP_MAX) return `M ${sx} ${a.y} L ${tx} ${b.y}`;
    const dip = a.y + a.h / 2 + 46;
    return `M ${a.x} ${a.y + a.h / 2} C ${a.x} ${dip}, ${b.x} ${dip}, ${b.x} ${b.y + b.h / 2}`;
  }
  return link({ s: [a.x, a.y + a.h / 2], t: [b.x, b.y - b.h / 2] } as unknown as [number, number]) ?? '';
}

const COL_GAP_MAX = 210;

function loopSide(a: LayoutNode, by: Map<string, LayoutNode>): number {
  const rightNeighbour = [...by.values()].some(n => n.y === a.y && n.x > a.x && n.x - a.x < COL_GAP_MAX);
  return rightNeighbour ? -1 : 1;
}

function labelPoint(e: LayoutEdge, by: Map<string, LayoutNode>): [number, number] {
  const a = by.get(e.from);
  const b = by.get(e.to);
  if (!a || !b) return [0, 0];
  if (e.from === e.to) return [a.x + (a.w / 2 + 44) * loopSide(a, by), a.y];
  if (e.loop) return [Math.max(a.x + a.w / 2, b.x + b.w / 2) + 52, (a.y + b.y) / 2];
  if (a.y === b.y) {
    if (Math.abs(b.x - a.x) <= COL_GAP_MAX) return [(a.x + b.x) / 2, a.y - 12];
    return [(a.x + b.x) / 2, a.y + a.h / 2 + 36];
  }
  return [(a.x + b.x) / 2, (a.y + a.h / 2 + b.y - b.h / 2) / 2];
}

const nodeClass = (n: LayoutNode, scene: ChainScene): string => {
  const parts = ['chain-node', n.kind, scene.progress.statuses[n.id] ?? 'idle'];
  if (n.id === scene.selected) parts.push('selected');
  if (n.id === scene.progress.current) parts.push('current');
  return parts.join(' ');
};

function update(c: Controller, scene: ChainScene): void {
  const previous = c.scene;
  c.scene = scene;
  const { layout, progress } = scene;
  const by = new Map(layout.nodes.map(n => [n.id, n]));

  const edges = c.edges.selectAll<SVGGElement, LayoutEdge>('g.chain-edge').data(layout.edges, e => e.id);
  const edgesEnter = edges.enter().append('g');
  edgesEnter.append('path').attr('class', 'chain-edge-line');
  edgesEnter.append('rect').attr('class', 'chain-edge-label-bg').attr('rx', 4);
  edgesEnter.append('text').attr('class', 'chain-edge-label').attr('dy', '0.32em').attr('text-anchor', 'middle');
  const allEdges = edgesEnter.merge(edges).attr('class', e => `chain-edge ${e.kind} ${e.loop ? 'loop' : ''} ${edgeState(e, progress)}`);
  allEdges.select('path.chain-edge-line').attr('d', e => edgePath(e, by)).attr('marker-end', e => `url(#chain-arrow-${edgeState(e, progress)})`);
  allEdges
    .select<SVGTextElement>('text.chain-edge-label')
    .text(e => e.label ?? '')
    .attr('x', e => labelPoint(e, by)[0])
    .attr('y', e => labelPoint(e, by)[1]);
  allEdges.select<SVGRectElement>('rect.chain-edge-label-bg').each(function (e) {
    const text = select(this.parentElement).select<SVGTextElement>('text.chain-edge-label').node();
    const box = text && e.label ? text.getBBox() : null;
    select(this)
      .attr('x', box ? box.x - 4 : 0)
      .attr('y', box ? box.y - 2 : 0)
      .attr('width', box ? box.width + 8 : 0)
      .attr('height', box ? box.height + 4 : 0)
      .attr('visibility', box ? 'visible' : 'hidden');
  });
  edges.exit().remove();

  const nodes = c.nodes.selectAll<SVGGElement, LayoutNode>('g.chain-node').data(layout.nodes, n => n.id);
  const enter = nodes
    .enter()
    .append('g')
    .on('click', (_event: MouseEvent, n) => c.select(n.id));
  enter.append('rect').attr('class', 'chain-halo');
  enter.append('rect').attr('class', 'chain-box');
  enter.filter(n => n.kind === 'gate').append('path').attr('class', 'chain-gate-mark').attr('d', 'M 0 -9 L 9 0 L 0 9 L -9 0 Z');
  enter.filter(n => n.kind === 'gate').append('text').attr('class', 'chain-gate-pause').attr('dy', '0.34em').attr('text-anchor', 'middle').text('||');
  enter.append('text').attr('class', 'chain-label').attr('dy', '0.34em').attr('text-anchor', 'middle');
  enter.append('g').attr('class', 'chain-branches');
  const all = enter.merge(nodes).attr('class', n => nodeClass(n, scene)).attr('transform', n => `translate(${n.x},${n.y})`);
  all.select('rect.chain-halo').attr('x', n => -n.w / 2 - 5).attr('y', n => -n.h / 2 - 5).attr('width', n => n.w + 10).attr('height', n => n.h + 10).attr('rx', n => (n.kind === 'step' || n.kind === 'gate' ? 11 : n.h / 2 + 5));
  all.select('rect.chain-box').attr('x', n => -n.w / 2).attr('y', n => -n.h / 2).attr('width', n => n.w).attr('height', n => n.h).attr('rx', n => (n.kind === 'step' || n.kind === 'gate' ? 7 : n.h / 2));
  all.select('path.chain-gate-mark').attr('transform', n => `translate(${-n.w / 2 + 16},0)`);
  all.select('text.chain-gate-pause').attr('transform', n => `translate(${-n.w / 2 + 16},0)`);
  all.select('text.chain-label').text(n => n.label).attr('x', n => (n.kind === 'gate' ? 12 : 0));
  all.select<SVGGElement>('g.chain-branches').each(function (n) {
    const branches = progress.branches[n.id] ?? [];
    const g = select(this);
    const items = g.selectAll<SVGGElement, RunProgress['branches'][string][number]>('g.chain-branch').data(branches, b => b.name);
    const be = items.enter().append('g');
    be.append('path').attr('class', 'chain-branch-link');
    be.append('rect').attr('class', 'chain-branch-box').attr('rx', 9).attr('width', BRANCH_W).attr('height', BRANCH_H);
    be.append('text').attr('class', 'chain-branch-label').attr('dy', '0.34em').attr('x', 10).attr('y', BRANCH_H / 2);
    const total = branches.length * BRANCH_H + (branches.length - 1) * BRANCH_GAP;
    const merged = be.merge(items).attr('class', b => `chain-branch ${b.status}`);
    merged.attr('transform', (_b, i) => `translate(${n.w / 2 + 22},${-total / 2 + i * (BRANCH_H + BRANCH_GAP)})`);
    merged.select('path.chain-branch-link').attr('d', (_b, i) => {
      const y = BRANCH_H / 2;
      const fromY = total / 2 - i * (BRANCH_H + BRANCH_GAP);
      return `M -22 ${fromY} C -10 ${fromY}, -10 ${y}, 0 ${y}`;
    });
    merged.select('text.chain-branch-label').text(b => b.name);
    items.exit().remove();
  });
  nodes.exit().remove();

  const shape = `${layout.width}x${layout.height}:${layout.nodes.map(n => n.id).join(',')}`;
  if (c.fitted !== shape) {
    c.fitted = shape;
    fit(c, previous !== null);
  }
}

export function renderChain(host: HTMLElement | null, scene: ChainScene, onSelect: (id: string) => void): () => void {
  if (!host) return noop;
  const c = controllers.get(host) ?? create(host);
  c.select = onSelect;
  if (c.scene !== scene) update(c, scene);
  return noop;
}

export function fitChain(host: HTMLElement | null): void {
  const c = host ? controllers.get(host) : undefined;
  if (c) fit(c, true);
}

