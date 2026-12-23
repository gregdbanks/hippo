import type { FileSource, SkillInfo } from './configmap';
import type { Box } from './layers';
import { matchSkills, type SkillUsage } from './usage';

export const LEVEL_LIMIT = 4;
export const SHARED_ID = 'shared-skills';

type Sources = Map<string, FileSource>;
type Usage = Map<string, SkillUsage>;

export interface SkillCalls {
  skills: SkillInfo[];
  missing: string[];
  unlisted: SkillInfo[];
  listed: boolean;
}

export interface ComposerNode {
  id: string;
  name: string;
  level: number;
  skill: SkillInfo | null;
  members: SkillInfo[];
  uses: number;
  parents: number;
  overLimit: boolean;
}

export interface ComposerEdge {
  from: string;
  to: string;
  loop: boolean;
}

export interface Composition {
  nodes: ComposerNode[];
  edges: ComposerEdge[];
  depth: number;
  loops: string[][];
  missing: { from: string; name: string }[];
}

export interface ComposerLayout {
  boxes: Map<string, Box>;
  width: number;
  height: number;
}

export const usesLabel = (n: number): string => (n === 1 ? '1 use' : `${n} uses`);

const byName = (a: SkillInfo, b: SkillInfo) => a.name.localeCompare(b.name);

const unique = (skills: SkillInfo[]): SkillInfo[] => [...new Map(skills.map(s => [s.file.path, s])).values()];

function findSkill(name: string, infos: SkillInfo[]): SkillInfo | undefined {
  const hits = matchSkills(name, infos).filter(i => i.copyOf === null);
  return hits.find(i => i.origin === 'personal') ?? hits[0];
}

export function callsOf(skill: SkillInfo, infos: SkillInfo[]): SkillCalls {
  const named = skill.calls.map(f => infos.find(i => i.file.path === f.path)).filter((i): i is SkillInfo => i !== undefined);
  const declared = skill.file.declaredCalls;
  if (declared === null) return { skills: unique(named), missing: [], unlisted: [], listed: false };
  const found = declared.map(name => ({ name, skill: findSkill(name, infos) }));
  const skills = unique(found.flatMap(f => (f.skill ? [f.skill] : [])));
  return {
    skills,
    missing: found.filter(f => !f.skill).map(f => f.name),
    unlisted: unique(named).filter(n => !skills.includes(n)),
    listed: true,
  };
}

export const isOwnSkill = (skill: SkillInfo, sources: Sources): boolean => skill.origin === 'personal' && !sources.has(skill.file.path);

export function ownCallers(skill: SkillInfo, infos: SkillInfo[], sources: Sources): SkillInfo[] {
  return infos.filter(i => i !== skill && isOwnSkill(i, sources) && callsOf(i, infos).skills.includes(skill)).sort(byName);
}

export function masterSkills(infos: SkillInfo[], sources: Sources, usage: Usage): SkillInfo[] {
  const uses = (s: SkillInfo) => usage.get(s.file.path)?.total ?? 0;
  const callers = infos.filter(i => isOwnSkill(i, sources) && callsOf(i, infos).skills.length > 0).sort(byName);
  const masters = callers.filter(i => ownCallers(i, infos, sources).length === 0);
  const covered = new Set<SkillInfo>();
  const cover = (s: SkillInfo) => {
    if (covered.has(s) || !isOwnSkill(s, sources)) return;
    covered.add(s);
    callsOf(s, infos).skills.forEach(cover);
  };
  masters.forEach(cover);
  for (const caller of callers) {
    if (covered.has(caller)) continue;
    masters.push(caller);
    cover(caller);
  }
  return masters.sort((a, b) => uses(b) - uses(a) || byName(a, b));
}

export function compose(root: SkillInfo, infos: SkillInfo[], sources: Sources, usage: Usage): Composition {
  const edges = new Map<string, ComposerEdge>();
  const skills = new Map<string, SkillInfo>();
  const shared = new Map<string, SkillInfo>();
  const loops: string[][] = [];
  const missing: Composition['missing'] = [];
  const finished: string[] = [];

  const visit = (skill: SkillInfo, trail: SkillInfo[]) => {
    const id = skill.file.path;
    const path = [...trail, skill];
    skills.set(id, skill);
    const calls = callsOf(skill, infos);
    calls.missing.forEach(name => missing.push({ from: skill.name, name }));
    for (const child of calls.skills) {
      const own = isOwnSkill(child, sources);
      const to = own ? child.file.path : SHARED_ID;
      const loop = own && path.includes(child);
      edges.set(`${id}>${to}`, { from: id, to, loop });
      if (!own) shared.set(child.file.path, child);
      else if (loop) loops.push([...path.slice(path.indexOf(child)), child].map(s => s.name));
      else if (!skills.has(to)) visit(child, path);
    }
    finished.push(id);
  };
  visit(root, []);

  const forward = [...edges.values()].filter(e => !e.loop);
  const level = new Map([[root.file.path, 1]]);
  for (const id of finished.reverse()) {
    for (const e of forward.filter(f => f.from === id)) level.set(e.to, Math.max(level.get(e.to) ?? 0, (level.get(id) ?? 1) + 1));
  }

  const uses = (s: SkillInfo) => usage.get(s.file.path)?.total ?? 0;
  const node = (id: string, name: string, skill: SkillInfo | null, members: SkillInfo[]): ComposerNode => {
    const at = level.get(id) ?? 1;
    return { id, name, skill, members, level: at, uses: members.reduce((n, s) => n + uses(s), 0), parents: forward.filter(e => e.to === id).length, overLimit: at > LEVEL_LIMIT };
  };
  const nodes = [...skills].map(([id, s]) => node(id, s.name, s, [s]));
  if (shared.size > 0) nodes.push(node(SHARED_ID, 'Shared skills', null, [...shared.values()].sort(byName)));
  nodes.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  return { nodes, edges: [...edges.values()], depth: Math.max(...nodes.map(n => n.level)), loops, missing };
}

const COLUMN_WIDTH = 200;
const COLUMN_GAP = 64;
const ROW_GAP = 14;
const MIN_HEIGHT = 58;
const EXTRA_HEIGHT = 36;

export function layoutComposition(c: Composition): ComposerLayout {
  const most = Math.max(1, ...c.nodes.map(n => n.uses));
  const heightOf = (n: ComposerNode) => Math.round(MIN_HEIGHT + EXTRA_HEIGHT * Math.sqrt(n.uses / most));
  const columns = Array.from({ length: c.depth }, (_, i) => c.nodes.filter(n => n.level === i + 1));
  const tall = (column: ComposerNode[]) => column.reduce((sum, n) => sum + heightOf(n) + ROW_GAP, -ROW_GAP);
  const height = Math.max(...columns.map(tall));
  const boxes = new Map<string, Box>();
  const centerOf = (b: Box) => b.y + b.h / 2;

  columns.forEach((column, i) => {
    const parentCenter = (n: ComposerNode) => {
      const parents = c.edges.filter(e => e.to === n.id && !e.loop).flatMap(e => boxes.get(e.from) ?? []);
      return parents.length ? parents.reduce((sum, b) => sum + centerOf(b), 0) / parents.length : 0;
    };
    const order = new Map(column.map(n => [n.id, parentCenter(n)]));
    let y = (height - tall(column)) / 2;
    for (const n of [...column].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0) || a.name.localeCompare(b.name))) {
      const h = heightOf(n);
      boxes.set(n.id, { x: i * (COLUMN_WIDTH + COLUMN_GAP), y, w: COLUMN_WIDTH, h });
      y += h + ROW_GAP;
    }
  });
  return { boxes, width: c.depth * (COLUMN_WIDTH + COLUMN_GAP) - COLUMN_GAP, height };
}
