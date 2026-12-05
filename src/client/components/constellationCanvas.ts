import { drag, type D3DragEvent } from 'd3-drag';
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force';
import { select, type Selection } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { transition } from 'd3-transition';
import { entryPoint, fitExtents, hullLabelAt, hullPath, labelBudget, labelFor, labelThreshold, neighbours, settleTicks, starRadius, type Beam, type ChipKind, type Extent, type Graph, type Seed, type Star, type XY } from '../lib/constellation';
import { KIND_ICON } from '../lib/configmap';
import { panToShow, truncateLabel } from '../lib/radial';

export interface ConstellationScene {
  graph: Graph;
  seeds: Map<string, Seed>;
  visible: Set<string> | null;
  shown: Set<ChipKind>;
  orphans: boolean;
  selected: string | null;
  tip: (star: Star) => string[];
}

export interface ConstellationHandlers {
  select: (id: string) => void;
  fold: (categoryId: string) => void;
}

interface Body extends Star, SimulationNodeDatum {
  ax: number;
  ay: number;
  x: number;
  y: number;
  pinned: boolean;
}

interface Ray extends Beam, SimulationLinkDatum<Body> {
  source: Body;
  target: Body;
}

interface Hull {
  id: string;
  color: string;
  name: string;
  bodies: Body[];
}

type G = Selection<SVGGElement, unknown, null, undefined>;

interface Controller {
  host: HTMLElement;
  svg: Selection<SVGSVGElement, unknown, null, undefined>;
  stage: G;
  hulls: G;
  rays: G;
  bodies: G;
  tip: HTMLDivElement;
  zoom: ZoomBehavior<SVGSVGElement, unknown>;
  transform: ZoomTransform;
  sim: Simulation<Body, Ray>;
  nodes: Body[];
  links: Ray[];
  graph: Graph | null;
  scene: ConstellationScene | null;
  hovered: string | null;
  handlers: ConstellationHandlers;
}

const controllers = new WeakMap<HTMLElement, Controller>();
const noop = () => undefined;
const DURATION = 450;
const MAX_CHARS = 22;
const FIT_PAD = 24;
const CHAR_PX = 6.2;
const HULL_CHAR_PX = 8.6;
const FIT_SCALE: [number, number] = [0.4, 1.6];
const ALPHA_MIN = 0.001;
const ALPHA_DECAY = 0.03;
const HULL_PAD = 14;
const LINK_DISTANCE: Record<Beam['kind'], number> = { call: 80, trigger: 110, tool: 60 };
const LINK_STRENGTH: Record<Beam['kind'], number> = { call: 0.4, trigger: 0.15, tool: 0.3 };

const labelScale = (k: number): number => Math.min(2.2, Math.max(0.7, 1 / k));

const glyphOf = (s: Star): string | null => (s.kind === 'category' && s.node.type === 'folder' ? s.node.icon : s.kind === 'file' && s.node.type === 'file' ? KIND_ICON[s.node.file.kind] : null);

const shownKind = (scene: ConstellationScene, s: Star): boolean => s.kind === 'category' || scene.shown.has(s.kind);

const rayKey = (r: Beam): string => `${r.from}>${r.to}>${r.kind}`;

function makeSim(nodes: Body[], links: Ray[]): Simulation<Body, Ray> {
  return forceSimulation<Body, Ray>(nodes)
    .alphaMin(ALPHA_MIN)
    .alphaDecay(ALPHA_DECAY)
    .force('link', forceLink<Body, Ray>(links).id(d => d.id).distance(l => LINK_DISTANCE[l.kind]).strength(l => LINK_STRENGTH[l.kind]))
    .force('charge', forceManyBody<Body>().strength(-200))
    .force('collide', forceCollide<Body>().radius(d => Math.max(starRadius(d) + 12, Math.min(36, labelFor(d).length * 2.4))))
    .force('x', forceX<Body>(d => d.ax).strength(d => (d.category ? 0.25 : 0.05)))
    .force('y', forceY<Body>(d => d.ay).strength(d => (d.category ? 0.25 : 0.05)))
    .stop();
}

function draw(c: Controller): void {
  c.bodies.selectAll<SVGGElement, Body>('g.star').attr('transform', d => `translate(${d.x},${d.y})`);
  c.rays.selectAll<SVGLineElement, Ray>('line.beam')
    .attr('x1', r => r.source.x)
    .attr('y1', r => r.source.y)
    .attr('x2', r => r.target.x - (r.target.x - r.source.x) / (Math.hypot(r.target.x - r.source.x, r.target.y - r.source.y) || 1) * (starRadius(r.target) + 3))
    .attr('y2', r => r.target.y - (r.target.y - r.source.y) / (Math.hypot(r.target.x - r.source.x, r.target.y - r.source.y) || 1) * (starRadius(r.target) + 3));
  const discs = (h: Hull) => h.bodies.map(b => ({ x: b.x, y: b.y, r: starRadius(b) }));
  const hull = c.hulls.selectAll<SVGGElement, Hull>('g.hull-group');
  hull.select('path.hull').attr('d', h => hullPath(discs(h), HULL_PAD));
  hull.select<SVGTextElement>('text.hull-label').attr('x', h => hullLabelAt(discs(h)).x).attr('y', h => hullLabelAt(discs(h)).y);
}

function placeLabels(c: Controller): void {
  if (!c.scene) return;
  const scene = c.scene;
  const k = c.transform.k;
  const s = labelScale(k);
  const near = c.hovered ? neighbours(scene.graph, c.hovered) : new Set<string>();
  const threshold = k >= 1.5 ? 0 : labelThreshold(c.nodes.map(n => n.degree), labelBudget(c.host.clientWidth, c.host.clientHeight));
  const forced = (n: Body) => n.id === scene.selected || n.id === c.hovered || near.has(n.id) || n.kind === 'category';
  c.bodies.selectAll<SVGTextElement, Body>('g.star > text')
    .attr('transform', n => `translate(0,${starRadius(n) + 11 * s}) scale(${s})`)
    .style('display', n => (forced(n) || n.degree >= threshold ? '' : 'none'))
    .select('tspan').text(n => truncateLabel(labelFor(n), forced(n) ? 40 : MAX_CHARS));
}

function highlight(c: Controller): void {
  if (!c.scene) return;
  const scene = c.scene;
  const near = c.hovered ? neighbours(scene.graph, c.hovered) : null;
  const dim = (n: Body) => (scene.visible !== null && !scene.visible.has(n.id)) || (scene.orphans && n.degree > 0) || (near !== null && c.hovered !== n.id && !near.has(n.id));
  c.bodies.selectAll<SVGGElement, Body>('g.star')
    .classed('hidden', n => !shownKind(scene, n))
    .classed('lo', dim)
    .classed('glow', n => scene.orphans && n.degree === 0)
    .classed('selected', n => n.id === scene.selected)
    .classed('pinned', n => n.pinned);
  c.rays.selectAll<SVGLineElement, Ray>('line.beam')
    .classed('hidden', r => !shownKind(scene, r.source) || !shownKind(scene, r.target))
    .classed('hi', r => c.hovered !== null && (r.from === c.hovered || r.to === c.hovered))
    .classed('lo', r => (c.hovered !== null && r.from !== c.hovered && r.to !== c.hovered) || dim(r.source) || dim(r.target));
  c.hulls.selectAll<SVGGElement, Hull>('g.hull-group').classed('hidden', () => !scene.shown.has('skill'));
}

function showTip(c: Controller, n: Body, x: number, y: number): void {
  if (!c.scene) return;
  c.tip.replaceChildren(...c.scene.tip(n).map((line, i) => {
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
  c.tip.style.left = `${Math.max(4, Math.min(x - box.left + 14, box.width - c.tip.offsetWidth - 8))}px`;
  c.tip.style.top = `${Math.max(4, Math.min(y - box.top + 14, box.height - c.tip.offsetHeight - 8))}px`;
}

function extents(c: Controller, scene: ConstellationScene): Extent[] {
  const threshold = labelThreshold(c.nodes.map(n => n.degree), labelBudget(c.host.clientWidth, c.host.clientHeight));
  const stars = c.nodes.filter(n => shownKind(scene, n)).map<Extent>(n => {
    const r = starRadius(n) + (n.kind === 'skill' ? HULL_PAD : 0);
    const labelled = n.degree >= threshold || n.id === scene.selected || n.kind === 'category';
    const half = labelled ? (Math.min(labelFor(n).length, MAX_CHARS) * CHAR_PX) / 2 : 0;
    return { x0: n.x - r, x1: n.x + r, y0: n.y - r, y1: n.y + r, left: half, right: half, top: 0, bottom: labelled ? 28 : 0 };
  });
  const hulls = scene.shown.has('skill') ? c.hulls.selectAll<SVGGElement, Hull>('g.hull-group').data().map<Extent>(h => {
    const at = hullLabelAt(h.bodies.map(b => ({ x: b.x, y: b.y, r: starRadius(b) })));
    const half = ((h.name.length + 2) * HULL_CHAR_PX) / 2;
    return { x0: at.x, x1: at.x, y0: at.y, y1: at.y, left: half, right: half, top: 14, bottom: 0 };
  }) : [];
  return [...stars, ...hulls];
}

function fit(c: Controller, animate: boolean): void {
  if (!c.scene) return;
  const { k, x, y } = fitExtents(extents(c, c.scene), c.host.clientWidth, c.host.clientHeight, FIT_PAD, FIT_SCALE);
  const target = zoomIdentity.translate(x, y).scale(k);
  if (animate) c.svg.transition().duration(DURATION).call(c.zoom.transform, target);
  else c.svg.call(c.zoom.transform, target);
}

function reveal(c: Controller, id: string | null): void {
  const n = c.nodes.find(b => b.id === id);
  if (!n) return;
  const move = panToShow(n, c.transform, c.host.clientWidth, c.host.clientHeight, 60);
  if (move) c.svg.transition().duration(DURATION).call(c.zoom.transform, zoomIdentity.translate(move.x, move.y).scale(c.transform.k));
}

function settle(c: Controller): void {
  c.sim.stop();
  c.sim.alpha(1).tick(settleTicks(ALPHA_MIN, ALPHA_DECAY));
}

function glide(c: Controller, from: Map<string, XY>): void {
  const to = new Map(c.nodes.map(n => [n.id, { x: n.x, y: n.y }]));
  c.svg.transition('glide').duration(DURATION).tween('layout', () => t => {
    for (const n of c.nodes) {
      const a = from.get(n.id) ?? to.get(n.id) ?? n;
      const b = to.get(n.id) ?? n;
      n.x = a.x + (b.x - a.x) * t;
      n.y = a.y + (b.y - a.y) * t;
    }
    draw(c);
  });
}

function dragBehaviour(c: Controller) {
  return drag<SVGGElement, Body>()
    .on('start', (event: D3DragEvent<SVGGElement, Body, Body>, d) => {
      if (!event.active) c.sim.alphaTarget(0.3).restart();
      d.fx = d.x;
      d.fy = d.y;
    })
    .on('drag', (event: D3DragEvent<SVGGElement, Body, Body>, d) => {
      d.fx = event.x;
      d.fy = event.y;
    })
    .on('end', (event: D3DragEvent<SVGGElement, Body, Body>, d) => {
      if (!event.active) c.sim.alphaTarget(0);
      d.pinned = true;
      highlight(c);
    });
}

function unpin(c: Controller, d: Body): void {
  d.pinned = false;
  d.fx = null;
  d.fy = null;
  c.sim.alphaTarget(0).alpha(0.3).restart();
  highlight(c);
}

function create(host: HTMLElement): Controller {
  const svg = select(host).append('svg').attr('class', 'constellation-svg');
  const defs = svg.append('defs');
  for (const kind of ['call', 'trigger', 'tool'] as const) {
    defs.append('marker').attr('id', `beam-arrow-${kind}`).attr('class', `beam-arrow ${kind}`).attr('viewBox', '0 0 10 10').attr('refX', 9).attr('refY', 5).attr('markerWidth', 6).attr('markerHeight', 6).attr('markerUnits', 'userSpaceOnUse').attr('orient', 'auto')
      .append('path').attr('d', 'M0,0L10,5L0,10z');
  }
  const stage = svg.append('g').attr('class', 'constellation-stage');
  const tip = document.createElement('div');
  tip.className = 'radial-tip';
  tip.hidden = true;
  host.appendChild(tip);
  const c: Controller = {
    host,
    svg,
    stage,
    hulls: stage.append('g').attr('class', 'constellation-hulls'),
    rays: stage.append('g').attr('class', 'constellation-beams'),
    bodies: stage.append('g').attr('class', 'constellation-stars'),
    tip,
    zoom: zoom<SVGSVGElement, unknown>().scaleExtent([0.25, 4]).extent(() => [[0, 0], [host.clientWidth, host.clientHeight]]),
    transform: zoomIdentity,
    sim: makeSim([], []),
    nodes: [],
    links: [],
    graph: null,
    scene: null,
    hovered: null,
    handlers: { select: noop, fold: noop },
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

function rebuild(c: Controller, scene: ConstellationScene): void {
  const first = c.graph === null;
  const prev = new Map<string, XY>(c.nodes.map(n => [n.id, { x: n.x, y: n.y }]));
  const kept = new Map(c.nodes.map(n => [n.id, n]));
  const prevStars = c.graph?.stars ?? [];
  c.nodes = scene.graph.stars.map(s => {
    const seed = scene.seeds.get(s.id) ?? { x: 0, y: 0, ax: 0, ay: 0 };
    const was = kept.get(s.id);
    const at = entryPoint(s, seed, prev, prevStars);
    return { ...s, ax: seed.ax, ay: seed.ay, x: at.x, y: at.y, fx: was?.fx ?? null, fy: was?.fy ?? null, pinned: was?.pinned ?? false };
  });
  const byId = new Map(c.nodes.map(n => [n.id, n]));
  c.links = scene.graph.beams.map(b => ({ ...b, source: byId.get(b.from) as Body, target: byId.get(b.to) as Body }));
  const start = new Map<string, XY>(c.nodes.map(n => [n.id, { x: n.x, y: n.y }]));
  c.sim.stop();
  c.sim = makeSim(c.nodes, c.links).on('tick', () => draw(c));
  settle(c);
  c.graph = scene.graph;

  const rays = c.rays.selectAll<SVGLineElement, Ray>('line.beam').data(c.links, rayKey);
  rays.enter().append('line').attr('class', r => `beam ${r.kind}`).attr('marker-end', r => `url(#beam-arrow-${r.kind})`);
  rays.exit().remove();

  const stars = c.bodies.selectAll<SVGGElement, Body>('g.star').data(c.nodes, n => n.id);
  const enter = stars.enter().append('g')
    .attr('class', n => `star ${n.kind}${n.node.type === 'tool' && !n.node.tool.exists ? ' missing' : ''}`)
    .style('color', n => n.color)
    .call(dragBehaviour(c))
    .on('click', (event: MouseEvent, n) => {
      event.stopPropagation();
      if (n.kind === 'category') c.handlers.fold(n.id);
      else c.handlers.select(n.id);
    })
    .on('dblclick', (event: MouseEvent, n) => {
      event.stopPropagation();
      unpin(c, n);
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
  enter.append('circle').attr('class', 'star-halo');
  enter.append('circle').attr('class', 'star-body');
  enter.append('circle').attr('class', 'star-pin');
  enter.filter(n => glyphOf(n) !== null).append('use').attr('class', 'star-glyph').attr('href', n => `#ci-${glyphOf(n)}`);
  const text = enter.append('text').attr('dy', '0.32em');
  text.append('title');
  text.append('tspan');
  const all = enter.merge(stars);
  all.select('circle.star-halo').attr('r', n => starRadius(n) + 5);
  all.select('circle.star-body').attr('r', starRadius);
  all.select('circle.star-pin').attr('r', n => starRadius(n) + 3);
  all.select('use.star-glyph').attr('transform', n => {
    const size = n.kind === 'category' ? starRadius(n) : 11;
    return `translate(${-size / 2},${-size / 2}) scale(${size / 24})`;
  });
  all.select('text > title').text(labelFor);
  stars.exit().remove();

  const hulls: Hull[] = scene.graph.categories.flatMap(cat => {
    const bodies = c.nodes.filter(n => n.kind === 'skill' && n.category === cat.id);
    return bodies.length ? [{ ...cat, bodies }] : [];
  });
  const groups = c.hulls.selectAll<SVGGElement, Hull>('g.hull-group').data(hulls, h => h.id);
  const hullEnter = groups.enter().append('g').attr('class', 'hull-group');
  hullEnter.append('path').attr('class', 'hull');
  hullEnter.append('text').attr('class', 'hull-label').attr('text-anchor', 'middle').on('click', (event: MouseEvent, h) => {
    event.stopPropagation();
    c.handlers.fold(h.id);
  });
  hullEnter.merge(groups).style('color', h => h.color).select('text.hull-label').text(h => `${h.name} ▾`);
  groups.exit().remove();

  if (first) draw(c);
  else glide(c, start);
}

function update(c: Controller, scene: ConstellationScene): void {
  const previous = c.scene;
  c.scene = scene;
  if (scene.graph !== c.graph) rebuild(c, scene);
  placeLabels(c);
  highlight(c);
  if (previous === null) fit(c, false);
  else if (scene.selected !== previous.selected) reveal(c, scene.selected);
}

export function renderConstellation(host: HTMLElement | null, scene: ConstellationScene, handlers: ConstellationHandlers): () => void {
  if (!host) return noop;
  const c = controllers.get(host) ?? create(host);
  c.handlers = handlers;
  if (c.scene !== scene) update(c, scene);
  return () => c.sim.stop();
}

export function fitConstellation(host: HTMLElement | null): void {
  const c = host ? controllers.get(host) : undefined;
  if (c) fit(c, true);
}
