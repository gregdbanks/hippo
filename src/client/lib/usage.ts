import type { SkillInfo } from './configmap';
import type { UsageEvent } from './types';
import { timeAgo } from './format';

export const USAGE_DAYS = 30;
export const DAY_MS = 86_400_000;
const SYNCED_PREFIX = 'anthropic-skills';

export interface SkillUsage {
  total: number;
  typed: number;
  loaded: number;
  recent: number;
  last: string | null;
  days: number[];
}

export type SkillOrder = 'name' | 'most' | 'least';

export const SKILL_ORDERS: { id: SkillOrder; label: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'most', label: 'Most used' },
  { id: 'least', label: 'Least used' },
];

export type SizeBy = 'links' | 'usage';

export const SIZE_OPTIONS: { id: SizeBy; label: string }[] = [
  { id: 'links', label: 'Links' },
  { id: 'usage', label: 'Usage' },
];

export function splitSkillRef(ref: string): { prefix: string | null; name: string } {
  const at = ref.lastIndexOf(':');
  return at < 0 ? { prefix: null, name: ref } : { prefix: ref.slice(0, at), name: ref.slice(at + 1) };
}

export function matchSkills(ref: string, infos: SkillInfo[]): SkillInfo[] {
  const { prefix, name } = splitSkillRef(ref);
  const same = infos.filter(i => i.name === name);
  const preferred = prefix === null
    ? same.filter(i => i.origin !== 'plugin' && i.origin !== 'synced')
    : same.filter(i => i.plugin === prefix || (prefix === SYNCED_PREFIX && i.origin === 'synced'));
  return preferred.length > 0 ? preferred : same;
}

const startOfDay = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0);

const fresh = (): SkillUsage => ({ total: 0, typed: 0, loaded: 0, recent: 0, last: null, days: Array.from({ length: USAGE_DAYS }, () => 0) });

export function usageByPath(events: UsageEvent[], infos: SkillInfo[], now = Date.now()): Map<string, SkillUsage> {
  const out = new Map<string, SkillUsage>();
  const targets = new Map<string, SkillInfo[]>();
  const today = startOfDay(now);
  for (const e of events) {
    const hits = targets.get(e.skill) ?? matchSkills(e.skill, infos);
    targets.set(e.skill, hits);
    if (hits.length === 0) continue;
    const at = Date.parse(e.at);
    const day = Number.isNaN(at) ? -1 : USAGE_DAYS - 1 - Math.round((today - startOfDay(at)) / DAY_MS);
    for (const info of hits) {
      const u = out.get(info.file.path) ?? fresh();
      u.total += 1;
      if (e.kind === 'typed') u.typed += 1;
      else u.loaded += 1;
      if (u.last === null || Date.parse(u.last) < at) u.last = e.at;
      if (day >= 0 && day < USAGE_DAYS) {
        u.days[day] += 1;
        u.recent += 1;
      }
      out.set(info.file.path, u);
    }
  }
  return out;
}

export function firstRecorded(events: UsageEvent[]): string | null {
  return events.reduce<string | null>((first, e) => (first === null || Date.parse(e.at) < Date.parse(first) ? e.at : first), null);
}

export function orderSkills(skills: SkillInfo[], order: SkillOrder, usage: Map<string, SkillUsage>): SkillInfo[] {
  const total = (s: SkillInfo) => usage.get(s.file.path)?.total ?? 0;
  const byName = (a: SkillInfo, b: SkillInfo) => a.name.localeCompare(b.name);
  return [...skills].sort((a, b) => {
    const diff = order === 'most' ? total(b) - total(a) : order === 'least' ? total(a) - total(b) : 0;
    return diff !== 0 ? diff : byName(a, b);
  });
}

export const isUnused = (usage: SkillUsage | undefined): boolean => !usage || usage.recent === 0;

export function useCountLabel(usage: SkillUsage | undefined): string {
  const total = usage?.total ?? 0;
  return total === 0 ? 'unused' : `${total} ${total === 1 ? 'use' : 'uses'}`;
}

export function unusedSummary(infos: SkillInfo[], usage: Map<string, SkillUsage>): { unused: number; total: number } {
  const originals = infos.filter(i => i.copyOf === null);
  return { unused: originals.filter(i => isUnused(usage.get(i.file.path))).length, total: originals.length };
}

export function usageLine(usage: SkillUsage | undefined, now = Date.now()): string {
  if (!usage || usage.total === 0 || usage.last === null) return 'Not used yet';
  const times = usage.total === 1 ? 'once' : `${usage.total} times`;
  return `Used ${times}, last ${timeAgo(usage.last, now)}`;
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
