import { select, type Selection } from 'd3-selection';
import { curveBundle, lineRadial, linkRadial } from 'd3-shape';
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { transition } from 'd3-transition';
import type { TreeNode } from '../lib/configmap';
import { bundleRoute, enterPosition, fitTransform, labelBox, labelLimit, labelsToShow, panToShow, radialRoom, sideLabels, toXY, truncateLabel, type Box, type Polar, type RadialEdge, type RadialLayout, type RadialNode, type SideLabel } from '../lib/radial';

export interface RadialScene {
  wheel: 'files' | 'skills';
  layout: RadialLayout;
  edges: RadialEdge[];
  colors: Map<string, string>;
  selected: string | null;
  calls: Map<string, number>;
  tip: (node: TreeNode) => string[];
}

export interface RadialHandlers {
  select: (id: string) => void;
  toggle: (id: string) => void;
}

type G = Selection<SVGGElement, unknown, null, undefined>;

interface Controller {
  host: HTMLElement;
  svg: Selection<SVGSVGElement, unknown, null, undefined>;
  stage: G;
  links: G;
  deps: G;
  nodes: G;
  tip: HTMLDivElement;
  zoom: ZoomBehavior<SVGSVGElement, unknown>;
  transform: ZoomTransform;
  prev: Map<string, Polar>;
  scene: RadialScene | null;
  shape: string;
  hovered: string | null;
  handlers: RadialHandlers;
}

const controllers = new WeakMap<HTMLElement, Controller>();
const noop = () => undefined;
const DURATION = 450;
const LABEL_PX = 15;
const MAX_LABEL = 26;
const MIN_LABEL = 4;
const FIT_PAD = 100;
const FIT_SCALE: [number, number] = [0.5, 1.4];
const CENTER_R = 22;

const nodeRadius = (n: RadialNode, calls: Map<string, number>): number => {
  if (n.depth === 0) return CENTER_R;
  if (n.node.type === 'folder') return 11;
  if (n.node.type === 'file' && n.node.file.kind === 'skill') return 4.5 + Math.min(calls.get(n.id) ?? 0, 4) * 1.2;
  return 5;
};

const iconOf = (n: RadialNode): string | null => {
  if (n.node.type === 'folder') return n.node.icon;
  if (n.node.type === 'link') return 'link';
  return null;
};

const degrees = (angle: number) => (angle * 180) / Math.PI - 90;

const labelScale = (k: number): number => Math.min(2.5, Math.max(0.7, 1 / k));

function labelPlacement(n: RadialNode, calls: Map<string, number>, k: number): { transform: string; anchor: string } {
  const flip = n.angle > Math.PI;
  const inward = n.open;
  const off = (nodeRadius(n, calls) + 7) * (inward ? -1 : 1) * (flip ? -1 : 1);
  return { transform: `rotate(${degrees(n.angle) + (flip ? 180 : 0)}) translate(${off},0) scale(${labelScale(k)})`, anchor: inward !== flip ? 'end' : 'start' };
}

const fullName = (n: RadialNode): string => (n.node.type === 'file' && n.node.file.kind === 'skill' ? `/${n.node.name}` : n.node.name);

const countText = (n: RadialNode): string => (n.node.type === 'folder' && n.node.fileCount > 0 ? ` ${n.node.fileCount}` : '');

function labelChars(n: RadialNode, rings: number[], k: number, boxes: Box[]): number {
  if (!n.open) return MAX_LABEL;
  const gap = rings[n.depth] - rings[n.depth - 1];
  const room = n.depth === 2 ? Math.min(gap, radialRoom(n.angle, n.radius - 18, boxes, 6) + 18) : gap;
  return labelLimit(room, labelScale(k), MAX_LABEL);
}

function sideBoxes(nodes: RadialNode[], aside: Map<string, SideLabel>, s: number): Box[] {
  return nodes.flatMap(n => {
    const side = aside.get(n.id);
    return side ? [labelBox(toXY(n.angle, n.radius), side, Math.min(side.chars, fullName(n).length) + countText(n).length, s)] : [];
  });
}

const nodeClass = (n: RadialNode, selected: string | null): string => {
  const parts = ['radial-node', n.node.type];
  if (n.depth === 0) parts.push('center');
  if (n.node.type === 'file') parts.push(`kind-${n.node.file.kind}`);
  if (n.node.type === 'file' && n.node.copyOf) parts.push('dim');
  if (n.node.type === 'tool' && !n.node.tool.exists) parts.push('missing');
  if (n.closed) parts.push('closed');
  if (n.open) parts.push('open');
  if (n.id === selected) parts.push('selected');
  return parts.join(' ');
};

function placeLabels(c: Controller): void {
  if (!c.scene) return;
  const { layout, calls, selected } = c.scene;
  const k = c.transform.k;
  const s = labelScale(k);
  const forced = [selected, c.hovered].filter((id): id is string => id !== null);
  const shown = labelsToShow(layout.nodes.filter(n => n.depth >= 2), k, LABEL_PX, forced);
  const ringOne = layout.nodes.filter(n => n.depth === 1);
  const aside = sideLabels(ringOne, layout.rings[2], 11, s, MAX_LABEL);
  const boxes = sideBoxes(ringOne, aside, s);
  c.nodes.selectAll<SVGGElement, RadialNode>('g.radial-label').each(function (d) {
    const side = aside.get(d.id);
    const { transform, anchor } = side ? { transform: `translate(${side.dx},${side.dy}) scale(${s})`, anchor: side.anchor } : labelPlacement(d, calls, k);
    const room = side ? side.chars : labelChars(d, layout.rings, k, boxes);
    const chars = forced.includes(d.id) ? Math.max(room, MIN_LABEL + 2) : room;
    const visible = forced.includes(d.id) || ((side !== undefined || shown.has(d.id)) && chars >= MIN_LABEL);
    const label = select(this).attr('transform', transform).style('display', visible ? '' : 'none');
    label.select('text').attr('text-anchor', anchor).select('tspan.radial-name').text(truncateLabel(fullName(d), chars));
  });
}

function touching(scene: RadialScene, id: string | null): Set<string> {
  const ids = new Set<string>();
  if (!id) return ids;
  for (const e of scene.edges) {
    if (e.from === id || e.to === id) {
      ids.add(e.from);
      ids.add(e.to);
    }
  }
  return ids;
}

function highlight(c: Controller): void {
  if (!c.scene) return;
  const scene = c.scene;
  const focus = c.hovered && scene.calls.has(c.hovered) ? c.hovered : scene.selected && scene.calls.has(scene.selected) ? scene.selected : null;
  const near = touching(scene, focus);
  const active = focus !== null && near.size > 0;
  c.deps.selectAll<SVGPathElement, RadialEdge>('path.radial-dep')
    .classed('hi', e => active && (e.from === focus || e.to === focus))
    .classed('lo', e => active && e.from !== focus && e.to !== focus);
  c.nodes.selectAll<SVGGElement, RadialNode>('g.radial-node').classed('faded', n => active && n.depth === 2 && !near.has(n.id));
}

function showTip(c: Controller, n: RadialNode, x: number, y: number): void {
  if (!c.scene) return;
  const lines = c.scene.tip(n.node);
  c.tip.replaceChildren(...lines.map((line, i) => {
    const el = document.createElement('div');
    el.className = i === 0 ? 'radial-tip-title' : 'radial-tip-line';
    el.textContent = line;
    return el;
  }));
  c.tip.hidden = false;
  moveTip(c, x, y);
}

function moveTip(c: Controller, x: number, y: number): void {
  const box = c.host.getBoundingClientRect();
  const left = Math.min(x - box.left + 14, box.width - c.tip.offsetWidth - 8);
  const top = Math.min(y - box.top + 14, box.height - c.tip.offsetHeight - 8);
  c.tip.style.left = `${Math.max(4, left)}px`;
  c.tip.style.top = `${Math.max(4, top)}px`;
}

function fit(c: Controller, animate: boolean): void {
  if (!c.scene) return;
  const { k, x, y } = fitTransform(c.scene.layout.nodes, c.host.clientWidth, c.host.clientHeight, FIT_PAD, FIT_SCALE);
  const target = zoomIdentity.translate(x, y).scale(k);
  if (animate) c.svg.transition().duration(DURATION).call(c.zoom.transform, target);
  else c.svg.call(c.zoom.transform, target);
}

function reveal(c: Controller, id: string | null): void {
  const n = id && c.scene ? c.scene.layout.byId.get(id) : undefined;
  if (!n) return;
  const move = panToShow(toXY(n.angle, n.radius), c.transform, c.host.clientWidth, c.host.clientHeight, 60);
  if (move) c.svg.transition().duration(DURATION).call(c.zoom.transform, zoomIdentity.translate(move.x, move.y).scale(c.transform.k));
}

function create(host: HTMLElement): Controller {
  const svg = select(host).append('svg').attr('class', 'radial-svg');
  const stage = svg.append('g').attr('class', 'radial-stage');
  const tip = document.createElement('div');
  tip.className = 'radial-tip';
  tip.hidden = true;
  host.appendChild(tip);
  const c: Controller = {
    host,
    svg,
    stage,
    links: stage.append('g').attr('class', 'radial-links'),
    deps: stage.append('g').attr('class', 'radial-deps'),
    nodes: stage.append('g').attr('class', 'radial-nodes'),
    tip,
    zoom: zoom<SVGSVGElement, unknown>().scaleExtent([0.25, 4]).extent(() => [[0, 0], [host.clientWidth, host.clientHeight]]),
    transform: zoomIdentity,
    prev: new Map(),
    scene: null,
    shape: '',
    hovered: null,
    handlers: { select: noop, toggle: noop },
  };
  c.zoom.on('zoom', event => {
    c.transform = event.transform;
    stage.attr('transform', event.transform.toString());
    placeLabels(c);
  });
  svg.call(c.zoom).on('dblclick.zoom', null);
  new ResizeObserver(() => fit(c, false)).observe(host);
  controllers.set(host, c);
  return c;
}

const link = linkRadial<{ source: Polar; target: Polar }, Polar>().angle(d => d.angle).radius(d => d.radius);
const bundle = lineRadial<Polar>().angle(d => d.angle).radius(d => d.radius).curve(curveBundle.beta(0.85));
const collapsed = (p: Polar) => link({ source: p, target: p }) ?? '';

function update(c: Controller, scene: RadialScene): void {
  const previous = c.scene;
  c.scene = scene;
  const { layout, calls, colors, selected } = scene;
  const shape = `${scene.wheel}\n${layout.nodes.map(n => n.id).join('\n')}`;
  const reshaped = shape !== c.shape;
  c.shape = shape;
  const t = transition().duration(DURATION);
  const parentOf = (n: RadialNode): RadialNode => (n.parentId === null ? n : layout.byId.get(n.parentId) ?? n);
  const exitPoint = (n: RadialNode): Polar => (n.parentId !== null ? layout.byId.get(n.parentId) : undefined) ?? { angle: 0, radius: 0 };
  const entryPoint = (n: RadialNode): Polar => enterPosition(c.prev, layout, n.id);
  const translate = (p: Polar): string => {
    const { x, y } = toXY(p.angle, p.radius);
    return `translate(${x},${y})`;
  };

  const links = c.links.selectAll<SVGPathElement, RadialNode>('path.radial-link').data(layout.nodes.filter(n => n.parentId !== null), n => n.id);
  links.enter().append('path').attr('class', 'radial-link').attr('d', n => collapsed(entryPoint(n))).style('opacity', 0)
    .merge(links).transition(t).attr('d', n => link({ source: parentOf(n), target: n }) ?? '').style('opacity', 1);
  links.exit<RadialNode>().transition(t).attr('d', n => collapsed(exitPoint(n))).style('opacity', 0).remove();

  const nodes = c.nodes.selectAll<SVGGElement, RadialNode>('g.radial-node').data(layout.nodes, n => n.id);
  const enter = nodes.enter().append('g')
    .attr('transform', n => translate(entryPoint(n)))
    .style('opacity', 0)
    .on('click', (event: MouseEvent, n) => {
      event.stopPropagation();
      c.handlers.select(n.id);
      if (n.depth > 0 && (n.open || n.closed)) c.handlers.toggle(n.id);
    })
    .on('mouseenter', (event: MouseEvent, n) => {
      c.hovered = n.id;
      showTip(c, n, event.clientX, event.clientY);
      placeLabels(c);
      highlight(c);
    })
    .on('mousemove', (event: MouseEvent) => moveTip(c, event.clientX, event.clientY))
    .on('mouseleave', () => {
      c.hovered = null;
      c.tip.hidden = true;
      placeLabels(c);
      highlight(c);
    });
  enter.append('circle').attr('class', 'radial-halo');
  enter.append('circle').attr('class', 'radial-ring');
  enter.filter(n => iconOf(n) !== null).append('use').attr('class', 'radial-glyph').attr('href', n => `#ri-${iconOf(n)}`);
  const labels = enter.filter(n => n.depth > 0).append('g').attr('class', 'radial-label').append('text').attr('dy', '0.32em');
  labels.append('title');
  labels.append('tspan').attr('class', 'radial-name');
  labels.append('tspan').attr('class', 'radial-count');

  const all = enter.merge(nodes)
    .attr('class', n => nodeClass(n, selected))
    .style('color', n => colors.get(n.id) ?? null);
  all.select('circle.radial-halo').attr('r', n => nodeRadius(n, calls) + 5);
  all.select('circle.radial-ring').attr('r', n => nodeRadius(n, calls));
  all.select('use.radial-glyph').attr('transform', n => (n.depth === 0 ? 'translate(-11,-11) scale(0.92)' : 'translate(-6.5,-6.5) scale(0.54)'));
  const label = all.select<SVGGElement>('g.radial-label');
  label.select('title').text(fullName);
  label.select('tspan.radial-count').text(countText);
  all.transition(t).attr('transform', n => translate(n)).style('opacity', 1);
  nodes.exit<RadialNode>().transition(t).attr('transform', n => translate(exitPoint(n))).style('opacity', 0).remove();
  all.each(n => c.prev.set(n.id, { angle: n.angle, radius: n.radius }));
  nodes.exit<RadialNode>().each(n => c.prev.delete(n.id));

  const routes = scene.edges.map(e => ({ ...e, route: bundleRoute(layout, e.from, e.to) })).filter((e): e is RadialEdge & { route: RadialNode[] } => e.route !== null);
  const deps = c.deps.selectAll<SVGPathElement, RadialEdge & { route: RadialNode[] }>('path.radial-dep').data(routes, e => `${e.from}>${e.to}`);
  deps.enter().append('path').attr('class', e => `radial-dep ${e.kind}`).style('opacity', 0)
    .merge(deps).style('stroke', e => (e.kind === 'tool' ? null : colors.get(e.from) ?? null)).attr('d', e => bundle(e.route) ?? '').transition(t).style('opacity', 1);
  deps.exit().remove();

  placeLabels(c);
  highlight(c);
  if (reshaped) fit(c, previous !== null);
  else if (selected !== previous?.selected) reveal(c, selected);
}

export function renderRadial(host: HTMLElement | null, scene: RadialScene, handlers: RadialHandlers): () => void {
  if (!host) return noop;
  const c = controllers.get(host) ?? create(host);
  c.handlers = handlers;
  if (c.scene !== scene) update(c, scene);
  return noop;
}

export function fitRadial(host: HTMLElement | null): void {
  const c = host ? controllers.get(host) : undefined;
  if (c) fit(c, true);
}
