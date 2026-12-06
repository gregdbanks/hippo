import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useInventory } from '../hooks/useInventory';
import { useMapOverrides } from '../hooks/useMapOverrides';
import { useSkillUsage } from '../hooks/useSkillUsage';
import { Gauge } from '../components/Gauge';
import { FOLDER_ICONS, Icon } from '../components/Icons';
import { NewFileButtons } from '../components/NewFileForm';
import { ConstellationMap } from '../components/ConstellationMap';
import { LayersMap } from '../components/LayersMap';
import { RadialMap } from '../components/RadialMap';
import { ReferencesPanel } from '../components/ReferencesPanel';
import { SkillCardProvider, SkillHoverChip, SkillRefMarkdown } from '../components/SkillHoverCard';
import {
  KIND_ICON,
  KIND_WHAT,
  MAP_VIEWS,
  ORIGIN_LABEL,
  USE_ICON,
  USE_LABEL,
  USE_WHAT,
  buildTree,
  categoriesWith,
  customLabels,
  flip,
  folderIds,
  indexTree,
  isMapView,
  isOwn,
  matchesSource,
  openFolders,
  pluginCard,
  readMapView,
  skillInfos,
  skillTree,
  skillsByCategory,
  sourceLabels,
  sourcesByPath,
  toolId,
  toolInfos,
  toolTree,
  visibleIds,
  writeMapView,
  type FileSource,
  type MapView,
  type PluginCard,
  type SkillInfo,
  type SourceFilter,
  type ToolInfo,
  type TreeFile,
  type TreeFolder,
  type TreeLink,
  type TreeNode,
  type TreeTool,
} from '../lib/configmap';
import { ALL_BANDS, type BandId } from '../lib/layers';
import { KIND_LABEL, LOADING_LABEL, TOOL_LABEL, displayPath, editorLink, formatTokens, percentOf, timeAgo, worstLevel } from '../lib/format';
import { SKILL_ORDERS, USAGE_DAYS, firstRecorded, isUnused, orderSkills, shortDate, unusedSummary, usageByPath, useCountLabel, type SkillOrder, type SkillUsage } from '../lib/usage';
import { isMarkdownPath, previewLines, splitFrontmatter } from '../lib/contents';
import { renderMarkdown } from '../lib/markdown';
import { skillRefsOf } from '../lib/skillrefs';
import type { ConfigFile, FileData, Inventory, Kind, MapOverrides, Project, UsageEvent } from '../lib/types';

type ToolName = 'claude' | 'cursor';

interface Model {
  files: TreeFolder;
  skills: TreeFolder;
  tools: TreeFolder;
  nodes: Map<string, TreeNode>;
  ancestors: Map<string, string[]>;
  skillList: SkillInfo[];
  skillByPath: Map<string, SkillInfo>;
  sourceByPath: Map<string, FileSource>;
  toolByPath: Map<string, ToolInfo>;
  usage: Map<string, SkillUsage>;
}

function buildModel(inv: Inventory, overrides: MapOverrides, events: UsageEvent[], order: SkillOrder): Model {
  const infos = skillInfos(inv, overrides);
  const usage = usageByPath(events, infos);
  const toolList = toolInfos(inv);
  const files = buildTree(inv, overrides);
  const skills = skillTree(skillsByCategory(infos, overrides).map(g => ({ ...g, skills: orderSkills(g.skills, order, usage) })));
  const tools = toolTree(inv.home, toolList);
  return {
    files,
    skills,
    tools,
    ...indexTree([files, skills, tools]),
    skillList: infos,
    skillByPath: new Map(infos.map(i => [i.file.path, i])),
    sourceByPath: sourcesByPath(inv, overrides),
    toolByPath: new Map(toolList.map(t => [t.path, t])),
    usage,
  };
}

const ALL: SourceFilter = { kind: 'all' };

const sameFilter = (a: SourceFilter, b: SourceFilter) => a.kind === b.kind && (a.kind !== 'label' || b.kind !== 'label' || a.label === b.label);

function sourceChips(model: Model): { filter: SourceFilter; label: string }[] {
  return [{ filter: ALL, label: 'All' }, { filter: { kind: 'mine' }, label: 'Mine' }, ...sourceLabels(model.sourceByPath).map(label => ({ filter: { kind: 'label' as const, label }, label }))];
}

function visibleWith(model: Model, inv: Inventory, query: string, filter: SourceFilter, unusedOnly: boolean): Set<string> | null {
  const passes = (f: ConfigFile) => matchesSource(filter, model.skillByPath.get(f.path), model.sourceByPath.get(f.path) ?? null, isOwn(f, inv.gitUser));
  const unused = (f: ConfigFile) => f.kind === 'skill' && isUnused(model.usage.get(f.path));
  const keep = filter.kind === 'all' && !unusedOnly ? null : (node: TreeFile | TreeTool) => (node.type === 'file' ? passes(node.file) && (!unusedOnly || unused(node.file)) : !unusedOnly && node.tool.usedBy.some(passes));
  if (!query.trim() && !keep) return null;
  return new Set([model.files, model.skills, model.tools].flatMap(root => [...(visibleIds(root, query, keep) ?? [])]));
}

function defaultExpanded(model: Model, selected: string | null): Set<string> {
  const firstLevel = model.files.children.filter((c): c is TreeFolder => c.type === 'folder').map(c => c.id);
  const categories = model.skills.children.map(c => c.id);
  const toolFolders = model.tools.children.map(c => c.id);
  return new Set([model.files.id, ...firstLevel, model.skills.id, ...categories, model.tools.id, ...toolFolders, ...(model.ancestors.get(selected ?? '') ?? [])]);
}

const baseName = (path: string): string => path.split('/').pop() ?? path;

const viewFromUrl = (wanted: string | null): MapView => (isMapView(wanted) ? wanted : readMapView());

function selectFromUrl(wanted: string | null, handled: string | null, select: (id: string) => void, setHandled: (id: string) => void): () => void {
  if (wanted && wanted !== handled) {
    select(wanted);
    setHandled(wanted);
  }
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
  order: SkillOrder;
  usage: Map<string, SkillUsage>;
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
  const uses = inSkills && info && ctx.order !== 'name' ? ctx.usage.get(f.path) : undefined;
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
        {inSkills && info ? <span className="badge badge-origin">{info.plugin ?? ORIGIN_LABEL[info.origin]}</span> : <span className={`badge badge-kind-${f.kind}`}>{KIND_LABEL[f.kind]}</span>}
        {!inSkills && f.loading !== 'config' && <span className={`badge badge-load-${f.loading}`} title={f.loadingNote}>{LOADING_LABEL[f.loading]}</span>}
        {inSkills && info && ctx.order !== 'name'
          ? <span className={`mono tree-uses ${uses?.total ? '' : 'tree-unused'}`}>{useCountLabel(uses)}</span>
          : <span className="mono">{f.lines}</span>}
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

function ToolRow({ node, ctx }: { node: TreeTool; ctx: TreeContext }) {
  const t = node.tool;
  return (
    <div className={`tree-row ${ctx.selected === node.id ? 'selected' : ''}`} data-node-id={node.id} onClick={() => ctx.select(node.id)}>
      <span className="tree-chevron leaf" />
      <span className={`dot dot-${t.exists ? 'ok' : 'over'}`} />
      <Icon name={USE_ICON[t.kind]} className="kind-tool" />
      <span className="tree-name">{node.name}</span>
      {t.uses.length > 0 && <span className="tree-note">reads {t.uses.map(baseName).join(', ')}</span>}
      <span className="tree-meta">
        {!t.exists && <span className="badge badge-missing">not found</span>}
        <span className="badge badge-origin">{USE_LABEL[t.kind].toLowerCase()}</span>
        <span className="mono">used by {t.usedBy.length + t.usedByTools.length}</span>
      </span>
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
          {node.type === 'tool' && <ToolRow node={node} ctx={ctx} />}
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
        <div className="legend-row">
          <Icon name={USE_ICON.script} className="kind-tool" />
          <div><b>Tool</b> <span className="muted">A script or data file outside the config that a skill or instruction file points to.</span></div>
        </div>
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
      {files.map(f => (f.kind === 'skill'
        ? <SkillHoverChip key={f.path} path={f.path} onClick={() => select(f.path)}>/{f.name}</SkillHoverChip>
        : <button key={f.path} type="button" className="chip-button" onClick={() => select(f.path)}>{f.name}</button>))}
    </div>
  );
}

function ToolChip({ tool, home, select }: { tool: { path: string; exists: boolean }; home: string; select: (id: string) => void }) {
  return (
    <>
      <button type="button" className={`chip-button chip-path ${tool.exists ? '' : 'chip-missing'}`} title={tool.path} onClick={() => select(toolId(tool.path))}>{displayPath(home, tool.path)}</button>
      {!tool.exists && <span className="badge badge-missing">not found</span>}
    </>
  );
}

function UsesTools({ f, home, select }: { f: ConfigFile; home: string; select: (id: string) => void }) {
  if (f.uses.length === 0) return null;
  const direct = f.uses.filter(u => u.via === null);
  return (
    <div className="detail-section">
      <h3>Uses tools ({direct.length})</h3>
      <div className="chips">{direct.map(u => <ToolChip key={u.path} tool={u} home={home} select={select} />)}</div>
      {f.uses.filter(u => u.via !== null).map(u => (
        <p key={u.path} className="muted small tool-via">{baseName(u.via ?? '')} reads <ToolChip tool={u} home={home} select={select} /></p>
      ))}
    </div>
  );
}

function ToolDetail({ node, inv, toolByPath, select }: { node: TreeTool; inv: Inventory; toolByPath: Map<string, ToolInfo>; select: (id: string) => void }) {
  const t = node.tool;
  const lookup = (paths: string[]) => paths.map(p => toolByPath.get(p)).filter((x): x is ToolInfo => x !== undefined);
  const scripts = lookup(t.usedByTools);
  const reads = lookup(t.uses);
  return (
    <>
      <h2 className="detail-head"><Icon name={USE_ICON[t.kind]} className="kind-tool" />{t.name}</h2>
      <div className="detail-path">{displayPath(inv.home, t.path)}</div>
      <div className="chips">
        <span className="badge badge-origin">{USE_LABEL[t.kind]}</span>
        {!t.exists && <span className="badge badge-missing">not found</span>}
      </div>
      {!t.exists && <div className="issue">Nothing exists at this path. The files below still point to it.</div>}
      <div className="detail-section">
        <h3>What it is</h3>
        <p>{USE_WHAT[t.kind]}</p>
      </div>
      <div className="detail-section">
        <h3>Used by ({t.usedBy.length + scripts.length})</h3>
        <div className="chips">
          {t.usedBy.map(f => <button key={f.path} type="button" className="chip-button" onClick={() => select(f.path)}>{f.kind === 'skill' ? `/${f.name}` : f.name}</button>)}
          {scripts.map(s => <ToolChip key={s.path} tool={s} home={inv.home} select={select} />)}
        </div>
      </div>
      <div className="detail-section">
        <h3>Uses ({reads.length})</h3>
        {reads.length === 0 ? <p className="muted small">{t.kind === 'script' ? 'No other home files found in it.' : 'A data file. It does not point anywhere.'}</p> : <div className="chips">{reads.map(r => <ToolChip key={r.path} tool={r} home={inv.home} select={select} />)}</div>}
      </div>
    </>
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
          <span className="badge badge-origin">{info.plugin ? `plugin: ${info.plugin}` : ORIGIN_LABEL[info.origin]}</span>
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

const SPARK = { width: 120, height: 24, bar: 3 };

function UsageSpark({ days }: { days: number[] }) {
  const peak = Math.max(1, ...days);
  const step = SPARK.width / days.length;
  return (
    <svg className="usage-spark" viewBox={`0 0 ${SPARK.width} ${SPARK.height}`} preserveAspectRatio="none" role="img" aria-label={`Uses per day over the last ${USAGE_DAYS} days`}>
      {days.map((n, i) => {
        const h = n === 0 ? 2 : Math.max(3, Math.round((n / peak) * SPARK.height));
        return <rect key={i} className={n === 0 ? 'empty' : ''} x={i * step} y={SPARK.height - h} width={SPARK.bar} height={h} />;
      })}
    </svg>
  );
}

function UsageLine({ usage, since }: { usage: SkillUsage | undefined; since: string | null }) {
  const from = since ? ` since ${shortDate(since)}` : '';
  if (!usage || usage.total === 0 || usage.last === null) return <p className="muted small usage-line">Not used in any session recorded here{from}.</p>;
  return (
    <div className="usage-line">
      <p className="map-total">
        Used <strong>{usage.total} {usage.total === 1 ? 'time' : 'times'}</strong>, last {timeAgo(usage.last)}
        <span className="muted">, {usage.loaded} loaded / {usage.typed} typed</span>
      </p>
      <UsageSpark days={usage.days} />
      <p className="muted small">{usage.recent} in the last {USAGE_DAYS} days{from ? `, counting${from}` : ''}.</p>
    </div>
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

const installedOn = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

function PluginSection({ card, filterSource }: { card: PluginCard | null; filterSource: (filter: SourceFilter) => void }) {
  if (!card) return null;
  return (
    <div className="detail-section plugin-card">
      <h3>Plugin</h3>
      <p>{card.name}, from the {card.marketplace} marketplace{card.version ? `, version ${card.version}` : ''}{card.scope ? ` (${card.scope} scope)` : ''}.</p>
      {card.installedAt && <p className="muted small">Installed {installedOn(card.installedAt)}.</p>}
      <p className="muted small">
        Brings {card.skills} {card.skills === 1 ? 'skill' : 'skills'}. <button type="button" className="chip-button" onClick={() => filterSource({ kind: 'label', label: card.name })}>Show only its skills</button>
      </p>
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

type ContentsState = { status: 'loading' } | { status: 'ok'; text: string } | { status: 'error'; message: string };

function loadContents(path: string, set: (s: ContentsState) => void): () => void {
  let live = true;
  invoke<FileData>('read_file', { path })
    .then(f => { if (live) set({ status: 'ok', text: f.content }); })
    .catch((err: unknown) => { if (live) set({ status: 'error', message: err instanceof Error ? err.message : String(err) }); });
  return () => { live = false; };
}

const DETAIL_LINES = 12;

function ContentsBody({ f, text, showAll }: { f: ConfigFile; text: string; showAll: boolean }) {
  const preview = showAll ? { text, hidden: 0 } : previewLines(text, DETAIL_LINES);
  const refs = useMemo(() => skillRefsOf(f), [f]);
  if (!isMarkdownPath(f.path)) return <pre className="file-contents-pre">{preview.text}</pre>;
  if (refs.size === 0) return <div className="guide file-contents-md" dangerouslySetInnerHTML={{ __html: renderMarkdown(preview.text) }} />;
  return <SkillRefMarkdown className="guide file-contents-md" text={preview.text} refs={refs} />;
}

function FileContents({ f }: { f: ConfigFile }) {
  const [state, setState] = useState<ContentsState>({ status: 'loading' });
  const [showAll, setShowAll] = useState(false);
  useEffect(() => loadContents(f.path, setState), [f.path]);
  const split = state.status === 'ok' ? splitFrontmatter(state.text) : null;
  const hidden = split ? previewLines(split.body, DETAIL_LINES).hidden : 0;
  return (
    <div className="detail-section file-contents">
      <div className="contents-head">
        <h3>Contents</h3>
        <Link className="btn btn-ghost btn-small" to={editorLink(f.path)}>Open in editor</Link>
      </div>
      {state.status === 'loading' && <p className="muted small">Loading...</p>}
      {state.status === 'error' && <p className="small text-warn">Couldn't read this file: {state.message}</p>}
      {split && split.description && split.description !== f.description && <p className="muted small">{split.description}</p>}
      {split && (split.body.trim() ? <ContentsBody f={f} text={split.body} showAll={showAll} /> : <p className="muted small">Empty file.</p>)}
      {hidden > 0 && (
        <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowAll(v => !v)}>
          {showAll ? 'Show less' : `Show all (${hidden} more lines)`}
        </button>
      )}
    </div>
  );
}

function FileDetail({ node, inv, overrides, setOverrides, select, skillByPath, skillList, sourceByPath, usage, since, filterSource }: { node: TreeFile; inv: Inventory; overrides: MapOverrides; setOverrides: (o: MapOverrides) => void; select: (id: string) => void; skillByPath: Map<string, SkillInfo>; skillList: SkillInfo[]; sourceByPath: Map<string, FileSource>; usage: Map<string, SkillUsage>; since: string | null; filterSource: (filter: SourceFilter) => void }) {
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
      {info && <UsageLine usage={usage.get(f.path)} since={since} />}
      {f.issues.map(issue => <div key={issue} className="issue">{issue}</div>)}
      <FileContents key={f.path} f={f} />
      {info && <SkillLinks info={info} inv={inv} overrides={overrides} select={select} />}
      {info && <PluginSection card={pluginCard(inv, skillList, info)} filterSource={filterSource} />}
      <UsesTools f={f} home={inv.home} select={select} />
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
  const [view, setView] = useState<MapView>(() => viewFromUrl(params.get('view')));
  const [overrides, setOverrides] = useMapOverrides();
  const events = useSkillUsage();
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>(ALL);
  const [order, setOrder] = useState<SkillOrder>('name');
  const [unusedOnly, setUnusedOnly] = useState(false);
  const [expanded, setExpanded] = useState<Set<string> | null>(null);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(params.get('select'));
  const [handled, setHandled] = useState<string | null>(params.get('select'));
  const [tool, setTool] = useState<ToolName>('claude');
  const [openBands, setOpenBands] = useState<Set<BandId>>(() => new Set<BandId>(['always', 'project', 'event']));
  const [folded, setFolded] = useState<Set<string>>(() => new Set());

  const model = useMemo(() => (data ? buildModel(data, overrides, events, order) : null), [data, overrides, events, order]);
  const since = useMemo(() => firstRecorded(events), [events]);
  const select = useCallback((id: string) => {
    const above = model?.ancestors.get(id) ?? [];
    setSelected(id);
    setExpanded(prev => (model ? new Set([...(prev ?? defaultExpanded(model, selected)), ...above]) : prev));
    setClosed(prev => new Set([...prev].filter(f => !above.includes(f))));
    setFolded(prev => new Set([...prev].filter(f => !above.includes(f))));
  }, [model, selected]);

  const wanted = params.get('select');
  useEffect(() => selectFromUrl(wanted, handled, select, setHandled), [wanted, handled, select]);
  useEffect(() => scrollRowIntoView(selected), [selected]);

  if (loading && !data) return <div className="loading">Scanning config files...</div>;
  if (error) return <div className="error-msg">{error}</div>;
  if (!data || !model) return null;

  const visible = visibleWith(model, data, query, sourceFilter, unusedOnly);
  const open = openFolders(expanded ?? defaultExpanded(model, selected), visible, closed);
  const unused = unusedSummary(model.skillList, model.usage);
  const activeView = MAP_VIEWS.find(v => v.id === view)?.ready ? view : 'tree';
  const chooseView = (v: MapView) => { writeMapView(localStorage, v); setView(v); };
  const toggle = (id: string) => (visible ? setClosed(flip(closed, id)) : setExpanded(flip(open, id)));
  const toggleBand = (id: BandId) => {
    const next = new Set(openBands);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpenBands(next);
  };
  const toggleFold = (id: string) => {
    const next = new Set(folded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFolded(next);
  };
  const expandTree = () => (visible ? setClosed(new Set()) : setExpanded(new Set([...folderIds(model.files), ...folderIds(model.skills), ...folderIds(model.tools)])));
  const collapseTree = () => (visible ? setClosed(new Set(visible)) : setExpanded(new Set()));
  const expandAll = () => (activeView === 'layers' ? setOpenBands(new Set(ALL_BANDS)) : activeView === 'constellation' ? setFolded(new Set()) : expandTree());
  const collapseAll = () => (activeView === 'layers' ? setOpenBands(new Set()) : activeView === 'constellation' ? setFolded(new Set(model.skills.children.map(c => c.id))) : collapseTree());
  const ctx: TreeContext = {
    home: data.home,
    selected,
    isOpen: id => open.has(id),
    isVisible: id => visible === null || visible.has(id),
    select,
    toggle,
    skillByPath: model.skillByPath,
    sourceByPath: model.sourceByPath,
    order,
    usage: model.usage,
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
        <button type="button" className="btn btn-ghost btn-small" onClick={expandAll}>Expand all</button>
        <button type="button" className="btn btn-ghost btn-small" onClick={collapseAll}>Collapse all</button>
      </div>
      <div className="source-chips" role="radiogroup" aria-label="Source">
        <span>Source</span>
        {sourceChips(model).map(c => (
          <button key={c.label} type="button" role="radio" aria-checked={sameFilter(sourceFilter, c.filter)} className={`chip-button ${sameFilter(sourceFilter, c.filter) ? 'active' : ''}`} onClick={() => setSourceFilter(c.filter)}>{c.label}</button>
        ))}
      </div>
      <div className="source-chips skill-chips-row">
        <span>Sort</span>
        <span className="seg" role="radiogroup" aria-label="Sort skills">
          {SKILL_ORDERS.map(o => (
            <button key={o.id} type="button" role="radio" aria-checked={order === o.id} className={`seg-btn ${order === o.id ? 'active' : ''}`} onClick={() => setOrder(o.id)}>{o.label}</button>
          ))}
        </span>
        <span>Show</span>
        <button type="button" role="switch" className={`chip-toggle ${unusedOnly ? 'active' : ''}`} aria-checked={unusedOnly} title={`Only skills with no use in the last ${USAGE_DAYS} days`} onClick={() => setUnusedOnly(!unusedOnly)}>Unused in {USAGE_DAYS} days</button>
        {unusedOnly && <span className="skill-filter-note" role="status">{unused.unused} of {unused.total} skills unused in the last {USAGE_DAYS} days</span>}
      </div>

      <div className="map-layout">
        {activeView === 'layers' ? (
          <LayersMap inv={data} skills={model.skills} tools={model.tools} skillByPath={model.skillByPath} sourceByPath={model.sourceByPath} toolByPath={model.toolByPath} visible={visible} selected={selected} select={select} tool={tool} setTool={setTool} openBands={openBands} toggleBand={toggleBand} />
        ) : activeView === 'constellation' ? (
          <ConstellationMap home={data.home} skills={model.skills} tools={model.tools} skillByPath={model.skillByPath} sourceByPath={model.sourceByPath} toolByPath={model.toolByPath} usage={model.usage} visible={visible} selected={selected} select={select} folded={folded} toggleFold={toggleFold} />
        ) : activeView === 'radial' ? (
          <RadialMap home={data.home} files={model.files} skills={model.skills} tools={model.tools} skillByPath={model.skillByPath} sourceByPath={model.sourceByPath} toolByPath={model.toolByPath} open={open} visible={visible} selected={selected} select={select} toggle={toggle} />
        ) : (
          <div className="map-tree-panel tree">
            <TreeItems nodes={[model.files]} inSkills={false} ctx={ctx} />
            <TreeItems nodes={[model.skills]} inSkills ctx={ctx} />
            <TreeItems nodes={[model.tools]} inSkills={false} ctx={ctx} />
          </div>
        )}
        <aside className="map-detail">
          <SkillCardProvider infos={model.skillList} overrides={overrides} home={data.home}>
            {!node && <Legend />}
            {node?.type === 'folder' && <FolderDetail node={node} inv={data} overrides={overrides} setOverrides={setOverrides} tool={tool} setTool={setTool} />}
            {node?.type === 'file' && <FileDetail node={node} inv={data} overrides={overrides} setOverrides={setOverrides} select={select} skillByPath={model.skillByPath} skillList={model.skillList} sourceByPath={model.sourceByPath} usage={model.usage} since={since} filterSource={setSourceFilter} />}
            {node?.type === 'link' && <LinkDetail node={node} inv={data} select={select} />}
            {node?.type === 'tool' && <ToolDetail node={node} inv={data} toolByPath={model.toolByPath} select={select} />}
          </SkillCardProvider>
        </aside>
      </div>
    </>
  );
}
