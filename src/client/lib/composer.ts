import type { FileSource, SkillInfo } from './configmap';
import type { Box } from './layers';
import { matchSkills, type SkillUsage } from './usage';

export const LEVEL_LIMIT = 4;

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
  key: string;
  parent: string | null;
  name: string;
  level: number;
  skill: SkillInfo | null;
  members: SkillInfo[];
  uses: number;
  copies: number;
  loop: boolean;
  overLimit: boolean;
}

export interface Composition {
  nodes: ComposerNode[];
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
  const nodes: ComposerNode[] = [];
  const loops = new Map<string, string[]>();
  const missing = new Map<string, { from: string; name: string }>();
  const uses = (members: SkillInfo[]) => members.reduce((n, s) => n + (usage.get(s.file.path)?.total ?? 0), 0);
  const idOf = (trail: SkillInfo[]) => trail.map(s => s.file.path).join('>');

  const visit = (skill: SkillInfo, trail: SkillInfo[]) => {
    const path = [...trail, skill];
    const id = idOf(path);
    const loop = trail.includes(skill);
    const level = path.length;
    nodes.push({ id, key: skill.file.path, parent: trail.length ? idOf(trail) : null, name: skill.name, level, skill, members: [skill], uses: uses([skill]), copies: 1, loop, overLimit: !loop && level > LEVEL_LIMIT });
    if (loop) {
      const cycle = trail.slice(trail.indexOf(skill));
      const key = cycle.map((_, i) => idOf([...cycle.slice(i), ...cycle.slice(0, i)])).sort()[0];
      if (!loops.has(key)) loops.set(key, [...cycle, skill].map(s => s.name));
      return;
    }
    const calls = callsOf(skill, infos);
    calls.missing.forEach(name => missing.set(`${skill.file.path}>${name}`, { from: skill.name, name }));
    calls.skills.filter(s => isOwnSkill(s, sources)).forEach(child => visit(child, path));
    const members = calls.skills.filter(s => !isOwnSkill(s, sources)).sort(byName);
    if (members.length === 0) return;
    nodes.push({ id: `${id}>shared`, key: `${skill.file.path}>shared`, parent: id, name: 'Shared skills', level: level + 1, skill: null, members, uses: uses(members), copies: 1, loop: false, overLimit: level + 1 > LEVEL_LIMIT });
  };
  visit(root, []);

  for (const n of nodes) n.copies = nodes.filter(other => other.key === n.key).length;
  return { nodes, depth: Math.max(...nodes.filter(n => !n.loop).map(n => n.level)), loops: [...loops.values()], missing: [...missing.values()] };
}

const COLUMN_WIDTH = 200;
const COLUMN_GAP = 64;
const ROW_GAP = 10;
const FAMILY_GAP = 14;
const MIN_HEIGHT = 50;
const EXTRA_HEIGHT = 22;

export function layoutComposition(c: Composition): ComposerLayout {
  const most = Math.max(1, ...c.nodes.map(n => n.uses));
  const boxes = new Map<string, Box>();
  const place = (n: ComposerNode, top: number): number => {
    const h = Math.round(MIN_HEIGHT + EXTRA_HEIGHT * Math.sqrt(n.uses / most));
    const children = c.nodes.filter(child => child.parent === n.id);
    const isFamily = (child: ComposerNode) => c.nodes.some(other => other.parent === child.id);
    const gaps = children.map((child, i) => (i === 0 ? 0 : ROW_GAP + (isFamily(child) || isFamily(children[i - 1]) ? FAMILY_GAP : 0)));
    const placeChildren = (from: number) => children.reduce((bottom, child, i) => place(child, bottom + gaps[i]), from);
    const centerOf = (child: ComposerNode) => {
      const box = boxes.get(child.id);
      return box ? box.y + box.h / 2 : top;
    };
    const beside = () => (children.length ? (centerOf(children[0]) + centerOf(children[children.length - 1])) / 2 - h / 2 : top);
    let bottom = placeChildren(top);
    if (beside() < top) bottom = placeChildren(top + (top - beside()));
    const y = beside();
    boxes.set(n.id, { x: (n.level - 1) * (COLUMN_WIDTH + COLUMN_GAP), y, w: COLUMN_WIDTH, h });
    return Math.max(bottom, y + h);
  };
  const height = place(c.nodes[0], 0);
  const columns = Math.max(...c.nodes.map(n => n.level));
  return { boxes, width: columns * (COLUMN_WIDTH + COLUMN_GAP) - COLUMN_GAP, height };
}
