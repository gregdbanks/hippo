import { createContext, useContext, useEffect, useMemo, useRef, useState, type FocusEvent, type MouseEvent, type MutableRefObject, type ReactNode, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useInventory } from '../hooks/useInventory';
import { useSkillUsage } from '../hooks/useSkillUsage';
import { Icon } from './Icons';
import { ORIGIN_LABEL, categoriesWith, type SkillInfo } from '../lib/configmap';
import { previewLines, splitFrontmatter } from '../lib/contents';
import { editorLink, mapLink } from '../lib/format';
import { renderMarkdown } from '../lib/markdown';
import { placeCard, resolveSkillRef, type Rect } from '../lib/skillrefs';
import { usageByPath, usageLine } from '../lib/usage';
import type { FileData, Inventory, MapOverrides } from '../lib/types';

const OPEN_DELAY_MS = 250;
const CLOSE_DELAY_MS = 150;
const CARD_LINES = 8;
const CARD_SIZE = { width: 320, height: 420 };

interface SkillCardContextValue {
  infos: SkillInfo[];
  overrides: MapOverrides;
  home: string;
}

const SkillCardContext = createContext<SkillCardContextValue | null>(null);

export function SkillCardProvider({ infos, overrides, home, children }: SkillCardContextValue & { children: ReactNode }) {
  const value = useMemo(() => ({ infos, overrides, home }), [infos, overrides, home]);
  return <SkillCardContext.Provider value={value}>{children}</SkillCardContext.Provider>;
}

let cacheFor: Inventory | null = null;
const cache = new Map<string, Promise<string>>();

function readSkillText(path: string, inv: Inventory | null): Promise<string> {
  if (cacheFor !== inv) {
    cache.clear();
    cacheFor = inv;
  }
  const hit = cache.get(path);
  if (hit) return hit;
  const pending = invoke<FileData>('read_file', { path }).then(f => f.content);
  pending.catch(() => cache.delete(path));
  cache.set(path, pending);
  return pending;
}

function loadSkillText(path: string, inv: Inventory | null, set: (text: string) => void): () => void {
  let live = true;
  readSkillText(path, inv).then(text => { if (live) set(text); }).catch(() => { if (live) set(''); });
  return () => { live = false; };
}

function closeOnEscape(open: boolean, close: () => void): () => void {
  if (!open) return () => undefined;
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}

function stopTimer(timer: MutableRefObject<number | null>): () => void {
  return () => { if (timer.current !== null) window.clearTimeout(timer.current); };
}

export interface HoverAnchor {
  path: string;
  rect: Rect;
}

export interface HoverCard {
  anchor: HoverAnchor | null;
  show: (path: string, el: Element) => void;
  leave: () => void;
  stay: () => void;
  hide: () => void;
}

export function useHoverCard(): HoverCard {
  const [anchor, setAnchor] = useState<HoverAnchor | null>(null);
  const timer = useRef<number | null>(null);
  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const hide = () => { clear(); setAnchor(null); };
  useEffect(() => stopTimer(timer), []);
  useEffect(() => closeOnEscape(anchor !== null, hide), [anchor]);
  return {
    anchor,
    show: (path, el) => {
      clear();
      const rect = el.getBoundingClientRect();
      timer.current = window.setTimeout(() => setAnchor({ path, rect }), OPEN_DELAY_MS);
    },
    leave: () => { clear(); timer.current = window.setTimeout(() => setAnchor(null), CLOSE_DELAY_MS); },
    stay: clear,
    hide,
  };
}

function CardBody({ path }: { path: string }) {
  const { data } = useInventory();
  const [text, setText] = useState<string | null>(null);
  useEffect(() => loadSkillText(path, data, setText), [path, data]);
  if (text === null) return <p className="muted small">Loading...</p>;
  const preview = previewLines(splitFrontmatter(text).body.trim(), CARD_LINES);
  if (!preview.text) return <p className="muted small">Empty body.</p>;
  return (
    <>
      <div className="guide file-contents-md skill-card-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(preview.text) }} />
      {preview.hidden > 0 && <p className="muted small skill-card-more">{preview.hidden} more {preview.hidden === 1 ? 'line' : 'lines'}</p>}
    </>
  );
}

export function SkillHoverCard({ anchor, hover }: { anchor: HoverAnchor; hover: HoverCard }) {
  const ctx = useContext(SkillCardContext);
  const navigate = useNavigate();
  const events = useSkillUsage();
  const usage = useMemo(() => usageByPath(events, ctx?.infos ?? []), [events, ctx]);
  const resolved = ctx ? resolveSkillRef(anchor.path, ctx.infos) : null;
  if (!ctx || !resolved) return null;
  const { info, copies } = resolved;
  const categories = categoriesWith(ctx.overrides);
  const category = categories.find(c => c.id === info.category) ?? categories[categories.length - 1];
  const place = placeCard(anchor.rect, { width: window.innerWidth, height: window.innerHeight }, CARD_SIZE);
  const style = { left: place.left, top: place.top ?? undefined, bottom: place.bottom ?? undefined, maxHeight: place.maxHeight };
  return createPortal(
    <div role="dialog" aria-label={`Skill /${info.name}`} className="skill-card" style={style} onMouseEnter={hover.stay} onMouseLeave={hover.leave} onFocus={hover.stay} onBlur={hover.leave}>
      <div className="skill-card-head"><Icon name="zap" className="kind-skill" /><span>/{info.name}</span></div>
      <div className="chips">
        <span className="badge badge-category"><Icon name={category.icon} /> {category.name}</span>
        <span className="badge badge-origin">{info.plugin ? `plugin: ${info.plugin}` : ORIGIN_LABEL[info.origin]}</span>
        {copies > 0 && <span className="badge badge-copy">+{copies} {copies === 1 ? 'copy' : 'copies'}</span>}
      </div>
      {info.file.description && <p className="skill-card-desc">{info.file.description}</p>}
      <p className="muted small skill-card-usage">{usageLine(usage.get(info.file.path))}</p>
      <CardBody path={info.file.path} />
      <div className="skill-card-calls">
        <h4>Calls</h4>
        {info.calls.length === 0 ? <span className="muted small">No other skills.</span> : (
          <div className="chips">
            {info.calls.map(c => <button key={c.path} type="button" className="chip-button chip-small" onClick={() => { hover.hide(); navigate(mapLink(c.path)); }}>/{c.name}</button>)}
          </div>
        )}
      </div>
      <div className="skill-card-links">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => { hover.hide(); navigate(mapLink(info.file.path)); }}>Open in Map</button>
        <Link className="btn btn-ghost btn-small" to={editorLink(info.file.path)} onClick={hover.hide}>Open in editor</Link>
      </div>
    </div>,
    document.body,
  );
}

interface ChipProps {
  path: string;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}

export function SkillHoverChip({ path, className = 'chip-button', onClick, children }: ChipProps) {
  const hover = useHoverCard();
  const show = (e: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => hover.show(path, e.currentTarget);
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" aria-expanded={hover.anchor !== null} onClick={onClick} onMouseEnter={show} onMouseLeave={hover.leave} onFocus={show} onBlur={hover.leave}>
        {children}
      </button>
      {hover.anchor && <SkillHoverCard anchor={hover.anchor} hover={hover} />}
    </>
  );
}

function refAt(target: EventTarget | null, refs: ReadonlyMap<string, string>): { el: HTMLElement; path: string } | null {
  const el = target instanceof Element ? target.closest<HTMLElement>('button.skill-ref') : null;
  const path = el?.dataset.skill ? refs.get(el.dataset.skill) : undefined;
  return el && path ? { el, path } : null;
}

export function SkillRefMarkdown({ text, refs, className }: { text: string; refs: ReadonlyMap<string, string>; className: string }) {
  const hover = useHoverCard();
  const navigate = useNavigate();
  const html = useMemo(() => renderMarkdown(text, new Set(refs.keys())), [text, refs]);
  const over = (e: SyntheticEvent) => {
    const hit = refAt(e.target, refs);
    if (hit) hover.show(hit.path, hit.el);
  };
  const out = (e: SyntheticEvent) => { if (refAt(e.target, refs)) hover.leave(); };
  const click = (e: MouseEvent) => {
    const hit = refAt(e.target, refs);
    if (hit) navigate(mapLink(hit.path));
  };
  return (
    <>
      <div className={className} dangerouslySetInnerHTML={{ __html: html }} onMouseOver={over} onMouseOut={out} onFocus={over} onBlur={out} onClick={click} />
      {hover.anchor && <SkillHoverCard anchor={hover.anchor} hover={hover} />}
    </>
  );
}
