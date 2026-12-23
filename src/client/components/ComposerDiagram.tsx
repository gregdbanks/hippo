import type { CSSProperties } from 'react';
import { arrowPath, type Box } from '../lib/layers';
import { LEVEL_LIMIT, layoutComposition, usesLabel, type ComposerEdge, type ComposerNode, type Composition } from '../lib/composer';

interface Props {
  composition: Composition;
  selected: string | null;
  select: (id: string) => void;
}

const loopPath = (a: Box, b: Box): string => {
  const dip = Math.max(a.y + a.h, b.y + b.h) + 28;
  const from = a.x + a.w / 2;
  const to = b.x + b.w / 2;
  return `M${from},${a.y + a.h} C${from},${dip} ${to},${dip} ${to},${b.y + b.h}`;
};

function edgeClass(e: ComposerEdge, over: Set<string>, selected: string | null): string {
  const state = selected === null ? '' : e.from === selected || e.to === selected ? 'hi' : 'lo';
  return `composer-edge ${e.loop || over.has(e.to) ? 'bad' : ''} ${e.loop ? 'loop' : ''} ${state}`;
}

function NodeBox({ node, box, looped, selected, select }: { node: ComposerNode; box: Box; looped: boolean; selected: boolean; select: (id: string) => void }) {
  const style: CSSProperties = { left: box.x, top: box.y, width: box.w, height: box.h };
  const name = node.skill ? `/${node.name}` : `${node.name} (${node.members.length})`;
  return (
    <button type="button" className={`composer-node ${node.skill ? '' : 'shared'} ${node.overLimit || looped ? 'bad' : ''} ${selected ? 'selected' : ''}`} style={style} data-node={node.name} aria-pressed={selected} title={name} onClick={() => select(node.id)}>
      <span className="composer-node-name">{name}</span>
      <span className="composer-node-meta">
        <span className={node.uses === 0 ? 'muted' : ''}>{usesLabel(node.uses)}</span>
        {node.parents > 1 && <span className="badge badge-kind-skill">{node.parents} parents</span>}
      </span>
    </button>
  );
}

export function ComposerDiagram({ composition, selected, select }: Props) {
  const { boxes, width, height } = layoutComposition(composition);
  const over = new Set(composition.nodes.filter(n => n.overLimit).map(n => n.id));
  const looped = new Set(composition.edges.filter(e => e.loop).flatMap(e => [e.from, e.to]));
  const columns = Array.from({ length: composition.depth }, (_, i) => composition.nodes.find(n => n.level === i + 1)).map(n => (n ? boxes.get(n.id)?.x ?? 0 : 0));
  return (
    <div className="composer-scroll">
      <div className="composer-heads" style={{ width }}>
        {columns.map((x, i) => <span key={x} className={i + 1 > LEVEL_LIMIT ? 'bad' : ''} style={{ left: x }}>Level {i + 1}{i + 1 > LEVEL_LIMIT ? ', over the limit' : ''}</span>)}
      </div>
      <div className="composer-canvas" style={{ width, height: height + (looped.size > 0 ? 32 : 0) }}>
        <svg aria-hidden="true">
          <defs>
            <marker id="composer-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke" /></marker>
          </defs>
          {composition.edges.map(e => {
            const a = boxes.get(e.from);
            const b = boxes.get(e.to);
            return a && b && <path key={`${e.from}>${e.to}`} d={e.loop ? loopPath(a, b) : arrowPath(a, b)} className={edgeClass(e, over, selected)} markerEnd="url(#composer-arrow)" />;
          })}
        </svg>
        {composition.nodes.map(n => {
          const box = boxes.get(n.id);
          return box && <NodeBox key={n.id} node={n} box={box} looped={looped.has(n.id)} selected={selected === n.id} select={select} />;
        })}
      </div>
    </div>
  );
}
