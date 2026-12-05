import { useEffect, useMemo, useState } from 'react';
import { IconSprite } from './Icons';
import { fitConstellation, renderConstellation, type ConstellationScene } from './constellationCanvas';
import { BEAM_LEGEND, TYPE_CHIPS, buildGraph, seedPositions, starIdFor, type ChipKind, type Graph, type Star } from '../lib/constellation';
import { KIND_WHAT, USE_LABEL, type FileSource, type SkillInfo, type ToolInfo, type TreeFolder } from '../lib/configmap';
import { KIND_LABEL, displayPath } from '../lib/format';

interface Props {
  home: string;
  skills: TreeFolder;
  tools: TreeFolder;
  skillByPath: Map<string, SkillInfo>;
  sourceByPath: Map<string, FileSource>;
  toolByPath: Map<string, ToolInfo>;
  visible: Set<string> | null;
  selected: string | null;
  select: (id: string) => void;
  folded: Set<string>;
  toggleFold: (id: string) => void;
}

type TipInput = Pick<Props, 'home' | 'skillByPath' | 'sourceByPath'>;

const linkLine = (star: Star): string => (star.degree === 0 ? 'No links: nothing names it and it names nothing.' : `${star.degree} ${star.degree === 1 ? 'link' : 'links'}`);

function tipLines(p: TipInput, star: Star): string[] {
  const node = star.node;
  if (node.type === 'folder') return [node.name, node.blurb, `${star.members} ${star.members === 1 ? 'skill' : 'skills'} folded. Click to unfold.`];
  if (node.type === 'tool') {
    const t = node.tool;
    return [t.name, `${USE_LABEL[t.kind]}${t.exists ? '' : ', not found'}`, linkLine(star), displayPath(p.home, t.path)];
  }
  if (node.type !== 'file') return [node.name];
  const f = node.file;
  const info = p.skillByPath.get(f.path);
  const source = p.sourceByPath.get(f.path)?.note ?? '';
  if (f.kind === 'skill' && info) {
    return [`/${f.name}`, f.description || KIND_WHAT.skill, `Calls ${info.calls.length}, called by ${info.calledBy.length}, triggered from ${info.triggers.length}`, linkLine(star), source].filter(Boolean);
  }
  return [displayPath(p.home, f.path), f.description, `${KIND_LABEL[f.kind]}, ${f.lines} lines`, linkLine(star), source].filter(Boolean);
}

const ALL_CHIPS = new Set<ChipKind>(TYPE_CHIPS.map(c => c.kind));

function countOf(graph: Graph, kind: ChipKind): number {
  return graph.stars.reduce((n, s) => n + (s.kind === kind ? 1 : kind === 'skill' && s.kind === 'category' ? s.members : 0), 0);
}

function toggled<T>(set: Set<T>, item: T): Set<T> {
  const next = new Set(set);
  if (next.has(item)) next.delete(item);
  else next.add(item);
  return next;
}

export function ConstellationMap(props: Props) {
  const { home, skills, tools, skillByPath, sourceByPath, toolByPath, visible, selected, select, folded, toggleFold } = props;
  const [shown, setShown] = useState<Set<ChipKind>>(ALL_CHIPS);
  const [orphans, setOrphans] = useState(false);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const graph = useMemo(() => buildGraph({ skills, tools, skillByPath, toolByPath }, folded), [skills, tools, skillByPath, toolByPath, folded]);
  const seeds = useMemo(() => seedPositions(graph), [graph]);
  const scene = useMemo<ConstellationScene>(() => ({ graph, seeds, visible, shown, orphans, selected: starIdFor(graph, selected), tip: star => tipLines({ home, skillByPath, sourceByPath }, star) }), [graph, seeds, visible, shown, orphans, selected, home, skillByPath, sourceByPath]);
  const orphanCount = graph.stars.filter(s => s.degree === 0).length;

  useEffect(() => renderConstellation(host, scene, { select, fold: toggleFold }), [host, scene, select, toggleFold]);

  return (
    <div className="map-constellation-panel">
      <div className="constellation-bar">
        <div className="constellation-chips" aria-label="Show">
          {TYPE_CHIPS.map(c => (
            <button key={c.kind} type="button" className={`chip-button ${shown.has(c.kind) ? 'active' : 'off'}`} aria-pressed={shown.has(c.kind)} onClick={() => setShown(toggled(shown, c.kind))}>
              {c.label} <span className="chip-count">{countOf(graph, c.kind)}</span>
            </button>
          ))}
          <button type="button" className={`chip-button chip-orphans ${orphans ? 'active' : ''}`} aria-pressed={orphans} title="Highlight stars with no links" onClick={() => setOrphans(!orphans)}>
            Orphans <span className="chip-count">{orphanCount}</span>
          </button>
        </div>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => fitConstellation(host)}>Fit</button>
        <span className="radial-hint">Bigger stars have more links. Hover to trace, drag to pin, click a cluster name to fold it.</span>
      </div>
      <div ref={setHost} className="constellation-host" />
      <div className="constellation-legend">
        {BEAM_LEGEND.map(b => <span key={b.kind}><i className={`legend-${b.kind}`} />{b.label}</span>)}
      </div>
      <IconSprite prefix="ci" />
    </div>
  );
}
