import type { CSSProperties } from 'react';
import type { Box } from '../lib/layers';
import { LEVEL_LIMIT, layoutComposition, usesLabel, type ComposerNode, type Composition } from '../lib/composer';

interface Props {
  composition: Composition;
  selected: string | null;
  select: (key: string) => void;
}

const branchPath = (a: Box, b: Box): string => {
  const from = a.x + a.w;
  const start = a.y + a.h / 2;
  const end = b.y + b.h / 2;
  const middle = (from + b.x) / 2;
  return `M${from},${start} H${middle} V${end} H${b.x}`;
};

function NodeBox({ node, box, selected, select }: { node: ComposerNode; box: Box; selected: boolean; select: (key: string) => void }) {
  const style: CSSProperties = { left: box.x, top: box.y, width: box.w, height: box.h };
  const name = node.skill ? `/${node.name}` : `${node.name} (${node.members.length})`;
  return (
    <button type="button" className={`composer-node ${node.skill ? '' : 'shared'} ${node.overLimit || node.loop ? 'bad' : ''} ${selected ? 'selected' : ''}`} style={style} data-node={node.name} aria-pressed={selected} title={name} onClick={() => select(node.key)}>
      <span className="composer-node-name">{name}</span>
      <span className="composer-node-meta">
        <span className={node.uses === 0 ? 'muted' : ''}>{usesLabel(node.uses)}</span>
        {node.loop ? <span className="bad">loops back</span> : node.copies > 1 && <span className="muted">in {node.copies} places</span>}
      </span>
    </button>
  );
}

export function ComposerDiagram({ composition, selected, select }: Props) {
  const { boxes, width, height } = layoutComposition(composition);
  const byId = new Map(composition.nodes.map(n => [n.id, n]));
  const columns = [...new Set(composition.nodes.map(n => n.level))].sort((a, b) => a - b);
  const xOf = (level: number) => boxes.get(composition.nodes.find(n => n.level === level)?.id ?? '')?.x ?? 0;
  const branches = composition.nodes.flatMap(n => {
    const parent = byId.get(n.parent ?? '');
    const a = boxes.get(parent?.id ?? '');
    const b = boxes.get(n.id);
    return parent && a && b ? [{ id: n.id, d: branchPath(a, b), bad: n.overLimit || n.loop, active: n.key === selected || parent.key === selected }] : [];
  }).sort((a, b) => Number(a.active) - Number(b.active));
  return (
    <div className="composer-scroll">
      <div className="composer-heads" style={{ width }}>
        {columns.map(level => <span key={level} className={level > composition.depth || level > LEVEL_LIMIT ? 'bad' : ''} style={{ left: xOf(level) }}>Level {level}{level > LEVEL_LIMIT ? ', over the limit' : ''}</span>)}
      </div>
      <div className="composer-canvas" style={{ width, height }}>
        <svg aria-hidden="true">
          {branches.map(b => <path key={b.id} d={b.d} className={`composer-edge ${b.bad ? 'bad' : ''} ${selected === null ? '' : b.active ? 'hi' : 'lo'}`} />)}
        </svg>
        {composition.nodes.map(n => {
          const box = boxes.get(n.id);
          return box && <NodeBox key={n.id} node={n} box={box} selected={selected === n.key} select={select} />;
        })}
      </div>
    </div>
  );
}
