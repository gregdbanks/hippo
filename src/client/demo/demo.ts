import { mockIPC } from '@tauri-apps/api/mocks';

interface DemoRun {
  runId: string;
  project: string;
  workflowName: string;
  status: string;
  startTime: number;
  durationMs: number | null;
  ticket: string | null;
  resultStatus: string | null;
  gate: string | null;
  totalTokens: number | null;
  live: boolean;
}

interface DemoRunDetail {
  summary: DemoRun;
  args: unknown;
  result: unknown;
  phases: string[];
  graphEvents: unknown[];
  logs: string[];
  journal: unknown[];
  agents: unknown[];
}

interface Snapshot {
  inventory: { home: string; projects: { root: string; agentsLink: string; mirror: { state: string }[]; memorySlug: string | null; files: { path: string; kind: string; name: string; description: string; bytes: number; tokens: number; modified: string }[] }[] };
  contents: Record<string, string>;
  alerts: unknown[];
  workflowRuns: DemoRun[];
  workflowRunDetails: DemoRunDetail[];
  skillUsage: unknown[];
}

const snapshot: Snapshot = await (await fetch('./snapshot.json')).json();
const contents = { ...snapshot.contents };
const overrides: { folders: Record<string, { icon: string | null; label: string | null }>; skills: Record<string, string>; categories: { id: string; label: string; icon: string }[]; sources: Record<string, string>; skillSources: Record<string, string> } = {
  folders: { [`${snapshot.inventory.home}/code`]: { icon: 'briefcase', label: null } },
  skills: {},
  categories: [{ id: 'northwind', label: 'Northwind only', icon: 'box' }],
  sources: { [`${snapshot.inventory.home}/code/storefront/.claude/rules`]: 'Platform team' },
  skillSources: { 'writing-prs': 'Sam Ortega (storefront #88)' },
};

function templateFor(kind: string, name: string): string {
  if (kind === 'cursorRule') return `---\ndescription: \nglobs: \nalwaysApply: false\n---\n\n# ${name}\n\n- \n`;
  if (kind.endsWith('Skill')) return `---\nname: ${name}\ndescription: \n---\n\n# ${name}\n\n`;
  return `# ${name}\n\n- \n`;
}

const LAUNCH_DELAY_MS = 2500;
let launches = 0;

function fakeLaunch(ticket: string, args: unknown, phases: string[]): { pid: number; logPath: string } {
  launches += 1;
  const n = launches;
  const summary: DemoRun = { runId: `wf_demo${n}live`, project: snapshot.workflowRuns[0]?.project ?? 'demo', workflowName: 'execute-ticket', status: 'running', startTime: Date.now() + LAUNCH_DELAY_MS, durationMs: null, ticket, resultStatus: null, gate: null, totalTokens: null, live: true };
  const detail: DemoRunDetail = { summary, args, result: null, phases, graphEvents: [], logs: [], journal: [{ type: 'launched' }, { type: 'started', key: `demo-${n}`, agentId: `demo${n}`, label: 'fetch (jira)', phase: 'Fetch' }], agents: [] };
  setTimeout(() => {
    snapshot.workflowRuns.unshift(summary);
    snapshot.workflowRunDetails.unshift(detail);
  }, LAUNCH_DELAY_MS);
  return { pid: 40000 + n, logPath: `${snapshot.inventory.home}/Library/Application Support/hippo-demo/runs/demo-${n}.log` };
}

mockIPC((cmd, args) => {
  const a = (args ?? {}) as Record<string, unknown>;
  switch (cmd) {
    case 'inventory':
      return snapshot.inventory;
    case 'read_file': {
      const content = contents[a.path as string] ?? '';
      return { content, sizeBytes: content.length, modified: 'demo', tokens: Math.ceil(content.length / 3.7) };
    }
    case 'write_file':
      contents[a.path as string] = a.content as string;
      return { sizeBytes: 1, tokens: 1, modified: 'demo' };
    case 'create_config_file': {
      const { root, kind, name } = a as { root: string; kind: string; name: string };
      const path = kind === 'cursorRule' ? `${root}/.cursor/rules/${name}.mdc`
        : kind === 'claudeRule' ? `${root}/.claude/rules/${name}.md`
        : `${root}/${kind === 'cursorSkill' ? '.cursor' : '.claude'}/skills/${name}/SKILL.md`;
      contents[path] = templateFor(kind, name);
      return path;
    }
    case 'mirror_rules_to_cursor':
      snapshot.inventory.projects.filter(p => p.root === a.root).forEach(p => p.mirror.forEach(m => { m.state = 'current'; }));
      return { created: ['.cursor/rules/forms.mdc', '.cursor/rules/style.mdc'], updated: [], removed: [], unchanged: [], skipped: [] };
    case 'share_with_cursor':
      snapshot.inventory.projects.filter(p => p.root === a.root).forEach(p => { p.agentsLink = 'linked'; });
      return `${a.root}/AGENTS.md`;
    case 'search_configs': {
      const q = String(a.query).toLowerCase();
      const hits: { path: string; name: string; line: number; text: string }[] = [];
      for (const [path, text] of Object.entries(contents)) {
        text.split('\n').forEach((line, i) => { if (line.toLowerCase().includes(q)) hits.push({ path, name: '', line: i + 1, text: line.trim() }); });
      }
      return hits.slice(0, 300);
    }
    case 'list_history':
      return [
        { id: '00000000000000000002', savedAt: new Date(Date.now() - 2 * 3600e3).toISOString(), bytes: 9214 },
        { id: '00000000000000000001', savedAt: new Date(Date.now() - 26 * 3600e3).toISOString(), bytes: 8860 },
      ];
    case 'read_history':
      return (contents[a.path as string] ?? '').split('\n').slice(0, 120).join('\n');
    case 'get_memories': {
      const project = snapshot.inventory.projects.find(p => p.memorySlug === a.slug);
      return (project?.files ?? []).filter(f => f.kind === 'memory').map(f => ({
        filename: f.path.split('/').pop(), path: f.path, name: f.name, description: f.description,
        type: /type:\s*(\w+)/.exec(contents[f.path] ?? '')?.[1] ?? 'feedback', sizeBytes: f.bytes, tokens: f.tokens, modified: f.modified, staleness: 'current',
      }));
    }
    case 'get_alerts':
      return { enabled: true, items: snapshot.alerts };
    case 'plugin:opener|open_url':
      window.open(String(a.url), '_blank');
      return null;
    case 'plugin:opener|open_path':
      return null;
    case 'get_chain_profiles':
      return [{ name: 'Default', env: {} }, { name: 'Northwind work', env: { TOOL_CONFIG_DIR: `${snapshot.inventory.home}/.tool-work` } }];
    case 'start_workflow_run': {
      const start = a.args as { ticket: string };
      if (!start.ticket.trim()) throw new Error('Ticket is required.');
      return fakeLaunch(start.ticket, a.args, snapshot.workflowRunDetails[0]?.phases ?? []);
    }
    case 'resume_workflow_run': {
      const original = snapshot.workflowRunDetails.find(r => r.summary.runId === a.runId);
      if (!original) throw new Error("That run doesn't exist.");
      const previous = original.args as { ticket: string; resume?: unknown };
      const earlier = Array.isArray(previous.resume) ? previous.resume : previous.resume ? [previous.resume] : [];
      return fakeLaunch(previous.ticket, { ...previous, resume: [...earlier, { gate: a.gate, answer: a.answer }] }, original.phases);
    }
    case 'launch_status':
      return { running: true, logTail: '' };
    case 'plugin:autostart|is_enabled':
      return false;
    case 'list_guides':
      return [];
    case 'message_writer_status':
      return { configured: true, writer: 'local', model: 'small-model:8b', appName: 'Rules App', error: null };
    case 'open_message_writer':
      return null;
    case 'list_workflow_runs':
      return snapshot.workflowRuns.slice();
    case 'skill_usage':
      return snapshot.skillUsage.slice();
    case 'get_workflow_run': {
      const run = snapshot.workflowRunDetails.find(r => r.summary.runId === a.runId);
      if (!run) throw new Error("That run doesn't exist.");
      return run;
    }
    case 'get_map_overrides':
      return structuredClone(overrides);
    case 'set_folder_override': {
      const { path, icon, label } = a as { path: string; icon: string | null; label: string | null };
      if (icon || label) overrides.folders[path] = { icon, label };
      else delete overrides.folders[path];
      return structuredClone(overrides);
    }
    case 'set_skill_category': {
      const { name, category } = a as { name: string; category: string | null };
      if (category) overrides.skills[name] = category;
      else delete overrides.skills[name];
      return structuredClone(overrides);
    }
    case 'set_source_label': {
      const { prefix, label } = a as { prefix: string; label: string | null };
      if (label) overrides.sources[prefix] = label;
      else delete overrides.sources[prefix];
      return structuredClone(overrides);
    }
    case 'set_skill_source_label': {
      const { name, label } = a as { name: string; label: string | null };
      if (label) overrides.skillSources[name] = label;
      else delete overrides.skillSources[name];
      return structuredClone(overrides);
    }
    default:
      return { ok: true };
  }
});

await import('../main');
