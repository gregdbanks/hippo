import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Icon } from './Icons';
import { KIND_ICON, USE_ICON, type FileSource, type SkillInfo, type ToolInfo, type TreeFolder } from '../lib/configmap';
import { displayPath, formatTokens, percentOf } from '../lib/format';
import { TOOL_COLOR, categoryColor, skillEdges, toolEdges, type RadialEdge } from '../lib/radial';
import { arrowPath, assignBands, filterBands, hookRows, loadMeter, settingsPaths, startFolders, type Band, type BandId, type Box, type HookRow, type LayerGroup, type LayerItem, type ToolName } from '../lib/layers';
import type { FileData, Inventory } from '../lib/types';

interface Props {
  inv: Inventory;
  skills: TreeFolder;
  tools: TreeFolder;
  skillByPath: Map<string, SkillInfo>;
  sourceByPath: Map<string, FileSource>;
  toolByPath: Map<string, ToolInfo>;
  visible: Set<string> | null;
  selected: string | null;
  select: (id: string) => void;
  tool: ToolName;
  setTool: (t: ToolName) => void;
  openBands: Set<BandId>;
  toggleBand: (id: BandId) => void;
}

export interface SettingsText {
  path: string;
  text: string;
}

interface Arrow extends RadialEdge {
  d: string;
}

const BAND_COLOR: Record<BandId, string> = { always: '#6ea8fe', project: '#2ec4b6', demand: '#b07cff', event: '#f39c12', never: '#8b8fa3' };

const EMPTY: Record<BandId, string> = {
  always: 'Nothing global loads every session.',
  project: 'Nothing project specific loads from here. Only the Always band.',
  demand: 'Nothing else to load on demand.',
  event: 'No hooks in settings.json. A hook runs a command when something happens, like after every edit.',
  never: 'Nothing. Everything Hippo found from here loads at some point.',
};

export function loadSettingsTexts(paths: string[], set: (texts: SettingsText[]) => void): () => void {
  let live = true;
  Promise.all(paths.map(path => invoke<FileData>('read_file', { path }).then(f => ({ path, text: f.content })).catch(() => ({ path, text: '' }))))
    .then(texts => { if (live) set(texts); });
  return () => { live = false; };
}

function followSelection(selected: string | null, inv: Inventory, root: string, setRoot: (r: string) => void): () => void {
  const owner = inv.projects.find(p => p.exists && p.files.some(f => f.path === selected));
  if (owner && !(root === owner.root || root.startsWith(`${owner.root}/`))) setRoot(owner.root);
  return () => undefined;
}

function revealSelection(selected: string | null, bands: Band[], openBands: Set<BandId>, toggleBand: (id: BandId) => void): () => void {
  const band = bands.find(b => b.groups.some(g => g.items.some(i => i.id === selected)));
  if (band && !openBands.has(band.id)) toggleBand(band.id);
  return () => undefined;
}

function boxesIn(host: HTMLElement): Map<string, Box> {
  const base = host.getBoundingClientRect();
  const boxes = new Map<string, Box>();
  host.querySelectorAll<HTMLElement>('[data-card-id]').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.height > 0) boxes.set(el.dataset.cardId ?? '', { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
  });
  return boxes;
}

function arrowsIn(host: HTMLElement, edges: RadialEdge[]): Arrow[] {
  const boxes = boxesIn(host);
  return edges.flatMap(e => {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    return a && b ? [{ ...e, d: arrowPath(a, b) }] : [];
  });
}

function drawArrows(host: HTMLElement | null, edges: RadialEdge[], on: boolean, set: (arrows: Arrow[]) => void): () => void {
  if (!host || !on) {
    set([]);
    return () => undefined;
  }
  const measure = () => set(arrowsIn(host, edges));
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(host);
  return () => observer.disconnect();
}

function Card({ item, home, selected, source, select }: { item: LayerItem; home: string; selected: boolean; source: FileSource | undefined; select: (id: string) => void }) {
  const f = item.file;
  const name = f?.kind === 'skill' ? `/${f.name}` : item.name;
  const title = [displayPath(home, item.path), f ? `${f.lines} lines` : '', item.tokens !== null ? `${formatTokens(item.tokens)} tokens loaded` : '', item.note ?? ''].filter(Boolean).join('\n');
  return (
    <button type="button" className={`layer-card ${selected ? 'selected' : ''} ${f ? '' : 'plain'}`} data-node-id={item.id} title={title} disabled={!f} onClick={() => select(item.id)}>
      <Icon name={f ? KIND_ICON[f.kind] : 'file'} className={f ? `kind-${f.kind}` : 'muted'} />
      <span className="layer-card-name">{name}</span>
      {source && <span className="badge badge-source" title={source.note}>{source.label}</span>}
      {f && <span className="mono">{f.lines}</span>}
    </button>
  );
}

function Group({ band, group, home, selected, sourceByPath, select }: { band: BandId; group: LayerGroup; home: string; selected: string | null; sourceByPath: Map<string, FileSource>; select: (id: string) => void }) {
  const [shown, setShown] = useState(!group.folded);
  return (
    <div className="layer-group">
      <h4>
        {group.title} <span className="layer-count">{group.items.length}</span>
        {group.folded && <button type="button" className="btn btn-ghost btn-small" onClick={() => setShown(!shown)}>{shown ? 'hide' : 'show'}</button>}
      </h4>
      {group.note && <p className="muted small">{group.note}</p>}
      {shown && (
        <div className={`layer-cards ${band === 'never' ? 'dim' : ''}`}>
          {group.items.map(item => <Card key={item.id} item={item} home={home} selected={selected === item.id} source={sourceByPath.get(item.path)} select={select} />)}
        </div>
      )}
    </div>
  );
}

function HookRows({ hooks, home }: { hooks: HookRow[]; home: string }) {
  return (
    <div className="layer-hooks">
      {hooks.map((h, i) => (
        <div key={`${h.from}-${i}`} className="layer-hook">
          <b>{h.event}</b>
          <span className="mono muted">{h.matcher || '*'}</span>
          <code title={h.command}>{h.command}</code>
          <span className="muted small">{displayPath(home, h.from)}</span>
        </div>
      ))}
    </div>
  );
}

function BandSection({ band, open, home, selected, sourceByPath, select, toggle }: { band: Band; open: boolean; home: string; selected: string | null; sourceByPath: Map<string, FileSource>; select: (id: string) => void; toggle: () => void }) {
  const empty = band.groups.length === 0 && band.hooks.length === 0;
  return (
    <section className={`layer-band ${open ? 'open' : ''}`} data-band={band.id} style={{ '--c': BAND_COLOR[band.id] } as CSSProperties}>
      <header onClick={toggle}>
        <h3><Icon name={band.icon} />{band.title}</h3>
        <p>{band.sub}</p>
        <button type="button" className="layer-band-toggle" aria-expanded={open} aria-label={open ? `Collapse ${band.title}` : `Expand ${band.title}`} onClick={e => { e.stopPropagation(); toggle(); }}>
          {band.count} {band.count === 1 ? 'item' : 'items'} <Icon name="chevron" className={`tree-chevron ${open ? 'open' : ''}`} />
        </button>
      </header>
      {open && (
        <div className="layer-body">
          {empty && <p className="muted small">{EMPTY[band.id]}</p>}
          {band.groups.map(g => <Group key={g.title} band={band.id} group={g} home={home} selected={selected} sourceByPath={sourceByPath} select={select} />)}
          {band.hooks.length > 0 && <HookRows hooks={band.hooks} home={home} />}
        </div>
      )}
    </section>
  );
}

function Meter({ inv, root, tool }: { inv: Inventory; root: string; tool: ToolName }) {
  const m = loadMeter(inv, root, tool);
  const pct = (n: number) => `${Math.min(100, (n / m.contextWindow) * 100)}%`;
  return (
    <div className="layers-meter" title="Tokens in context before your first message">
      <span>Before you type: <strong>{formatTokens(m.total)} tokens</strong> <span className="muted">({formatTokens(m.always)} always + {formatTokens(m.project)} project, {percentOf(m.total, m.contextWindow)} of {(m.contextWindow / 1000).toFixed(0)}K)</span></span>
      <span className="gauge-track layers-track"><span className="layers-fill-always" style={{ width: pct(m.always) }} /><span className="layers-fill-project" style={{ width: pct(m.project) }} /></span>
    </div>
  );
}

const connected = (arrows: Arrow[], id: string | null): Set<string> => new Set(id === null ? [] : arrows.filter(a => a.from === id || a.to === id).flatMap(a => [a.from, a.to]));

export function LayersMap(props: Props) {
  const { inv, skills, tools, skillByPath, sourceByPath, toolByPath, visible, selected, select, tool, setTool, openBands, toggleBand } = props;
  const [root, setRoot] = useState(inv.home);
  const [texts, setTexts] = useState<SettingsText[]>([]);
  const [showCalls, setShowCalls] = useState(false);
  const [closedCats, setClosedCats] = useState<Set<string>>(new Set());
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const [hover, setHover] = useState<string | null>(null);

  const paths = useMemo(() => settingsPaths(inv, root), [inv, root]);
  useEffect(() => loadSettingsTexts(paths, setTexts), [paths]);
  useEffect(() => followSelection(selected, inv, root, setRoot), [selected, inv, root]);

  const isVisible = (id: string) => visible === null || visible.has(id);
  const bands = useMemo(() => assignBands(inv, root, tool, hookRows(texts)), [inv, root, tool, texts]);
  const shown = filterBands(bands, isVisible);
  useEffect(() => revealSelection(selected, bands, openBands, toggleBand), [selected, bands]);
  const toolList = useMemo(() => [...toolByPath.values()], [toolByPath]);
  const edges = useMemo(() => [...skillEdges(skills, skillByPath), ...toolEdges(skills, toolList)], [skills, skillByPath, toolList]);
  const toolLeaves = tools.children.flatMap(c => (c.type === 'folder' ? c.children : [c])).filter(c => c.type === 'tool');
  const categories = skills.children.filter((c): c is TreeFolder => c.type === 'folder');
  const openCats = categories.filter(c => !closedCats.has(c.id)).map(c => c.id).join(',');

  useEffect(() => drawArrows(host, edges, showCalls, setArrows), [host, edges, showCalls, openCats, visible]);

  const lit = connected(arrows, hover);
  const toggleCat = (id: string) => {
    const next = new Set(closedCats);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setClosedCats(next);
  };
  const chooseRoot = (r: string) => {
    setRoot(r);
    select(displayPath(inv.home, r));
  };
  const rowClass = (id: string) => `layer-skill ${selected === id ? 'selected' : ''} ${hover === null ? '' : lit.has(id) ? 'hi' : 'lo'}`;

  return (
    <div className="map-layers-panel">
      <div className="layers-bar">
        <label className="layers-start">
          <span>Start in</span>
          <select value={root} aria-label="Start in" onChange={e => chooseRoot(e.target.value)}>
            {startFolders(inv).map(f => <option key={f.root} value={f.root}>{f.label}</option>)}
          </select>
        </label>
        <div className="map-tools" role="radiogroup" aria-label="Tool">
          {(['claude', 'cursor'] as ToolName[]).map(t => (
            <button key={t} type="button" role="radio" aria-checked={tool === t} className={`btn btn-ghost btn-small ${tool === t ? 'active' : ''}`} onClick={() => setTool(t)}>
              {t === 'claude' ? 'Claude' : 'Cursor'}
            </button>
          ))}
        </div>
        <Meter inv={inv} root={root} tool={tool} />
      </div>
      <p className="layers-note">Subagents start fresh: each one gets the CLAUDE.md chain and its own prompt, nothing from your conversation.</p>

      <div className="layer-bands">
        {shown.map(band => <BandSection key={band.id} band={band} open={openBands.has(band.id)} home={inv.home} selected={selected} sourceByPath={sourceByPath} select={select} toggle={() => toggleBand(band.id)} />)}
      </div>

      <div className="layers-skills">
        <div className="layers-skills-head">
          <h2>Skills by category</h2>
          <button type="button" className={`btn btn-ghost btn-small ${showCalls ? 'active' : ''}`} aria-pressed={showCalls} onClick={() => setShowCalls(!showCalls)}>{showCalls ? 'Hide calls' : 'Show calls'}</button>
          <span className="radial-hint">{showCalls ? 'Arrows: skill calls skill. Dashed: runs a tool. Hover a skill to trace.' : 'Bodies load on demand. Turn on calls to see which skills run which.'}</span>
        </div>
        <div ref={setHost} className="layers-cards">
          {categories.map((cat, i) => {
            const rows = cat.children.filter(s => s.type === 'file' && isVisible(s.id));
            if (rows.length === 0) return null;
            const open = !closedCats.has(cat.id);
            return (
              <div key={cat.id} className={`layer-cat ${open ? 'open' : ''}`} style={{ '--c': categoryColor(i) } as CSSProperties}>
                <header onClick={() => toggleCat(cat.id)}>
                  <Icon name={cat.icon} />
                  <h3>{cat.name}</h3>
                  <small>{rows.length}</small>
                  <Icon name="chevron" className={`tree-chevron ${open ? 'open' : ''}`} />
                </header>
                <p className="layer-cat-blurb">{cat.blurb}</p>
                {open && rows.map(s => {
                  if (s.type !== 'file') return null;
                  const info = skillByPath.get(s.file.path);
                  const source = sourceByPath.get(s.file.path);
                  return (
                    <button key={s.id} type="button" className={rowClass(s.id)} data-card-id={s.id} data-node-id={s.id} onClick={() => select(s.id)} onMouseEnter={() => setHover(s.id)} onMouseLeave={() => setHover(null)}>
                      <span className="layer-skill-name"><Icon name="zap" />/{s.name}</span>
                      <span className="layer-skill-right">
                        {s.copyOf && <span className="badge badge-copy">copy</span>}
                        {source && <span className="badge badge-source" title={source.note}>{source.label}</span>}
                        {info && info.calls.length > 0 && <span className="badge badge-kind-skill">calls {info.calls.length}</span>}
                        {info && info.triggers.length > 0 && <span className="dot dot-ok" title="Named in an instruction file or rule" />}
                      </span>
                      <span className="layer-skill-desc">{s.file.description}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
          {toolLeaves.length > 0 && (
            <div className="layer-cat open" style={{ '--c': TOOL_COLOR } as CSSProperties}>
              <header>
                <Icon name="cog" />
                <h3>Tools</h3>
                <small>{toolLeaves.length}</small>
              </header>
              <p className="layer-cat-blurb">{tools.blurb}</p>
              {toolLeaves.map(t => t.type === 'tool' && isVisible(t.id) && (
                <button key={t.id} type="button" className={rowClass(t.id)} data-card-id={t.id} data-node-id={t.id} onClick={() => select(t.id)} onMouseEnter={() => setHover(t.id)} onMouseLeave={() => setHover(null)}>
                  <span className="layer-skill-name"><Icon name={USE_ICON[t.tool.kind]} />{t.name}</span>
                  <span className="layer-skill-right">
                    {!t.tool.exists && <span className="badge badge-missing">not found</span>}
                    <span className="mono muted">used by {t.tool.usedBy.length + t.tool.usedByTools.length}</span>
                  </span>
                  <span className="layer-skill-desc">{displayPath(inv.home, t.tool.folder)}</span>
                </button>
              ))}
            </div>
          )}
          {showCalls && (
            <svg className="layers-overlay" aria-hidden="true">
              <defs>
                <marker id="layers-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor" /></marker>
              </defs>
              {arrows.map(a => <path key={`${a.from}>${a.to}`} d={a.d} className={`layers-arrow ${a.kind} ${hover === null ? '' : a.from === hover || a.to === hover ? 'hi' : 'lo'}`} markerEnd="url(#layers-arrow)" />)}
            </svg>
          )}
        </div>
      </div>
    </div>
  );
}
