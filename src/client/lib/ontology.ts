import type { SkillInfo } from './configmap';
import type { SkillUsage } from './usage';

export interface McpServer {
  name: string;
  source: string;
  project: string | null;
}

export interface Connection {
  connected: boolean;
  ontology: McpServer[];
  others: McpServer[];
}

export interface OntologyRef {
  skill: SkillInfo;
  section: string | null;
  line: number;
  text: string;
}

export interface OntologyUse {
  skill: SkillInfo;
  trigger: string;
  refs: OntologyRef[];
  usage: SkillUsage | undefined;
}

const ONTOLOGY_NAME = /ontology/i;
const MENTION = /\bontology\b|check_answerable/i;
const HEADING = /^#{1,6}\s+(.*)$/;

export function connection(servers: McpServer[]): Connection {
  const ontology = servers.filter(s => ONTOLOGY_NAME.test(s.name));
  return { connected: ontology.length > 0, ontology, others: servers.filter(s => !ONTOLOGY_NAME.test(s.name)) };
}

function bodyStart(lines: string[]): number {
  if (lines[0] !== '---') return 0;
  const end = lines.findIndex((line, i) => i > 0 && line === '---');
  return end < 0 ? 0 : end + 1;
}

function refsIn(skill: SkillInfo, text: string): OntologyRef[] {
  const lines = text.split(/\r?\n/);
  const refs: OntologyRef[] = [];
  let section: string | null = null;
  for (let i = bodyStart(lines); i < lines.length; i += 1) {
    const heading = HEADING.exec(lines[i]);
    if (heading) section = heading[1].trim();
    else if (MENTION.test(lines[i])) refs.push({ skill, section, line: i + 1, text: lines[i].trim() });
  }
  return refs;
}

export function ontologyRefs(skills: SkillInfo[], contents: Record<string, string>): OntologyRef[] {
  return skills.flatMap(skill => (skill.file.path in contents ? refsIn(skill, contents[skill.file.path]) : []));
}

export function ontologyUses(refs: OntologyRef[], usage: Map<string, SkillUsage>): OntologyUse[] {
  const bySkill = new Map<string, OntologyUse>();
  for (const ref of refs) {
    const path = ref.skill.file.path;
    const use = bySkill.get(path) ?? { skill: ref.skill, trigger: ref.skill.file.description, refs: [], usage: usage.get(path) };
    use.refs.push(ref);
    bySkill.set(path, use);
  }
  return [...bySkill.values()].sort((a, b) => a.skill.name.localeCompare(b.skill.name));
}

export interface OntologyTerm {
  term: string;
  checked: string | null;
  facts: number;
  line: number;
}

const TERM = /^##\s+(.*?)(?:\s+\(checked (\d{4}-\d{2}-\d{2})\))?\s*$/;

export const ontologySkill = (skills: SkillInfo[]): SkillInfo | null => skills.find(s => ONTOLOGY_NAME.test(s.name)) ?? null;

export function ontologyTerms(text: string): OntologyTerm[] {
  const lines = text.split(/\r?\n/);
  const terms: OntologyTerm[] = [];
  for (let i = bodyStart(lines); i < lines.length; i += 1) {
    const m = TERM.exec(lines[i]);
    if (m) terms.push({ term: m[1], checked: m[2] ?? null, facts: 0, line: i + 1 });
    else if (terms.length > 0 && /^\s*-\s/.test(lines[i])) terms[terms.length - 1].facts += 1;
  }
  return terms;
}
