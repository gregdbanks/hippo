import { useEffect, useMemo, useState } from 'react';
import { Icon, IconSprite } from './Icons';
import { fitRadial, renderRadial, type RadialScene } from './radialCanvas';
import { KIND_WHAT, type FileSource, type SkillInfo, type TreeFolder, type TreeNode } from '../lib/configmap';
import { KIND_LABEL, displayPath } from '../lib/format';
import { categoryColor, layoutRadial, skillEdges } from '../lib/radial';

type Wheel = 'files' | 'skills';

interface Props {
  home: string;
  files: TreeFolder;
  skills: TreeFolder;
  skillByPath: Map<string, SkillInfo>;
  sourceByPath: Map<string, FileSource>;
  open: Set<string>;
  visible: Set<string> | null;
  selected: string | null;
  select: (id: string) => void;
  toggle: (id: string) => void;
}

const WHEELS: { id: Wheel; label: string; icon: string; hint: string }[] = [
  { id: 'files', label: 'Files', icon: 'folder', hint: 'Click a folder to open or close it. Scroll to zoom, drag to pan.' },
  { id: 'skills', label: 'Skills', icon: 'zap', hint: 'Arcs: one skill calls another. Hover a skill to trace its calls.' },
];

const wheelFor = (selected: string | null): Wheel | null => (selected === null ? null : selected === 'skills' || selected.startsWith('skills/') ? 'skills' : 'files');

function followSelection(selected: string | null, set: (w: Wheel) => void): () => void {
  const wheel = wheelFor(selected);
  if (wheel) set(wheel);
  return () => undefined;
}

function tipLines(p: SceneInput, node: TreeNode): string[] {
  if (node.type === 'folder') return [node.name, node.blurb, `${node.fileCount} ${node.fileCount === 1 ? 'file' : 'files'} inside`];
  if (node.type === 'link') return [node.name, `Shared with ${displayPath(p.home, node.target)}`];
  const f = node.file;
  const info = p.skillByPath.get(f.path);
  const source = p.sourceByPath.get(f.path)?.note ?? '';
  if (f.kind === 'skill' && info) {
    return [`/${f.name}`, f.description || KIND_WHAT.skill, `Calls ${info.calls.length}, called by ${info.calledBy.length}, triggered from ${info.triggers.length}`, source].filter(Boolean);
  }
  return [f.name, f.description, `${KIND_LABEL[f.kind]}, ${f.lines} lines`, source].filter(Boolean);
}

type SceneInput = Omit<Props, 'select' | 'toggle'>;

function buildScene(p: SceneInput, wheel: Wheel): RadialScene {
  const root = wheel === 'files' ? p.files : p.skills;
  const isOpen = (id: string) => (p.visible ? p.visible.has(id) : p.open.has(id));
  const isVisible = (id: string) => p.visible === null || p.visible.has(id);
  const colors = new Map<string, string>();
  const calls = new Map<string, number>();
  if (wheel === 'skills') {
    p.skills.children.forEach((cat, i) => {
      if (cat.type !== 'folder') return;
      colors.set(cat.id, categoryColor(i));
      for (const s of cat.children) {
        colors.set(s.id, categoryColor(i));
        if (s.type === 'file') calls.set(s.id, p.skillByPath.get(s.file.path)?.calls.length ?? 0);
      }
    });
  }
  return {
    wheel,
    layout: layoutRadial(root, isOpen, isVisible),
    edges: wheel === 'skills' ? skillEdges(p.skills, p.skillByPath) : [],
    colors,
    selected: p.selected,
    calls,
    tip: node => tipLines(p, node),
  };
}

export function RadialMap(props: Props) {
  const { home, files, skills, skillByPath, sourceByPath, open, visible, selected, select, toggle } = props;
  const [wheel, setWheel] = useState<Wheel>(() => wheelFor(selected) ?? 'files');
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const scene = useMemo(() => buildScene({ home, files, skills, skillByPath, sourceByPath, open, visible, selected }, wheel), [home, files, skills, skillByPath, sourceByPath, open, visible, selected, wheel]);

  useEffect(() => followSelection(selected, setWheel), [selected]);
  useEffect(() => renderRadial(host, scene, { select, toggle }), [host, scene, select, toggle]);

  return (
    <div className="map-radial-panel">
      <div className="radial-bar">
        <div className="view-tabs" role="tablist" aria-label="Wheel">
          {WHEELS.map(w => (
            <button key={w.id} type="button" role="tab" aria-selected={wheel === w.id} className={wheel === w.id ? 'active' : ''} onClick={() => setWheel(w.id)}>
              <Icon name={w.icon} /> {w.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => fitRadial(host)}>Fit</button>
        <span className="radial-hint">{WHEELS.find(w => w.id === wheel)?.hint}</span>
      </div>
      <div ref={setHost} className="radial-host" data-wheel={wheel} />
      <IconSprite prefix="ri" />
    </div>
  );
}
