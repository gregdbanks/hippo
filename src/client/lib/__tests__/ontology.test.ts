import { describe, expect, it } from 'vitest';
import type { ConfigFile } from '../types';
import type { SkillInfo } from '../configmap';
import type { SkillUsage } from '../usage';
import { connection, ontologyRefs, ontologySkill, ontologyTerms, ontologyUses, type McpServer } from '../ontology';

function info(name: string, description = ''): SkillInfo {
  const file: ConfigFile = { path: `/h/.claude/skills/${name}/SKILL.md`, name, kind: 'skill', loading: 'onDemand', loadingNote: '', description, lines: 10, bytes: 100, tokens: 30, modified: '', budgets: [], issues: [], linkTarget: null, addedBy: null, references: [], uses: [] };
  return { file, name, category: 'other', origin: 'personal', plugin: null, calls: [], calledBy: [], triggers: [], copyOf: null };
}

const tickets = info('support-tickets', 'Use when a support ticket is pasted.');
const deploy = info('deploy-checks', 'Use before a deploy.');

const contents: Record<string, string> = {
  [tickets.file.path]: '---\nname: support-tickets\ndescription: Checks data through the ontology MCP.\n---\n\n# Support tickets\n\n## 2. Data check\n\n- Ontology connected: call `check_answerable` first.\n- Otherwise use the API.\n\n## 3. Reply\n\nDraft it.\n',
  [deploy.file.path]: '---\nname: deploy-checks\n---\n\n# Deploy checks\n\nRun the tests.\n',
};

const server = (name: string, project: string | null = null): McpServer => ({ name, source: '/h/.claude.json', project });

describe('connection', () => {
  it('is connected when a server name mentions an ontology', () => {
    const result = connection([server('playwright'), server('Data-Ontology', '/h/code/shop')]);
    expect(result.connected).toBe(true);
    expect(result.ontology.map(s => s.name)).toEqual(['Data-Ontology']);
    expect(result.others.map(s => s.name)).toEqual(['playwright']);
  });

  it('is not connected when no server mentions an ontology', () => {
    expect(connection([server('playwright')]).connected).toBe(false);
    expect(connection([]).connected).toBe(false);
  });
});

describe('ontologyRefs', () => {
  it('finds each body line that mentions the ontology, with the section it sits in', () => {
    expect(ontologyRefs([tickets, deploy], contents)).toEqual([
      { skill: tickets, section: '2. Data check', line: 10, text: '- Ontology connected: call `check_answerable` first.' },
    ]);
  });

  it('skips skills whose text could not be read', () => {
    expect(ontologyRefs([tickets], {})).toEqual([]);
  });
});

describe('ontologyUses', () => {
  it('groups references by skill with its trigger and usage', () => {
    const usage: SkillUsage = { total: 4, typed: 1, loaded: 3, recent: 2, last: '2026-12-15T10:00:00.000Z', days: [] };
    const refs = ontologyRefs([tickets], contents);
    expect(ontologyUses(refs, new Map([[tickets.file.path, usage]]))).toEqual([
      { skill: tickets, trigger: 'Use when a support ticket is pasted.', refs, usage },
    ]);
  });

  it('leaves usage empty when the skill has never been used', () => {
    const [use] = ontologyUses(ontologyRefs([tickets], contents), new Map());
    expect(use.usage).toBeUndefined();
  });
});

describe('ontologySkill', () => {
  it('picks the skill whose name mentions an ontology', () => {
    const own = info('shop-ontology');
    expect(ontologySkill([tickets, own, deploy])).toBe(own);
    expect(ontologySkill([tickets, deploy])).toBeNull();
  });
});

describe('ontologyTerms', () => {
  it('lists each second level heading as a term with its checked date and bullet count', () => {
    const text = '---\nname: shop-ontology\n---\n\n# Shop ontology\n\nIntro.\n\n## Order status (checked 2026-12-16)\n\n- `/orders` field `status`.\n- Cancelled is final.\n\n## Refund\n\n- `/refunds`.\n';
    expect(ontologyTerms(text)).toEqual([
      { term: 'Order status', checked: '2026-12-16', facts: 2, line: 9 },
      { term: 'Refund', checked: null, facts: 1, line: 14 },
    ]);
  });
});
