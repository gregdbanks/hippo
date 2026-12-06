import { describe, expect, it } from 'vitest';
import type { ConfigFile, UsageEvent } from '../types';
import type { SkillInfo } from '../configmap';
import { DAY_MS, USAGE_DAYS, firstRecorded, isUnused, matchSkills, orderSkills, splitSkillRef, unusedSummary, usageByPath, usageLine, useCountLabel } from '../usage';

const home = '/h';

function file(path: string, name: string): ConfigFile {
  return { path, name, tool: 'claude', kind: 'skill', loading: 'agentDecides', loadingNote: '', description: '', lines: 10, bytes: 100, tokens: 30, modified: '', budgets: [], issues: [], linkTarget: null, mirroredFrom: null, addedBy: null, references: [], uses: [] };
}

function info(path: string, over: Partial<SkillInfo> = {}): SkillInfo {
  const name = path.split('/').slice(-2)[0];
  return { file: file(path, name), name, category: 'other', origin: 'personal', plugin: null, calls: [], calledBy: [], triggers: [], copyOf: null, ...over };
}

const personal = info(`${home}/.claude/skills/browser-testing/SKILL.md`);
const pluginStory = info(`${home}/.claude/plugins/cache/northwind-tools/storybook/1.4.0/skills/story-writer/SKILL.md`, { origin: 'plugin', plugin: 'storybook' });
const projectStory = info(`${home}/code/shop/.claude/skills/story-writer/SKILL.md`, { origin: 'project' });
const synced = info(`${home}/.claude/skills/synced/abc/docx/SKILL.md`, { origin: 'synced' });
const projectDocx = info(`${home}/code/shop/.claude/skills/docx/SKILL.md`, { origin: 'project' });
const infos = [personal, pluginStory, projectStory, synced, projectDocx];

const now = Date.parse('2026-12-05T15:00:00.000Z');
const daysAgo = (n: number, hour = 10): string => new Date(now - n * DAY_MS).toISOString().replace(/T.*/, `T${String(hour).padStart(2, '0')}:00:00.000Z`);

let seq = 0;
const ev = (skill: string, kind: UsageEvent['kind'], at: string): UsageEvent => ({ id: `e${seq += 1}`, skill, kind, at, session: 's', project: 'p' });

describe('splitSkillRef', () => {
  it('separates an optional plugin prefix from the skill folder name', () => {
    expect(splitSkillRef('browser-testing')).toEqual({ prefix: null, name: 'browser-testing' });
    expect(splitSkillRef('storybook:story-writer')).toEqual({ prefix: 'storybook', name: 'story-writer' });
    expect(splitSkillRef('anthropic-skills:docx')).toEqual({ prefix: 'anthropic-skills', name: 'docx' });
  });
});

describe('matchSkills', () => {
  it('matches a bare name to the skill folder of that name', () => {
    expect(matchSkills('browser-testing', infos)).toEqual([personal]);
  });

  it('uses the prefix to pick the plugin copy when a project skill shares the name', () => {
    expect(matchSkills('storybook:story-writer', infos)).toEqual([pluginStory]);
    expect(matchSkills('story-writer', infos)).toEqual([projectStory]);
  });

  it('maps the synced prefix to synced skills and falls back to any name match', () => {
    expect(matchSkills('anthropic-skills:docx', infos)).toEqual([synced]);
    expect(matchSkills('other-plugin:docx', infos)).toEqual([synced, projectDocx]);
    expect(matchSkills('nothing-here', infos)).toEqual([]);
  });
});

describe('usageByPath', () => {
  const events = [
    ev('browser-testing', 'loaded', daysAgo(0)),
    ev('browser-testing', 'loaded', daysAgo(2)),
    ev('browser-testing', 'typed', daysAgo(2, 18)),
    ev('browser-testing', 'loaded', daysAgo(45)),
    ev('storybook:story-writer', 'loaded', daysAgo(1)),
    ev('anthropic-skills:docx', 'typed', daysAgo(10)),
    ev('clear', 'typed', daysAgo(1)),
  ];

  it('totals typed and loaded uses per skill path and keeps the latest timestamp', () => {
    const usage = usageByPath(events, infos, now);
    const bt = usage.get(personal.file.path);
    expect(bt).toMatchObject({ total: 4, loaded: 3, typed: 1, recent: 3, last: daysAgo(0) });
    expect(usage.get(pluginStory.file.path)).toMatchObject({ total: 1, loaded: 1, typed: 0 });
    expect(usage.get(projectStory.file.path)).toBeUndefined();
    expect(usage.get(synced.file.path)).toMatchObject({ total: 1, typed: 1 });
    expect(usage.get(projectDocx.file.path)).toBeUndefined();
  });

  it('buckets the last 30 days per day, oldest first', () => {
    const days = usageByPath(events, infos, now).get(personal.file.path)?.days ?? [];
    expect(days).toHaveLength(USAGE_DAYS);
    expect(days[USAGE_DAYS - 1]).toBe(1);
    expect(days[USAGE_DAYS - 3]).toBe(2);
    expect(days.reduce((a, b) => a + b, 0)).toBe(3);
  });

  it('reports the earliest recorded event', () => {
    expect(firstRecorded(events)).toBe(daysAgo(45));
    expect(firstRecorded([])).toBeNull();
  });
});

describe('orderSkills and isUnused', () => {
  const usage = usageByPath([ev('browser-testing', 'loaded', daysAgo(1)), ev('browser-testing', 'loaded', daysAgo(3)), ev('storybook:story-writer', 'loaded', daysAgo(40))], infos, now);
  const names = (list: SkillInfo[]) => list.map(s => s.file.path);

  it('sorts by name, most used or least used with name as the tie break', () => {
    const list = [pluginStory, synced, personal];
    expect(names(orderSkills(list, 'name', usage))).toEqual([personal.file.path, synced.file.path, pluginStory.file.path]);
    expect(names(orderSkills(list, 'most', usage))).toEqual([personal.file.path, pluginStory.file.path, synced.file.path]);
    expect(names(orderSkills(list, 'least', usage))).toEqual([synced.file.path, pluginStory.file.path, personal.file.path]);
  });

  it('calls a skill unused when it has no event in the last 30 days', () => {
    expect(isUnused(usage.get(personal.file.path))).toBe(false);
    expect(isUnused(usage.get(pluginStory.file.path))).toBe(true);
    expect(isUnused(undefined)).toBe(true);
  });

  it('labels a row with its use count when sorting by usage', () => {
    expect(useCountLabel(usage.get(personal.file.path))).toBe('2 uses');
    expect(useCountLabel(usage.get(pluginStory.file.path))).toBe('1 use');
    expect(useCountLabel(undefined)).toBe('unused');
  });

  it('counts how many skills went unused in the last 30 days, skipping worktree copies', () => {
    const copy = info(`${home}/code/shop-pr1/.claude/skills/docx/SKILL.md`, { origin: 'project', copyOf: projectDocx.file.path });
    expect(unusedSummary([...infos, copy], usage)).toEqual({ unused: 4, total: 5 });
    expect(unusedSummary([], usage)).toEqual({ unused: 0, total: 0 });
  });

  it('writes a one line summary for hover cards', () => {
    expect(usageLine(usage.get(personal.file.path), now)).toBe('Used 2 times, last yesterday');
    expect(usageLine(usageByPath([ev('browser-testing', 'typed', daysAgo(0))], infos, now).get(personal.file.path), now)).toBe('Used once, last today');
    expect(usageLine(undefined, now)).toBe('Not used yet');
  });
});
