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

export const ontologySkill = (skills: SkillInfo[]): SkillInfo | null => skills.find(s => ONTOLOGY_NAME.test(s.name)) ?? null;
