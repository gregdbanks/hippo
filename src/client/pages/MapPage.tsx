import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useInventory } from '../hooks/useInventory';
import { Gauge } from '../components/Gauge';
import { FOLDER_ICONS, Icon } from '../components/Icons';
import { NewFileButtons } from '../components/NewFileForm';
import { RadialMap } from '../components/RadialMap';
import { ReferencesPanel } from '../components/ReferencesPanel';
import {
  KIND_ICON,
  KIND_WHAT,
  MAP_VIEWS,
  NO_OVERRIDES,
  buildTree,
  categoriesWith,
  customLabels,
  folderIds,
  indexTree,
  matchesSource,
  readMapView,
  skillInfos,
  skillTree,
  skillsByCategory,
  sourceLabels,
  sourcesByPath,
  visibleIds,
  writeMapView,
  type FileSource,
  type MapView,
  type SkillInfo,
  type SourceFilter,
  type TreeFile,
  type TreeFolder,
  type TreeLink,
  type TreeNode,
} from '../lib/configmap';
import { KIND_LABEL, LOADING_LABEL, TOOL_LABEL, displayPath, editorLink, formatTokens, percentOf, worstLevel } from '../lib/format';
import type { ConfigFile, Inventory, Kind, MapOverrides, Project } from '../lib/types';

type ToolName = 'claude' | 'cursor';

interface Model {
  files: TreeFolder;
  skills: TreeFolder;
  nodes: Map<string, TreeNode>;
  ancestors: Map<string, string[]>;
  skillByPath: Map<string, SkillInfo>;
  sourceByPath: Map<string, FileSource>;
}

function buildModel(inv: Inventory, overrides: MapOverrides): Model {
  const infos = skillInfos(inv, overrides);
  const files = buildTree(inv, overrides);
  const skills = skillTree(skillsByCategory(infos, overrides));
  return { files, skills, ...indexTree([files, skills]), skillByPath: new Map(infos.map(i => [i.file.path, i])), sourceByPath: sourcesByPath(inv, overrides) };
}

const ALL: SourceFilter = { kind: 'all' };

const sameFilter = (a: SourceFilter, b: SourceFilter) => a.kind === b.kind && (a.kind !== 'label' || b.kind !== 'label' || a.label === b.label);

function sourceChips(model: Model): { filter: SourceFilter; label: string }[] {
  return [{ filter: ALL, label: 'All' }, { filter: { kind: 'mine' }, label: 'Mine' }, ...sourceLabels(model.sourceByPath).map(label => ({ filter: { kind: 'label' as const, label }, label }))];
}

function visibleWith(model: Model, query: string, filter: SourceFilter): Set<string> | null {
  const keep = filter.kind === 'all' ? null : (node: TreeFile) => matchesSource(filter, model.skillByPath.get(node.file.path), model.sourceByPath.get(node.file.path) ?? null);
  if (!query.trim() && !keep) return null;
  return new Set([...(visibleIds(model.files, query, keep) ?? []), ...(visibleIds(model.skills, query, keep) ?? [])]);
}

function defaultExpanded(model: Model, selected: string | null): Set<string> {
  const firstLevel = model.files.children.filter((c): c is TreeFolder => c.type === 'folder').map(c => c.id);
  const categories = model.skills.children.map(c => c.id);
  return new Set([model.files.id, ...firstLevel, model.skills.id, ...categories, ...(model.ancestors.get(selected ?? '') ?? [])]);
}

function loadOverrides(set: (o: MapOverrides) => void): () => void {
  let live = true;
  invoke<MapOverrides>('get_map_overrides').then(o => { if (live) set(o); }).catch(() => undefined);
  return () => { live = false; };
}

function selectFromUrl(id: string | null, set: (id: string) => void): () => void {
  if (id) set(id);
  return () => undefined;
}

function scrollRowIntoView(id: string | null): () => void {
  if (id) document.querySelector(`[data-node-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return () => undefined;
}

function saveOverride(cmd: string, args: Record<string, string | null>, set: (o: MapOverrides) => void) {
  invoke<MapOverrides>(cmd, args).then(set).catch(() => undefined);
}

const topKinds = (counts: Partial<Record<Kind, number>>): [Kind, number][] =>
  (Object.entries(counts) as [Kind, number][]).sort((a, b) => b[1] - a[1]).slice(0, 3);

interface TreeContext {
  home: string;
  selected: string | null;
  isOpen: (id: string) => boolean;
  isVisible: (id: string) => boolean;
  select: (id: string) => void;
  toggle: (id: string) => void;
  skillByPath: Map<string, SkillInfo>;
  sourceByPath: Map<string, FileSource>;
}

function FolderRow({ node, ctx }: { node: TreeFolder; ctx: TreeContext }) {
  const open = ctx.isOpen(node.id);
  return (
    <div className={`tree-row ${ctx.selected === node.id ? 'selected' : ''}`} data-node-id={node.id} onClick={() => ctx.select(node.id)}>
      <button type="button" className={`tree-chevron ${open ? 'open' : ''}`} aria-label={open ? 'Collapse' : 'Expand'} aria-expanded={open} onClick={e => { e.stopPropagation(); ctx.toggle(node.id); }}>
        <Icon name="chevron" />
      </button>
      <Icon name={node.icon} className="tree-folder-icon" />
      <span className="tree-name">{node.name}</span>
      {node.path === null && <span className="tree-note">{node.blurb}</span>}
      <span className="tree-meta">
        {topKinds(node.counts).map(([kind, n]) => <span key={kind} className={`badge badge-kind-${kind}`}>{n} {KIND_LABEL[kind].toLowerCase()}</span>)}
        {node.alwaysLoaded > 0 && <span className="badge badge-load-always">{node.alwaysLoaded} always</span>}
      </span>
    </div>
  );
}

function FileRow({ node, inSkills, ctx }: { node: TreeFile; inSkills: boolean; ctx: TreeContext }) {
  const f = node.file;
  const info = ctx.skillByPath.get(f.path);
  const source = ctx.sourceByPath.get(f.path);
  const note = inSkills && info ? (info.calls.length ? `calls ${info.calls.map(c => c.name).join(', ')}` : '') : f.description;
  return (
    <div className={`tree-row ${ctx.selected === node.id ? 'selected' : ''} ${node.copyOf ? 'dim' : ''}`} data-node-id={node.id} onClick={() => ctx.select(node.id)}>
      <span className="tree-chevron leaf" />
      <span className={`dot dot-${worstLevel(f)}`} />
      <Icon name={KIND_ICON[f.kind]} className={`kind-${f.kind}`} />
      <span className="tree-name">{inSkills ? `/${node.name}` : node.name}</span>
      {note && <span className="tree-note">{note}</span>}
      <span className="tree-meta">
        {node.copyOf && <span className="badge badge-copy">copy</span>}
        {source && <span className="badge badge-source" title={source.note}>{source.label}</span>}
        {inSkills && info ? <span className="badge badge-origin">{info.plugin ?? info.origin}</span> : <span className={`badge badge-kind-${f.kind}`}>{KIND_LABEL[f.kind]}</span>}
        {!inSkills && f.loading !== 'config' && <span className={`badge badge-load-${f.loading}`} title={f.loadingNote}>{LOADING_LABEL[f.loading]}</span>}
        <span className="mono">{f.lines}</span>
      </span>
    </div>
  );
}

function LinkRow({ node, ctx }: { node: TreeLink; ctx: TreeContext }) {
  return (
    <div className={`tree-row ${ctx.selected === node.id ? 'selected' : ''}`} data-node-id={node.id} onClick={() => ctx.select(node.id)}>
      <span className="tree-chevron leaf" />
      <Icon name="link" className="tree-link-icon" />
      <span className="tree-name">{node.name}</span>
      <span className="tree-note">shared with {displayPath(ctx.home, node.target)}</span>
      <span className="tree-meta"><span className="badge badge-origin">link</span></span>
    </div>
  );
}

function TreeItems({ nodes, inSkills, ctx }: { nodes: TreeNode[]; inSkills: boolean; ctx: TreeContext }) {
  return (
    <ul>
      {nodes.filter(n => ctx.isVisible(n.id)).map(node => (
        <li key={node.id}>
          {node.type === 'folder' && <FolderRow node={node} ctx={ctx} />}
          {node.type === 'file' && <FileRow node={node} inSkills={inSkills} ctx={ctx} />}
          {node.type === 'link' && <LinkRow node={node} ctx={ctx} />}
          {node.type === 'folder' && ctx.isOpen(node.id) && <TreeItems nodes={node.children} inSkills={inSkills} ctx={ctx} />}
        </li>
      ))}
    </ul>
  );
}

function Legend() {
  return (
    <>
      <p className="muted small">Pick a folder, file or skill to see what it is, when it loads and how big it is.</p>
      <div className="detail-section">
        <h3>File types</h3>
        {(Object.keys(KIND_LABEL) as Kind[]).map(kind => (
          <div key={kind} className="legend-row">
            <Icon name={KIND_ICON[kind]} className={`kind-${kind}`} />
            <div><b>{KIND_LABEL[kind]}</b> <span className="muted">{KIND_WHAT[kind]}</span></div>
          </div>
        ))}
      </div>
    </>
  );
}

function SessionSection({ project, inv, tool, setTool }: { project: Project; inv: Inventory; tool: ToolName; setTool: (t: ToolName) => void }) {
  const session = tool === 'claude' ? project.claudeSession : project.cursorSession;
  return (
    <div className="detail-section">
      <h3>Start a session here</h3>
      <div className="map-tools" role="radiogroup" aria-label="Tool">
        {(['claude', 'cursor'] as ToolName[]).map(t => (
          <button key={t} type="button" role="radio" aria-checked={tool === t} className={`btn btn-ghost btn-small ${tool === t ? 'active' : ''}`} onClick={() => setTool(t)}>
            {t === 'claude' ? 'Claude' : 'Cursor'}
          </button>
        ))}
      </div>
      <p className="map-total">
        {tool === 'claude' ? 'Claude' : 'Cursor'} loads <strong>{formatTokens(session.tokens)} tokens</strong> before you type anything
        <span className="muted"> ({percentOf(session.tokens, inv.contextWindow)} of a {(inv.contextWindow / 1000).toFixed(0)}K context window)</span>
      </p>
      {tool === 'cursor' && <p className="muted small">Cursor's global User Rules live in Cursor Settings &gt; Rules, not in files, so they can't be shown here.</p>}
      <ul className="session-items">
        {session.items.map(item => (
          <li key={item.path}><Link to={editorLink(item.path)}>{item.label}</Link><span className="muted small">{formatTokens(item.tokens)}</span></li>
        ))}
      </ul>
    </div>
  );
}

function IconPicker({ path, overrides, setOverrides }: { path: string; overrides: MapOverrides; setOverrides: (o: MapOverrides) => void }) {
  const [open, setOpen] = useState(false);
  const current = overrides.folders[path]?.icon ?? null;
  const pick = (icon: string | null) => saveOverride('set_folder_override', { path, icon, label: overrides.folders[path]?.label ?? null }, setOverrides);
  return (
    <div className="detail-section">
      <h3>Icon</h3>
      <button type="button" className="btn btn-ghost btn-small" onClick={() => setOpen(!open)}>{open ? 'Done' : 'Change icon'}</button>
      {open && (
        <div className="icon-picker">
          <button type="button" className={current === null ? 'active' : ''} title="Default" onClick={() => pick(null)}>auto</button>
          {FOLDER_ICONS.map(icon => (
            <button key={icon} type="button" className={current === icon ? 'active' : ''} title={icon} onClick={() => pick(icon)}><Icon name={icon} /></button>
          ))}
        </div>
      )}
    </div>
  );
}

function SourceEditor({ id, current, overrides, save }: { id: string; current: string | null; overrides: MapOverrides; save: (label: string | null) => void }) {
  const [text, setText] = useState(current ?? '');
  const listId = `source-labels-${id}`;
  return (
    <form className="source-editor" onSubmit={e => { e.preventDefault(); save(text.trim() || null); }}>
      <input type="text" list={listId} value={text} placeholder="e.g. a teammate or a team" aria-label="Source label" onChange={e => setText(e.target.value)} />
      <datalist id={listId}>{customLabels(overrides).map(l => <option key={l} value={l} />)}</datalist>
      <button type="submit" className="btn btn-primary btn-small" disabled={!text.trim()}>Set</button>
      {current && <button type="button" className="btn btn-ghost btn-small" onClick={() => save(null)}>Clear</button>}
    </form>
  );
}

function FolderSource({ path, overrides, setOverrides }: { path: string; overrides: MapOverrides; setOverrides: (o: MapOverrides) => void }) {
  const current = overrides.sources[path] ?? null;
  return (
    <div className="detail-section">
      <h3>Source</h3>
      <p>{current ? `Everything in here is labelled "${current}".` : 'Label everything in here as ...'}</p>
      <SourceEditor key={path} id="folder" current={current} overrides={overrides} save={label => saveOverride('set_source_label', { prefix: path, label }, setOverrides)} />
    </div>
  );
}

function FolderDetail({ node, inv, overrides, setOverrides, tool, setTool }: { node: TreeFolder; inv: Inventory; overrides: MapOverrides; setOverrides: (o: MapOverrides) => void; tool: ToolName; setTool: (t: ToolName) => void }) {
  const copies = node.fileCount - Object.values(node.counts).reduce((a, b) => a + b, 0);
  return (
    <>
      <h2 className="detail-head"><Icon name={node.icon} className="tree-folder-icon" />{node.name}</h2>
      {node.path && <div className="detail-path">{displayPath(inv.home, node.path)}</div>}
      <div className="detail-section"><p>{node.blurb}</p></div>
      <div className="detail-section">
        <h3>Inside</h3>
        <div className="chips">
          {(Object.entries(node.counts) as [Kind, number][]).map(([kind, n]) => <span key={kind} className={`badge badge-kind-${kind}`}>{n} {KIND_LABEL[kind].toLowerCase()}</span>)}
          {node.alwaysLoaded > 0 && <span className="badge badge-load-always">{node.alwaysLoaded} load every session</span>}
          {copies > 0 && <span className="badge badge-copy">{copies} worktree {copies === 1 ? 'copy' : 'copies'}</span>}
        </div>
      </div>
      {node.project && <SessionSection project={node.project} inv={inv} tool={tool} setTool={setTool} />}
      {node.project && <div className="detail-section"><NewFileButtons root={node.project.root} kinds={['claudeRule', 'claudeSkill']} /></div>}
      {node.path && <IconPicker path={node.path} overrides={overrides} setOverrides={setOverrides} />}
      {node.path && <FolderSource path={node.path} overrides={overrides} setOverrides={setOverrides} />}
    </>
  );
}

function LinkDetail({ node, inv, select }: { node: TreeLink; inv: Inventory; select: (id: string) => void }) {
  return (
    <>
      <h2 className="detail-head"><Icon name="link" className="tree-link-icon" />{node.name}</h2>
      <div className="detail-path">{displayPath(inv.home, node.path)}</div>
      <div className="detail-section">
        <h3>Shared with</h3>
        <p>A symlink to <span className="mono">{displayPath(inv.home, node.target)}</span>. Both profiles read the same files, so they are counted once.</p>
      </div>
      <button type="button" className="btn btn-ghost btn-small" onClick={() => select(node.targetId)}>Go to the original</button>
    </>
  );
}

function SkillChips({ files, select, empty }: { files: ConfigFile[]; select: (id: string) => void; empty: string }) {
  if (files.length === 0) return <p className="muted small">{empty}</p>;
  return (
    <div className="chips">
      {files.map(f => (
        <button key={f.path} type="button" className="chip-button" onClick={() => select(f.path)}>{f.kind === 'skill' ? `/${f.name}` : f.name}</button>
      ))}
    </div>
  );
}

function SkillLinks({ info, inv, overrides, select }: { info: SkillInfo; inv: Inventory; overrides: MapOverrides; select: (id: string) => void }) {
  const categories = categoriesWith(overrides);
  const category = categories.find(c => c.id === info.category) ?? categories[categories.length - 1];
  return (
    <>
      <div className="detail-section">
        <div className="chips">
          <span className="badge badge-category"><Icon name={category.icon} /> {category.name}</span>
          <span className="badge badge-origin">{info.plugin ? `plugin: ${info.plugin}` : info.origin}</span>
        </div>
        {info.copyOf && <p className="muted small">A worktree copy of <button type="button" className="chip-button" onClick={() => select(info.copyOf ?? '')}>{displayPath(inv.home, info.copyOf)}</button></p>}
      </div>
      <div className="detail-section">
        <h3>Calls these skills ({info.calls.length})</h3>
        <SkillChips files={info.calls} select={select} empty="None." />
      </div>
      <div className="detail-section">
        <h3>Called by ({info.calledBy.length})</h3>
        <SkillChips files={info.calledBy} select={select} empty="No other skill calls it." />
      </div>
      <div className="detail-section">
        <h3>Triggered from ({info.triggers.length})</h3>
        <SkillChips files={info.triggers} select={select} empty={`Nothing names it. Claude picks it from the description, or you type /${info.name}.`} />
      </div>
    </>
  );
}

function CategoryPicker({ info, overrides, setOverrides }: { info: SkillInfo; overrides: MapOverrides; setOverrides: (o: MapOverrides) => void }) {
  return (
    <div className="detail-section">
      <h3>Move to category</h3>
      <select value={overrides.skills[info.name] ?? ''} onChange={e => saveOverride('set_skill_category', { name: info.name, category: e.target.value || null }, setOverrides)}>
        <option value="">Automatic</option>
        {categoriesWith(overrides).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </div>
  );
}

function FileSourceSection({ f, source, overrides, setOverrides }: { f: ConfigFile; source: FileSource | null; overrides: MapOverrides; setOverrides: (o: MapOverrides) => void }) {
  return (
    <div className="detail-section">
      <h3>Source</h3>
      <p>{source ? source.note : f.kind === 'skill' ? 'No source yet. Label it to remember who it came from.' : 'Not tracked in git, and no label covers it.'}</p>
      {f.kind === 'skill' && <SourceEditor key={f.path} id="skill" current={overrides.skillSources[f.name] ?? null} overrides={overrides} save={label => saveOverride('set_skill_source_label', { name: f.name, label }, setOverrides)} />}
    </div>
  );
}

function FileDetail({ node, inv, overrides, setOverrides, select, skillByPath, sourceByPath }: { node: TreeFile; inv: Inventory; overrides: MapOverrides; setOverrides: (o: MapOverrides) => void; select: (id: string) => void; skillByPath: Map<string, SkillInfo>; sourceByPath: Map<string, FileSource> }) {
  const f = node.file;
  const info = skillByPath.get(f.path);
  const source = sourceByPath.get(f.path) ?? null;
  return (
    <>
      <h2 className="detail-head"><Icon name={KIND_ICON[f.kind]} className={`kind-${f.kind}`} />{f.kind === 'skill' ? `/${f.name}` : f.name}</h2>
      <div className="detail-path">{displayPath(inv.home, f.path)}</div>
      <div className="chips">
        <span className={`badge badge-kind-${f.kind}`}>{KIND_LABEL[f.kind]}</span>
        <span className={`badge badge-tool-${f.tool}`}>{TOOL_LABEL[f.tool]}</span>
        <span className={`badge badge-load-${f.loading}`}>{LOADING_LABEL[f.loading]}</span>
        {source && <span className="badge badge-source" title={source.note}>{source.label}</span>}
      </div>
      {f.issues.map(issue => <div key={issue} className="issue">{issue}</div>)}
      {info && <SkillLinks info={info} inv={inv} overrides={overrides} select={select} />}
      <div className="detail-section">
        <h3>What it is</h3>
        {f.description && <p>{f.description}</p>}
        <p className={f.description ? 'muted small' : ''}>{KIND_WHAT[f.kind]}</p>
      </div>
      <div className="detail-section">
        <h3>When it loads</h3>
        <p>{f.loadingNote}</p>
        {f.mirroredFrom && <p className="muted small">Mirrored by Hippo from {f.mirroredFrom}. Edit the Claude rule, not this copy.</p>}
        {f.linkTarget && <p className="muted small">Symlink to {f.linkTarget}.</p>}
      </div>
      <div className="detail-section">
        <h3>Size</h3>
        <div className="skill-gauges">{f.budgets.map(b => <Gauge key={b.label} budget={b} compact />)}</div>
        {f.budgets.filter(b => b.level !== 'ok').map(b => <p key={b.label} className="small text-warn">{b.label}: {b.note}</p>)}
        <p className="muted small">{f.lines} lines, {formatTokens(f.tokens)} tokens{f.budgets.length === 0 ? '. No documented limit.' : '.'}</p>
      </div>
      {info && <CategoryPicker info={info} overrides={overrides} setOverrides={setOverrides} />}
      {(info || f.kind === 'rule') && <FileSourceSection f={f} source={source} overrides={overrides} setOverrides={setOverrides} />}
      {!info && <ReferencesPanel file={f} inventory={inv} />}
      <Link className="btn btn-primary btn-small" to={editorLink(f.path)}>Open in editor</Link>
    </>
  );
}

export default function MapPage() {
  const { data, loading, error } = useInventory();
  const [params] = useSearchParams();
  const [view, setView] = useState<MapView>(() => readMapView());
  const [overrides, setOverrides] = useState<MapOverrides>(NO_OVERRIDES);
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>(ALL);
  const [expanded, setExpanded] = useState<Set<string> | null>(null);
  const [selected, setSelected] = useState<string | null>(params.get('select'));
  const [tool, setTool] = useState<ToolName>('claude');

  const wanted = params.get('select');
  useEffect(() => loadOverrides(setOverrides), []);
  useEffect(() => selectFromUrl(wanted, setSelected), [wanted]);
  useEffect(() => scrollRowIntoView(selected), [selected]);

  const model = useMemo(() => (data ? buildModel(data, overrides) : null), [data, overrides]);

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;
  if (!data || !model) return null;

  const open = expanded ?? defaultExpanded(model, selected);
  const visible = visibleWith(model, query, sourceFilter);
  const activeView = MAP_VIEWS.find(v => v.id === view)?.ready ? view : 'tree';
  const chooseView = (v: MapView) => { writeMapView(localStorage, v); setView(v); };
  const select = (id: string) => {
    setSelected(id);
    setExpanded(new Set([...open, ...(model.ancestors.get(id) ?? [])]));
  };
  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };
  const ctx: TreeContext = {
    home: data.home,
    selected,
    isOpen: id => (visible ? visible.has(id) : open.has(id)),
    isVisible: id => visible === null || visible.has(id),
    select,
    toggle,
    skillByPath: model.skillByPath,
    sourceByPath: model.sourceByPath,
  };
  const node = selected ? model.nodes.get(selected) ?? null : null;

  return (
    <>
      <h1>Map</h1>
      <p className="page-subtitle">
        Every config file Claude and Cursor read: where it lives, when it loads and how big it is. Open folders with the arrow, pick anything for details.
      </p>

      <div className="map-toolbar">
        <div className="view-tabs" role="tablist" aria-label="View">
          {MAP_VIEWS.map(v => (
            <button key={v.id} type="button" role="tab" aria-selected={activeView === v.id} className={activeView === v.id ? 'active' : ''} disabled={!v.ready} title={v.ready ? v.label : `${v.label}: coming next`} onClick={() => chooseView(v.id)}>
              <Icon name={v.icon} /> {v.label}
            </button>
          ))}
        </div>
        <input className="filter-input" type="search" placeholder="Filter by name" value={query} onChange={e => setQuery(e.target.value)} aria-label="Filter by name" />
        <button type="button" className="btn btn-ghost btn-small" onClick={() => setExpanded(new Set([...folderIds(model.files), ...folderIds(model.skills)]))}>Expand all</button>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => setExpanded(new Set())}>Collapse all</button>
      </div>
      <div className="source-chips" role="radiogroup" aria-label="Source">
        <span>Source</span>
        {sourceChips(model).map(c => (
          <button key={c.label} type="button" role="radio" aria-checked={sameFilter(sourceFilter, c.filter)} className={`chip-button ${sameFilter(sourceFilter, c.filter) ? 'active' : ''}`} onClick={() => setSourceFilter(c.filter)}>{c.label}</button>
        ))}
      </div>

      <div className="map-layout">
        {activeView === 'radial' ? (
          <RadialMap home={data.home} files={model.files} skills={model.skills} skillByPath={model.skillByPath} sourceByPath={model.sourceByPath} open={open} visible={visible} selected={selected} select={select} toggle={toggle} />
        ) : (
          <div className="map-tree-panel tree">
            <TreeItems nodes={[model.files]} inSkills={false} ctx={ctx} />
            <TreeItems nodes={[model.skills]} inSkills ctx={ctx} />
          </div>
        )}
        <aside className="map-detail">
          {!node && <Legend />}
          {node?.type === 'folder' && <FolderDetail node={node} inv={data} overrides={overrides} setOverrides={setOverrides} tool={tool} setTool={setTool} />}
          {node?.type === 'file' && <FileDetail node={node} inv={data} overrides={overrides} setOverrides={setOverrides} select={select} skillByPath={model.skillByPath} sourceByPath={model.sourceByPath} />}
          {node?.type === 'link' && <LinkDetail node={node} inv={data} select={select} />}
        </aside>
      </div>
    </>
  );
}
